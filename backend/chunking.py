"""Structure-preserving text normalization and recursive semantic chunking."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Sequence


@dataclass(frozen=True)
class Chunk:
    text: str
    page: int | None
    heading: str
    chunk_index: int
    char_start: int
    char_end: int


_HEADING_RE = re.compile(
    r"^(?:"
    r"#{1,6}\s+.+"
    r"|\d+(?:\.\d+)*\.?\s+[A-Z][^\n]{2,80}"
    r"|[A-Z][A-Z0-9\s&/(),:\-]{3,80}"
    r")$"
)

_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(\[])")


def clean_text(text: str) -> str:
    """Clean extraction artifacts while preserving paragraphs, headings, and lists."""
    if not text:
        return ""

    # Normalize common PDF CID glyphs and unicode spaces
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = text.replace("\u00a0", " ").replace("\u200b", "").replace("\ufeff", "")
    text = re.sub(r"\(cid:127\)", "• ", text)
    text = re.sub(r"\(cid:\d+\)", " ", text)

    # Remove non-printable control characters except newline and tab
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text)

    # Rejoin words hyphenated across PDF line breaks (e.g., "learn-\ning" -> "learning")
    text = re.sub(r"([A-Za-z])-\n([a-z])", r"\1\2", text)

    # Normalize horizontal whitespace per line without erasing line structure
    cleaned_lines: list[str] = []
    for raw_line in text.split("\n"):
        line = re.sub(r"[ \t]+", " ", raw_line).strip()
        cleaned_lines.append(line)

    text = "\n".join(cleaned_lines)

    # Collapse 3+ consecutive blank lines into a single paragraph break
    text = re.sub(r"\n{3,}", "\n\n", text)

    return text.strip()


def _is_heading(block: str) -> bool:
    stripped = block.strip()
    if not stripped or len(stripped) > 90:
        return False
    if "\n" in stripped:
        return False
    if stripped.endswith((".", "!", "?", ";", ",")):
        return False
    if _HEADING_RE.match(stripped):
        # Avoid flagging single short acronyms or numeric lines
        alpha_chars = sum(1 for c in stripped if c.isalpha())
        return alpha_chars >= 3
    return False


def _normalize_heading(line: str) -> str:
    return re.sub(r"^#{1,6}\s+", "", line.strip()).strip(": ")


def _split_long_unit(text: str, max_size: int) -> list[str]:
    """Split a paragraph longer than max_size along sentence, then word boundaries."""
    if len(text) <= max_size:
        return [text]

    sentences = _SENTENCE_SPLIT_RE.split(text)
    if len(sentences) > 1:
        parts: list[str] = []
        current = ""
        for sentence in sentences:
            candidate = f"{current} {sentence}".strip() if current else sentence
            if len(candidate) <= max_size:
                current = candidate
            else:
                if current:
                    parts.append(current)
                if len(sentence) <= max_size:
                    current = sentence
                else:
                    parts.extend(_split_by_words(sentence, max_size))
                    current = ""
        if current:
            parts.append(current)
        return parts

    return _split_by_words(text, max_size)


def _split_by_words(text: str, max_size: int) -> list[str]:
    words = text.split()
    if not words:
        return []
    parts: list[str] = []
    current = ""
    for word in words:
        if len(word) > max_size:
            if current:
                parts.append(current)
                current = ""
            for i in range(0, len(word), max_size):
                parts.append(word[i : i + max_size])
            continue
        candidate = f"{current} {word}".strip() if current else word
        if len(candidate) <= max_size:
            current = candidate
        else:
            if current:
                parts.append(current)
            current = word
    if current:
        parts.append(current)
    return parts


def _tail_overlap(text: str, overlap: int) -> str:
    """Return a clean word-boundary trailing slice up to `overlap` characters."""
    if overlap <= 0 or not text:
        return ""
    if len(text) <= overlap:
        return text
    snippet = text[-overlap:]
    space_idx = snippet.find(" ")
    if space_idx != -1 and space_idx < len(snippet) - 10:
        return snippet[space_idx + 1 :].strip()
    return snippet.strip()


def chunk_text(text: str, chunk_size: int = 750, overlap: int = 120) -> list[str]:
    """Convenience helper returning chunk strings for plain text."""
    return [c.text for c in chunk_pages([(None, text)], chunk_size=chunk_size, overlap=overlap)]


def chunk_pages(
    pages: Sequence[tuple[int | None, str]],
    chunk_size: int = 750,
    overlap: int = 120,
) -> list[Chunk]:
    """Chunk extracted pages while preserving headings, paragraphs, sentences, and page numbers."""
    chunk_size = max(150, int(chunk_size))
    overlap = max(0, min(int(overlap), chunk_size // 2))

    chunks: list[Chunk] = []
    current_heading = ""
    chunk_index = 0
    cursor_offset = 0

    for page_num, raw_text in pages:
        cleaned = clean_text(raw_text)
        if not cleaned:
            continue

        paragraphs = [p.strip() for p in re.split(r"\n\s*\n", cleaned) if p.strip()]
        units: list[tuple[str, str]] = []  # (heading, text)

        for para in paragraphs:
            lines = [ln.strip() for ln in para.split("\n") if ln.strip()]
            if not lines:
                continue

            # Detect heading as standalone paragraph
            if len(lines) == 1 and _is_heading(lines[0]):
                current_heading = _normalize_heading(lines[0])
                units.append((current_heading, lines[0]))
                continue

            # Detect heading as the first line of a paragraph block
            if _is_heading(lines[0]) and len(lines) > 1:
                current_heading = _normalize_heading(lines[0])
                header_line = lines[0]
                body = "\n".join(lines[1:]).strip()
                units.append((current_heading, header_line))
                for part in _split_long_unit(body, chunk_size - min(len(header_line) + 2, 120)):
                    units.append((current_heading, part))
                continue

            joined = "\n".join(lines)
            for part in _split_long_unit(joined, chunk_size):
                units.append((current_heading, part))

        buffer_text = ""
        buffer_heading = current_heading

        def _flush(buf: str, heading: str) -> None:
            nonlocal chunk_index, cursor_offset
            content = buf.strip()
            if not content:
                return
            # Avoid emitting a tiny orphan heading-only chunk if there's already rich content
            start = cursor_offset
            end = start + len(content)
            cursor_offset = end + 1
            chunks.append(
                Chunk(
                    text=content,
                    page=page_num,
                    heading=heading,
                    chunk_index=chunk_index,
                    char_start=start,
                    char_end=end,
                )
            )
            chunk_index += 1

        for unit_heading, unit_text in units:
            if not buffer_text:
                buffer_text = unit_text
                buffer_heading = unit_heading
                continue

            candidate = f"{buffer_text}\n\n{unit_text}"
            if len(candidate) <= chunk_size:
                buffer_text = candidate
                if not buffer_heading and unit_heading:
                    buffer_heading = unit_heading
            else:
                # Start a new chunk cleanly; carry trailing overlap if heading matches
                _flush(buffer_text, buffer_heading)
                carry = ""
                if overlap > 0 and unit_heading == buffer_heading and len(unit_text) < chunk_size - 40:
                    carry = _tail_overlap(buffer_text, overlap)
                if carry and not unit_text.startswith(carry) and len(carry) + 2 + len(unit_text) <= chunk_size:
                    buffer_text = f"{carry}\n\n{unit_text}"
                else:
                    buffer_text = unit_text
                buffer_heading = unit_heading

        if buffer_text:
            _flush(buffer_text, buffer_heading)

    # Merge any tiny trailing/heading-only fragments into adjacent chunks on the same page
    merged: list[Chunk] = []
    for ch in chunks:
        if (
            merged
            and len(ch.text) < 40
            and merged[-1].page == ch.page
            and len(merged[-1].text) + len(ch.text) + 2 <= chunk_size + 120
        ):
            prev = merged[-1]
            merged[-1] = Chunk(
                text=f"{prev.text}\n\n{ch.text}",
                page=prev.page,
                heading=prev.heading or ch.heading,
                chunk_index=prev.chunk_index,
                char_start=prev.char_start,
                char_end=ch.char_end,
            )
        else:
            merged.append(
                Chunk(
                    text=ch.text,
                    page=ch.page,
                    heading=ch.heading,
                    chunk_index=len(merged),
                    char_start=ch.char_start,
                    char_end=ch.char_end,
                )
            )

    return merged
