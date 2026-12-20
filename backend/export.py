"""Real PDF and TXT/Markdown export helpers for conversations."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any


def _safe_latin1(text: str) -> str:
    """Replace common Unicode punctuation for built-in PDF core fonts so fpdf2 never errors."""
    replacements = {
        "\u2018": "'",
        "\u2019": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u2013": "-",
        "\u2014": "--",
        "\u2022": "*",
        "\u2026": "...",
        "\u00a0": " ",
        "\u2192": "->",
        "\u2713": "[ok]",
        "\u26a0": "[!]",
    }
    for src, dst in replacements.items():
        text = text.replace(src, dst)
    # Strip remaining markdown bold/header noise cleanly for plain PDF text
    text = re.sub(r"^#{1,6}\s+", "", text, flags=re.MULTILINE)
    text = text.replace("**", "").replace("`", "")
    return text.encode("latin-1", errors="replace").decode("latin-1")


def export_conversation_txt(title: str, messages: list[dict[str, Any]]) -> str:
    lines = [
        title or "KnowledgeAI Conversation",
        f"Exported: {datetime.now().strftime('%Y-%m-%d %H:%M')}",
        "=" * 64,
        "",
    ]
    for msg in messages:
        role = "USER" if msg.get("role") == "user" else "KNOWLEDGEAI"
        content = (msg.get("content") or "").strip()
        lines.append(f"[{role}]")
        lines.append(content)

        sources = msg.get("sources") or []
        if sources:
            unique_refs = []
            for s in sources:
                doc = s.get("doc") or s.get("filename") or ""
                page = f" (p. {s['page']})" if s.get("page") else ""
                label = f"{doc}{page}"
                if label and label not in unique_refs:
                    unique_refs.append(label)
            if unique_refs:
                lines.append(f"Sources: {', '.join(unique_refs)}")

        if msg.get("confidence"):
            lines.append(f"Confidence: {msg['confidence']}")
        lines.extend(["", "-" * 64, ""])

    return "\n".join(lines).rstrip() + "\n"


def export_conversation_pdf(title: str, messages: list[dict[str, Any]]) -> bytes:
    """Generate a real binary PDF document using fpdf2."""
    from fpdf import FPDF

    class TranscriptPDF(FPDF):
        def header(self) -> None:
            self.set_font("Helvetica", "B", 10)
            self.set_text_color(100, 116, 139)
            self.cell(0, 7, "KnowledgeAI  |  Conversation Export", new_x="LMARGIN", new_y="NEXT")
            self.set_draw_color(226, 232, 240)
            self.line(self.l_margin, self.get_y(), self.w - self.r_margin, self.get_y())
            self.ln(4)

        def footer(self) -> None:
            self.set_y(-13)
            self.set_font("Helvetica", "", 8)
            self.set_text_color(148, 163, 184)
            self.cell(0, 8, f"Page {self.page_no()}", align="C")

    pdf = TranscriptPDF(format="A4")
    pdf.set_auto_page_break(auto=True, margin=18)
    pdf.set_margins(16, 16, 16)
    pdf.add_page()

    safe_title = _safe_latin1(title or "KnowledgeAI Conversation")
    pdf.set_font("Helvetica", "B", 16)
    pdf.set_text_color(15, 23, 42)
    pdf.multi_cell(0, 9, safe_title, new_x="LMARGIN", new_y="NEXT")

    pdf.set_font("Helvetica", "", 9)
    pdf.set_text_color(100, 116, 139)
    pdf.cell(
        0,
        6,
        f"Exported on {datetime.now().strftime('%B %d, %Y at %H:%M')}  |  {len(messages)} message(s)",
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.ln(5)

    for msg in messages:
        is_user = msg.get("role") == "user"
        role_label = "YOU" if is_user else "KNOWLEDGEAI"
        content = _safe_latin1((msg.get("content") or "").strip())

        # Role label pill
        pdf.set_font("Helvetica", "B", 9)
        if is_user:
            pdf.set_text_color(79, 70, 229)
        else:
            pdf.set_text_color(13, 148, 136)
        pdf.cell(0, 6, role_label, new_x="LMARGIN", new_y="NEXT")

        # Message body
        pdf.set_font("Helvetica", "", 10)
        pdf.set_text_color(30, 41, 59)
        pdf.set_fill_color(241, 245, 249) if is_user else pdf.set_fill_color(248, 250, 252)
        pdf.multi_cell(0, 5.8, content or "(empty message)", fill=True, border=0, new_x="LMARGIN", new_y="NEXT")

        # Citations & confidence metadata
        sources = msg.get("sources") or []
        meta_parts: list[str] = []
        if sources:
            unique_refs = []
            for s in sources:
                doc = s.get("doc") or s.get("filename") or ""
                page = f" p.{s['page']}" if s.get("page") else ""
                lbl = f"{doc}{page}"
                if lbl and lbl not in unique_refs:
                    unique_refs.append(lbl)
            if unique_refs:
                meta_parts.append("Sources: " + ", ".join(unique_refs))
        if msg.get("confidence"):
            meta_parts.append(f"Confidence: {msg['confidence']}")

        if meta_parts:
            pdf.set_font("Helvetica", "I", 8.5)
            pdf.set_text_color(100, 116, 139)
            pdf.multi_cell(0, 5, _safe_latin1("  |  ".join(meta_parts)), new_x="LMARGIN", new_y="NEXT")

        pdf.ln(4)

    return bytes(pdf.output())
