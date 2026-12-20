"""Automated backend and RAG pipeline tests for KnowledgeAI."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import app as app_module
from backend.chunking import chunk_pages, clean_text
from backend.config import load_settings
from backend.ingestion import IngestionError, extract_document

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SAMPLE_DOCS = PROJECT_ROOT / "data" / "docs"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("EMBEDDING_PROVIDER", "tfidf")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("GROQ_API_KEY", "")
    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    monkeypatch.setenv("MIN_SIMILARITY_THRESHOLD", "0.14")
    cfg = load_settings(base_dir=tmp_path)
    test_app = app_module.create_app(cfg)
    with TestClient(test_app) as tc:
        yield tc, cfg


def test_clean_text_preserves_structure():
    raw = "(cid:127) Item one\r\n(cid:127) Item two\n\n\nSECTION HEADER\nlearn-\ning systems\n"
    cleaned = clean_text(raw)
    assert "• Item one" in cleaned
    assert "• Item two" in cleaned
    assert "SECTION HEADER\nlearning systems" in cleaned
    assert "\n\n" in cleaned
    assert "(cid:" not in cleaned


def test_chunk_pages_preserves_headings_and_page_numbers():
    pages = [
        (1, "INTRODUCTION\n\n" + "Sentence about machine learning. " * 25),
        (2, "EVALUATION METRICS\n\nPrecision measures exactness. Recall measures coverage."),
    ]
    chunks = chunk_pages(pages, chunk_size=400, overlap=80)
    assert len(chunks) >= 3
    assert chunks[0].page == 1
    assert chunks[0].heading == "INTRODUCTION"
    page2 = [c for c in chunks if c.page == 2]
    assert page2
    assert page2[0].heading == "EVALUATION METRICS"
    assert all(len(c.text) <= 520 for c in chunks)


def test_extract_sample_documents_pdf_docx_txt():
    for fname in ("Artificial_Intelligence.txt", "Deep_Learning.docx", "Machine_Learning.pdf"):
        path = SAMPLE_DOCS / fname
        assert path.exists(), f"Missing sample file: {fname}"
        result = extract_document(fname, path)
        assert result.total_chars > 200
        assert result.page_count >= 1
        assert all(p.page is not None and p.page >= 1 for p in result.pages)


def test_extract_error_cases(tmp_path):
    empty_txt = tmp_path / "empty.txt"
    empty_txt.write_text("   \n  ", encoding="utf-8")
    with pytest.raises(IngestionError) as exc_info:
        extract_document("empty.txt", empty_txt)
    assert exc_info.value.code == "empty_document"

    bad_pdf = tmp_path / "corrupt.pdf"
    bad_pdf.write_bytes(b"not a real pdf file at all")
    with pytest.raises(IngestionError) as exc_info:
        extract_document("corrupt.pdf", bad_pdf)
    assert exc_info.value.code in {"corrupted_file", "empty_document"}

    bad_ext = tmp_path / "malware.exe"
    bad_ext.write_bytes(b"MZ")
    with pytest.raises(IngestionError) as exc_info:
        extract_document("malware.exe", bad_ext)
    assert exc_info.value.code == "unsupported_type"

    corrupt_png = tmp_path / "broken.png"
    corrupt_png.write_bytes(b"not a valid png")
    with pytest.raises(IngestionError) as exc_info:
        extract_document("broken.png", corrupt_png)
    assert exc_info.value.code == "corrupted_file"

    # Valid tiny PNG without GEMINI_API_KEY should return clear ocr_unavailable error
    from PIL import Image

    tiny_png = tmp_path / "valid.png"
    Image.new("RGB", (64, 64), color=(255, 255, 255)).save(tiny_png, format="PNG")
    with pytest.raises(IngestionError) as exc_info:
        extract_document("valid.png", tiny_png, gemini_api_key="")
    assert exc_info.value.code == "ocr_unavailable"


def test_full_upload_duplicate_delete_restore_and_permanent_delete(client):
    tc, _ = client

    ai_bytes = (SAMPLE_DOCS / "Artificial_Intelligence.txt").read_bytes()
    r1 = tc.post("/upload", files={"file": ("Artificial_Intelligence.txt", ai_bytes, "text/plain")})
    assert r1.status_code == 200
    body1 = r1.json()
    assert body1["duplicate"] is False
    doc_id = body1["doc_id"]

    # Wait/check status (TestClient runs BackgroundTasks synchronously)
    status = tc.get(f"/documents/{doc_id}/status").json()
    assert status["status"] == "ready"
    assert status["chunk_count"] >= 1

    # Duplicate upload should be detected by SHA-256 hash
    r_dup = tc.post("/upload", files={"file": ("AI_Copy.txt", ai_bytes, "text/plain")})
    assert r_dup.status_code == 200
    assert r_dup.json()["duplicate"] is True

    # Preview returns extracted pages
    preview = tc.get(f"/documents/{doc_id}/preview")
    assert preview.status_code == 200
    assert len(preview.json()["pages"]) >= 1

    # Soft delete removes from active docs & index, adds to trash
    d_res = tc.delete(f"/documents/{doc_id}")
    assert d_res.status_code == 200
    assert tc.get("/documents").json() == []
    assert len(tc.get("/trash").json()) == 1

    # Search after delete must NOT return trashed document
    chat_after_del = tc.post("/chat", json={"message": "What are the three types of AI?"}).json()
    assert chat_after_del["sources"] == []
    assert chat_after_del["grounded"] is False

    # Undo restores file AND re-indexes it cleanly
    u_res = tc.post(f"/documents/undo/{doc_id}")
    assert u_res.status_code == 200
    assert u_res.json()["status"] == "ready"
    assert len(tc.get("/documents").json()) == 1

    chat_after_undo = tc.post("/chat", json={"message": "What are the three types of AI?"}).json()
    assert chat_after_undo["grounded"] is True
    assert len(chat_after_undo["sources"]) >= 1
    assert any(s["doc"] == "Artificial_Intelligence.txt" for s in chat_after_undo["sources"])

    # Trash & permanent delete
    tc.delete(f"/documents/{doc_id}")
    perm = tc.delete(f"/trash/{doc_id}")
    assert perm.status_code == 200
    assert tc.get("/trash").json() == []


def test_exact_document_filtering_no_substring_leak(client):
    tc, _ = client

    tc.post(
        "/upload",
        files={"file": ("AI.txt", b"Alpha robotics uses quantum sensors for navigation and mapping.", "text/plain")},
    )
    tc.post(
        "/upload",
        files={"file": ("OpenAI.txt", b"Beta linguistics builds transformer language models for summarization.", "text/plain")},
    )

    res = tc.post(
        "/chat",
        json={
            "message": "transformer language models",
            "docs": ["AI.txt"],
        },
    ).json()
    assert all(s["doc"] == "AI.txt" for s in res["sources"])
    assert res["grounded"] is False or not any(s["doc"] == "OpenAI.txt" for s in res["sources"])


def test_batch_upload_irrelevant_query_and_sse_streaming(client):
    tc, _ = client

    batch_files = [
        ("files", ("Artificial_Intelligence.txt", (SAMPLE_DOCS / "Artificial_Intelligence.txt").read_bytes(), "text/plain")),
        ("files", ("Deep_Learning.docx", (SAMPLE_DOCS / "Deep_Learning.docx").read_bytes(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
        ("files", ("Machine_Learning.pdf", (SAMPLE_DOCS / "Machine_Learning.pdf").read_bytes(), "application/pdf")),
    ]
    res = tc.post("/upload/batch", files=batch_files)
    assert res.status_code == 200
    assert len(res.json()["results"]) == 3
    assert len(tc.get("/documents").json()) == 3

    # Suggestions derived from real headings/docs
    sug = tc.get("/suggestions").json()["questions"]
    assert len(sug) >= 1

    # Relevant query returns grounded citations
    hit = tc.post("/chat", json={"message": "What is Narrow AI, General AI, and Super AI?"}).json()
    assert hit["grounded"] is True
    assert hit["confidence"] in {"High", "Medium", "Low"}
    assert hit["sources"][0]["doc"] == "Artificial_Intelligence.txt"

    # Follow-up question with history
    follow = tc.post(
        "/chat",
        json={
            "message": "Explain its uses in healthcare",
            "history": [
                {"role": "user", "content": "What is Artificial Intelligence?"},
                {"role": "assistant", "content": hit["reply"]},
            ],
        },
    ).json()
    assert follow["grounded"] is True
    assert any("healthcare" in s["excerpt"].lower() for s in follow["sources"])

    # Irrelevant query must NOT return fabricated facts
    miss = tc.post("/chat", json={"message": "sourdough banana bread baking temperature fahrenheit"}).json()
    assert miss["grounded"] is False
    assert miss["sources"] == []

    # SSE stream emits meta -> delta -> done
    with tc.stream("POST", "/chat/stream", json={"message": "What is supervised learning?"}) as stream:
        assert stream.status_code == 200
        raw_text = stream.read().decode("utf-8")
    assert "event: meta" in raw_text
    assert "event: delta" in raw_text
    assert "event: done" in raw_text

    # Parse meta payload
    for block in raw_text.split("\n\n"):
        if block.startswith("event: meta\n"):
            data_line = block.split("\ndata: ", 1)[1]
            meta = json.loads(data_line)
            assert "sources" in meta
            assert "confidence" in meta
            break


def test_real_pdf_and_txt_export(client):
    tc, _ = client
    payload = {
        "title": "AI Study Notes",
        "messages": [
            {"role": "user", "content": "What is AI?"},
            {
                "role": "assistant",
                "content": "AI refers to machines performing tasks requiring human intelligence — including reasoning and learning.",
                "confidence": "High",
                "sources": [{"doc": "Artificial_Intelligence.txt", "page": 1}],
            },
        ],
    }

    txt_res = tc.post("/export/txt", json=payload)
    assert txt_res.status_code == 200
    assert "Artificial_Intelligence.txt" in txt_res.text

    pdf_res = tc.post("/export/pdf", json=payload)
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"
    assert pdf_res.content.startswith(b"%PDF-")


def test_health_and_path_traversal_protection(client):
    tc, _ = client
    h = tc.get("/health")
    assert h.status_code == 200
    data = h.json()
    assert data["status"] == "ok"
    assert "index" in data
    assert len(data["sample_docs_available"]) == 3

    bad = tc.delete("/documents/..%2F..%2Fetc%2Fpasswd")
    assert bad.status_code in {400, 404}
