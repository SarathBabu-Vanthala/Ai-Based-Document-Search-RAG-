"""Reliable, lossless document extraction for PDF, DOCX, TXT, PNG, JPG, and JPEG files."""

from __future__ import annotations

import base64
import hashlib
import io
import logging
import time
from dataclasses import dataclass
from pathlib import Path

import requests
from PIL import Image, ImageOps

from backend.chunking import clean_text

logger = logging.getLogger("knowledgeai.ingestion")

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg"}
ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt"} | IMAGE_EXTENSIONS

_LOSSLESS_OCR_PROMPT = (
    "Perform a COMPLETE, VERBATIM, ZERO-OMISSION extraction of ALL information contained in this image.\n"
    "RULES:\n"
    "1. Transcribe every single visible word, sentence, heading, subheading, label, bullet, number, date, "
    "currency, unit, formula, code line, footnote, header, footer, watermark, email, URL, phone number, and ID EXACTLY as written.\n"
    "2. Do NOT summarize, paraphrase, shorten, omit, or skip ANY detail.\n"
    "3. Reconstruct every table, form, invoice, or key-value grid as a complete Markdown table or structured key: value list — "
    "keep EVERY row and EVERY column.\n"
    "4. If the image contains charts, graphs, diagrams, flowcharts, screenshots, or visual elements, describe ALL titles, "
    "axes, units, legends, data points/values, nodes, arrows, relationships, and meaningful visual details thoroughly.\n"
    "5. Preserve exact spelling, casing, punctuation, and logical reading order.\n"
    "6. Never invent text that is not visible. If a word is genuinely unreadable, mark it as [illegible].\n"
    "7. Output clean Markdown only (no introductory chatter like 'Here is the extracted text:')."
)


class IngestionError(Exception):
    """Raised when a document cannot be safely parsed or contains no usable text."""

    def __init__(self, message: str, code: str = "extraction_error") -> None:
        super().__init__(message)
        self.message = message
        self.code = code


@dataclass(frozen=True)
class ExtractedPage:
    page: int | None
    text: str


@dataclass(frozen=True)
class ExtractionResult:
    filename: str
    file_type: str
    pages: list[ExtractedPage]
    total_chars: int
    page_count: int
    file_hash: str


def compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def validate_filename_extension(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise IngestionError(
            f"Unsupported file type '{ext or 'unknown'}'. Please upload PDF, DOCX, TXT, PNG, or JPG files.",
            code="unsupported_type",
        )
    return ext


def _normalize_image_for_ocr(data: bytes, ext: str) -> tuple[bytes, str]:
    """Validate real image bytes, correct EXIF rotation, and preserve crisp high-res detail."""
    try:
        with Image.open(io.BytesIO(data)) as img:
            img.verify()
        with Image.open(io.BytesIO(data)) as img:
            img = ImageOps.exif_transpose(img)
            max_side = 2048
            if max(img.size) > max_side:
                img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)

            buf = io.BytesIO()
            if ext == ".png":
                if img.mode not in {"RGB", "RGBA", "L"}:
                    img = img.convert("RGBA")
                img.save(buf, format="PNG", optimize=True)
                return buf.getvalue(), "image/png"

            # JPEG / JPG
            if img.mode != "RGB":
                img = img.convert("RGB")
            img.save(buf, format="JPEG", quality=92, optimize=True)
            return buf.getvalue(), "image/jpeg"
    except Exception as exc:
        raise IngestionError(
            "This image file appears to be corrupted or invalid. Please upload a valid PNG or JPG image.",
            code="corrupted_file",
        ) from exc


def _extract_image_with_gemini(
    image_bytes: bytes,
    mime_type: str,
    gemini_api_key: str,
    gemini_model: str = "gemini-2.5-flash",
    context_hint: str = "",
) -> str:
    """Losslessly extract all visible text, tables, charts, and details via Gemini Vision."""
    if not gemini_api_key:
        logger.warning("Vision OCR requested but GEMINI_API_KEY is not configured on the server.")
        raise IngestionError(
            "Image text extraction is currently unavailable on the server. Please try again later or upload a PDF, DOCX, or TXT file.",
            code="ocr_unavailable",
        )

    prompt = _LOSSLESS_OCR_PROMPT if not context_hint else f"{_LOSSLESS_OCR_PROMPT}\nContext: {context_hint}"
    b64 = base64.b64encode(image_bytes).decode("ascii")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{gemini_model}:generateContent"

    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": mime_type, "data": b64}},
                ],
            }
        ],
        "generationConfig": {
            "temperature": 0.0,
            "maxOutputTokens": 8192,
        },
    }

    last_error: IngestionError | None = None
    for attempt in range(2):
        try:
            res = requests.post(
                url,
                headers={
                    "x-goog-api-key": gemini_api_key,
                    "Content-Type": "application/json",
                },
                json=payload,
                timeout=90,
            )
        except Exception as exc:
            logger.error("Gemini Vision attempt %d failed: %s", attempt + 1, type(exc).__name__)
            last_error = IngestionError(
                "Could not reach the image extraction service. Please check your connection and tap Retry.",
                code="ocr_network_error",
            )
            if attempt == 0:
                time.sleep(1.2)
                continue
            raise last_error from exc

        if res.status_code in {429, 500, 502, 503, 504} and attempt == 0:
            logger.warning("Gemini Vision transient HTTP %s; retrying once...", res.status_code)
            time.sleep(1.5)
            continue

        if res.status_code != 200:
            logger.error("Gemini Vision API returned HTTP %s (model=%s)", res.status_code, gemini_model)
            raise IngestionError(
                "Image text extraction failed temporarily. Please tap Retry or try a clearer image.",
                code="ocr_api_error",
            )

        data = res.json()
        candidates = data.get("candidates") or []
        if not candidates:
            return ""
        parts = candidates[0].get("content", {}).get("parts") or []
        text = "".join(str(p.get("text") or "") for p in parts if not p.get("thought"))
        return clean_text(text)

    if last_error is not None:
        raise last_error
    return ""


def _render_pdf_page_png(pdf_path: Path, page_index_zero_based: int, scale: float = 2.2) -> bytes | None:
    """Render a PDF page to crisp PNG bytes via pypdfium2 for OCR fallback on scanned pages."""
    try:
        import pypdfium2 as pdfium

        pdf_doc = pdfium.PdfDocument(str(pdf_path))
        try:
            page = pdf_doc[page_index_zero_based]
            bitmap = page.render(scale=scale)
            pil_image = bitmap.to_pil()
            buf = io.BytesIO()
            pil_image.save(buf, format="PNG")
            return buf.getvalue()
        finally:
            pdf_doc.close()
    except Exception as exc:
        logger.warning("Could not render PDF page %d for OCR: %s", page_index_zero_based + 1, exc)
        return None


def _extract_image(
    data: bytes,
    ext: str,
    gemini_api_key: str,
    gemini_model: str,
) -> list[ExtractedPage]:
    normalized_bytes, mime_type = _normalize_image_for_ocr(data, ext)
    extracted = _extract_image_with_gemini(
        normalized_bytes,
        mime_type,
        gemini_api_key=gemini_api_key,
        gemini_model=gemini_model,
    )
    if not extracted:
        raise IngestionError(
            "No readable text or visual information could be extracted from this image.",
            code="empty_document",
        )
    return [ExtractedPage(page=1, text=extracted)]


def _extract_pdf(
    path: Path,
    gemini_api_key: str = "",
    gemini_model: str = "gemini-2.5-flash",
) -> list[ExtractedPage]:
    pages: list[ExtractedPage] = []

    # Primary: pdfplumber extracts layout text + structured tables
    try:
        import pdfplumber

        with pdfplumber.open(str(path)) as pdf:
            for idx, page in enumerate(pdf.pages, start=1):
                parts: list[str] = []
                body = page.extract_text() or ""
                body_norm = " ".join(body.lower().split())
                if body.strip():
                    parts.append(body)

                # Extract table rows not already verbatim present in body text
                try:
                    tables = page.extract_tables() or []
                    for table in tables:
                        missing_rows = []
                        for row in table:
                            if not row:
                                continue
                            cells = [str(c).replace("\n", " ").strip() for c in row if c is not None]
                            row_line = " | ".join(cells)
                            row_probe = " ".join(c.lower() for c in cells if c)
                            if any(cells) and row_probe and row_probe not in body_norm:
                                missing_rows.append(row_line)
                        if missing_rows:
                            parts.append("\n".join(missing_rows))
                except Exception:
                    pass

                combined = clean_text("\n\n".join(parts))

                # Scanned / image-only PDF page fallback using Gemini Vision OCR
                if len(combined) < 40 and gemini_api_key:
                    png_bytes = _render_pdf_page_png(path, idx - 1)
                    if png_bytes:
                        try:
                            ocr_text = _extract_image_with_gemini(
                                png_bytes,
                                "image/png",
                                gemini_api_key=gemini_api_key,
                                gemini_model=gemini_model,
                                context_hint=f"Scanned PDF page {idx} of {path.name}",
                            )
                            if ocr_text:
                                combined = clean_text(f"{combined}\n\n{ocr_text}".strip()) if combined else ocr_text
                                logger.info("OCR recovered %d chars from scanned PDF page %d", len(ocr_text), idx)
                        except IngestionError as ocr_exc:
                            logger.warning("PDF page %d OCR skipped: %s", idx, ocr_exc.message)

                if combined:
                    pages.append(ExtractedPage(page=idx, text=combined))
    except Exception as plumber_exc:
        err_lower = str(plumber_exc).lower()
        if "password" in err_lower or "encrypt" in err_lower:
            raise IngestionError(
                "This PDF is password-protected. Please unlock it before uploading.",
                code="password_protected",
            ) from plumber_exc
        logger.warning("pdfplumber failed on %s (%s); trying pypdf fallback", path.name, plumber_exc)

    if pages:
        return pages

    # Fallback: pypdf (+ Vision OCR if encrypted check passes and page text is blank)
    try:
        from pypdf import PdfReader

        reader = PdfReader(str(path))
        if reader.is_encrypted:
            try:
                decrypted = reader.decrypt("")
            except Exception:
                decrypted = 0
            if not decrypted:
                raise IngestionError(
                    "This PDF is password-protected. Please unlock it before uploading.",
                    code="password_protected",
                )

        for idx, page in enumerate(reader.pages, start=1):
            text = clean_text(page.extract_text() or "")
            if len(text) < 40 and gemini_api_key:
                png_bytes = _render_pdf_page_png(path, idx - 1)
                if png_bytes:
                    try:
                        ocr_text = _extract_image_with_gemini(
                            png_bytes,
                            "image/png",
                            gemini_api_key=gemini_api_key,
                            gemini_model=gemini_model,
                            context_hint=f"Scanned PDF page {idx} of {path.name}",
                        )
                        if ocr_text:
                            text = clean_text(f"{text}\n\n{ocr_text}".strip()) if text else ocr_text
                    except IngestionError:
                        pass
            if text:
                pages.append(ExtractedPage(page=idx, text=text))
    except IngestionError:
        raise
    except Exception as pypdf_exc:
        err_lower = str(pypdf_exc).lower()
        if "password" in err_lower or "encrypt" in err_lower:
            raise IngestionError(
                "This PDF is password-protected. Please unlock it before uploading.",
                code="password_protected",
            ) from pypdf_exc
        raise IngestionError(
            "Unable to read this PDF. The file may be corrupted or unsupported.",
            code="corrupted_file",
        ) from pypdf_exc

    if not pages:
        raise IngestionError(
            "No extractable text was found in this PDF. It may be empty or scanned without OCR.",
            code="empty_document",
        )
    return pages


def _extract_docx(
    path: Path,
    gemini_api_key: str = "",
    gemini_model: str = "gemini-2.5-flash",
) -> list[ExtractedPage]:
    try:
        from docx import Document
        from docx.oxml.table import CT_Tbl
        from docx.oxml.text.paragraph import CT_P
        from docx.table import Table
        from docx.text.paragraph import Paragraph

        doc = Document(str(path))
        blocks: list[str] = []
        seen_hf: set[str] = set()

        # Preserve section headers & footers so zero text is lost
        for section in doc.sections:
            for hf in (section.header, section.footer):
                for p in hf.paragraphs:
                    t = p.text.strip()
                    if t and t not in seen_hf:
                        seen_hf.add(t)
                        blocks.append(t)

        # Walk body elements in exact reading order (headings, paragraphs, tables)
        for child in doc.element.body.iterchildren():
            if isinstance(child, CT_P):
                para = Paragraph(child, doc)
                text = para.text.strip()
                if not text:
                    continue
                style_name = (para.style.name if para.style else "").lower()
                if style_name.startswith("heading"):
                    level_digits = "".join(ch for ch in style_name if ch.isdigit())
                    level = min(6, max(1, int(level_digits))) if level_digits else 2
                    blocks.append(f"{'#' * level} {text}")
                elif style_name == "title":
                    blocks.append(f"# {text}")
                else:
                    blocks.append(text)
            elif isinstance(child, CT_Tbl):
                table = Table(child, doc)
                rows: list[str] = []
                for row in table.rows:
                    cells = [cell.text.replace("\n", " ").strip() for cell in row.cells]
                    if any(cells):
                        rows.append(" | ".join(cells))
                if rows:
                    blocks.append("\n".join(rows))

        # Extract embedded images inside DOCX via Gemini Vision (up to 6 images per doc)
        if gemini_api_key:
            img_count = 0
            for rel in doc.part.rels.values():
                if img_count >= 6:
                    break
                if "image" not in str(rel.reltype).lower():
                    continue
                target = getattr(rel, "target_part", None)
                if not target or not getattr(target, "blob", None):
                    continue
                ctype = (getattr(target, "content_type", "") or "").lower()
                if ctype not in {"image/png", "image/jpeg", "image/jpg"}:
                    continue
                mime = "image/png" if ctype == "image/png" else "image/jpeg"
                ext = ".png" if mime == "image/png" else ".jpg"
                try:
                    norm_bytes, norm_mime = _normalize_image_for_ocr(target.blob, ext)
                    ocr_text = _extract_image_with_gemini(
                        norm_bytes,
                        norm_mime,
                        gemini_api_key=gemini_api_key,
                        gemini_model=gemini_model,
                        context_hint=f"Embedded image {img_count + 1} inside {path.name}",
                    )
                    if ocr_text:
                        blocks.append(f"### Embedded Image {img_count + 1}\n{ocr_text}")
                    img_count += 1
                except IngestionError as exc:
                    logger.warning("Embedded DOCX image %d OCR skipped: %s", img_count + 1, exc.message)

        combined = clean_text("\n\n".join(blocks))
    except Exception as exc:
        raise IngestionError(
            "Unable to read this DOCX file. It may be corrupted or password-protected.",
            code="corrupted_file",
        ) from exc

    if not combined:
        raise IngestionError(
            "This DOCX file appears to be empty.",
            code="empty_document",
        )

    return [ExtractedPage(page=1, text=combined)]


def _extract_txt(data: bytes) -> list[ExtractedPage]:
    if not data or not data.strip():
        raise IngestionError("This TXT file is empty.", code="empty_document")

    text = ""
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            text = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue

    cleaned = clean_text(text)
    if not cleaned:
        raise IngestionError("This TXT file contains no readable text.", code="empty_document")

    return [ExtractedPage(page=1, text=cleaned)]


def extract_document(
    filename: str,
    path: Path,
    raw_bytes: bytes | None = None,
    gemini_api_key: str = "",
    gemini_model: str = "gemini-2.5-flash",
) -> ExtractionResult:
    """Validate and extract complete structured text from PDF, DOCX, TXT, PNG, JPG, or JPEG."""
    ext = validate_filename_extension(filename)
    data = raw_bytes if raw_bytes is not None else path.read_bytes()
    if not data:
        raise IngestionError("The uploaded file is empty (0 bytes).", code="empty_document")

    file_hash = compute_sha256(data)

    if ext in IMAGE_EXTENSIONS:
        pages = _extract_image(data, ext, gemini_api_key=gemini_api_key, gemini_model=gemini_model)
    elif ext == ".pdf":
        pages = _extract_pdf(path, gemini_api_key=gemini_api_key, gemini_model=gemini_model)
    elif ext == ".docx":
        pages = _extract_docx(path, gemini_api_key=gemini_api_key, gemini_model=gemini_model)
    elif ext == ".txt":
        pages = _extract_txt(data)
    else:  # pragma: no cover - guarded above
        raise IngestionError(f"Unsupported file extension: {ext}", code="unsupported_type")

    total_chars = sum(len(p.text) for p in pages)
    if total_chars == 0:
        raise IngestionError("No readable text could be extracted from this file.", code="empty_document")

    logger.info("Extracted %s (%s): %d page(s), %d chars", filename, ext, len(pages), total_chars)
    return ExtractionResult(
        filename=Path(filename).name,
        file_type=ext.lstrip(".").upper(),
        pages=pages,
        total_chars=total_chars,
        page_count=len(pages),
        file_hash=file_hash,
    )
