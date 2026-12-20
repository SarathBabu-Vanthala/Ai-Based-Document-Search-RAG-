"""KnowledgeAI FastAPI application — modular hybrid RAG backend."""

from __future__ import annotations

import json
import logging
import os
import shutil
import uuid
from collections import OrderedDict
from collections.abc import Iterator
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Lock
from typing import Any

from fastapi import BackgroundTasks, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.chunking import chunk_pages
from backend.config import Settings, configure_logging, load_settings, safe_resolve_within
from backend.embeddings import create_embedding_backend
from backend.export import export_conversation_pdf, export_conversation_txt
from backend.ingestion import (
    ALLOWED_EXTENSIONS,
    IngestionError,
    compute_sha256,
    extract_document,
    validate_filename_extension,
)
from backend.llm import (
    LLMService,
    compute_confidence,
    expand_query_abbreviations,
    format_citations,
    generate_starter_questions,
    is_greeting_or_smalltalk,
    is_overview_or_meta_query,
    normalize_history,
)
from backend.retrieval import HybridVectorStore
from backend.store import DocumentStore, utc_now_iso

settings: Settings = load_settings()
logger = configure_logging(settings.log_level)


class AppRuntime:
    """Encapsulates mutable backend services for clean testing and restart safety."""

    def __init__(self, cfg: Settings) -> None:
        self.settings = cfg
        self.embedder = create_embedding_backend(cfg.embedding_provider, cfg.embedding_model)
        self.doc_store = DocumentStore(cfg.catalog_path)
        self.vector_store = HybridVectorStore(
            embedding_backend=self.embedder,
            index_path=cfg.index_path,
            chunks_path=cfg.chunks_path,
            vectorizer_path=cfg.vectorizer_path,
            meta_path=cfg.index_meta_path,
        )
        self.llm = LLMService(cfg)
        self._sessions: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._session_lock = Lock()

        self._bootstrap_existing_files()

    def _bootstrap_existing_files(self) -> None:
        """
        Register any untracked files already in uploaded_docs/ and rebuild
        the index if the embedding backend fingerprint changed between runs.
        """
        cfg = self.settings
        known_stored = {d.get("stored_name") for d in self.doc_store.list_active()}
        known_stored |= {d.get("stored_name") for d in self.doc_store.list_trashed()}

        for entry in sorted(cfg.upload_dir.iterdir()):
            if not entry.is_file() or entry.name.startswith("."):
                continue
            if entry.suffix.lower() not in ALLOWED_EXTENSIONS:
                continue
            if entry.name in known_stored:
                continue
            doc_id = uuid.uuid4().hex[:12]
            self.doc_store.upsert(
                doc_id,
                {
                    "filename": entry.name,
                    "stored_name": entry.name,
                    "file_type": entry.suffix.lstrip(".").upper(),
                    "size_bytes": entry.stat().st_size,
                    "status": "queued",
                    "progress": 10,
                    "uploaded_at": utc_now_iso(),
                },
            )
            self.index_document_sync(doc_id)

        if self.vector_store.needs_reindex:
            logger.info("Rebuilding vector index for active documents due to provider/state change.")
            for doc in self.doc_store.list_active():
                if doc.get("status") in {"ready", "queued", "processing"}:
                    self.index_document_sync(doc["id"])

    def get_session(self, session_id: str) -> dict[str, Any]:
        sid = (session_id or "default")[:80]
        with self._session_lock:
            if sid in self._sessions:
                self._sessions.move_to_end(sid)
                return self._sessions[sid]
            while len(self._sessions) >= self.settings.max_sessions:
                self._sessions.popitem(last=False)
            state: dict[str, Any] = {"last_query": "", "turn_count": 0}
            self._sessions[sid] = state
            return state

    def index_document_sync(self, doc_id: str) -> dict[str, Any] | None:
        """Extract, clean, chunk, embed, and atomically index a document."""
        doc = self.doc_store.get(doc_id)
        if not doc or doc.get("status") == "trashed":
            return None

        self.doc_store.update(doc_id, status="processing", progress=25, error=None, error_code=None)
        stored_name = doc.get("stored_name") or doc.get("filename") or ""
        try:
            file_path = safe_resolve_within(self.settings.upload_dir, stored_name)
            if not file_path.exists():
                raise IngestionError("Stored file could not be found on disk.", code="missing_file")

            extraction = extract_document(
                doc["filename"],
                file_path,
                gemini_api_key=self.settings.gemini_api_key,
                gemini_model=self.settings.gemini_model,
            )
            self.doc_store.update(doc_id, progress=55, page_count=extraction.page_count, total_chars=extraction.total_chars)

            raw_chunks = chunk_pages(
                [(p.page, p.text) for p in extraction.pages],
                chunk_size=self.settings.chunk_size,
                overlap=self.settings.chunk_overlap,
            )
            if not raw_chunks:
                raise IngestionError("No indexable text chunks could be created from this document.", code="empty_document")

            headings = list(dict.fromkeys(c.heading for c in raw_chunks if c.heading))[:16]
            chunk_records = [
                {
                    "doc_id": doc_id,
                    "filename": doc["filename"],
                    "page": c.page,
                    "heading": c.heading,
                    "chunk_index": c.chunk_index,
                    "text": c.text,
                }
                for c in raw_chunks
            ]

            self.doc_store.update(doc_id, progress=80)
            self.vector_store.add_document_chunks(doc_id, chunk_records)

            return self.doc_store.update(
                doc_id,
                status="ready",
                progress=100,
                file_hash=extraction.file_hash,
                file_type=extraction.file_type,
                page_count=extraction.page_count,
                chunk_count=len(chunk_records),
                total_chars=extraction.total_chars,
                headings=headings,
                indexed_at=utc_now_iso(),
                error=None,
                error_code=None,
            )
        except IngestionError as exc:
            logger.warning("Ingestion error for %s (%s): %s", doc.get("filename"), exc.code, exc.message)
            self.vector_store.remove_document(doc_id)
            return self.doc_store.update(
                doc_id,
                status="error",
                progress=0,
                error=exc.message,
                error_code=exc.code,
            )
        except Exception as exc:
            logger.exception("Unexpected error indexing %s", doc.get("filename"))
            self.vector_store.remove_document(doc_id)
            return self.doc_store.update(
                doc_id,
                status="error",
                progress=0,
                error=f"Processing failed: {type(exc).__name__}. Please try re-uploading the file.",
                error_code="processing_error",
            )

    def resolve_allowed_doc_ids(self, selected: list[str] | None) -> set[str] | None:
        """
        Convert client-supplied document identifiers (doc_id or exact filename)
        into exact ready doc_ids. Returns None if no filter was specified (search all ready docs).
        """
        ready_ids = self.doc_store.list_ready_ids()
        if not selected:
            return ready_ids if ready_ids else set()

        matched: set[str] = set()
        for item in selected:
            clean = str(item).strip()
            if not clean:
                continue
            doc = self.doc_store.resolve(clean, include_trashed=False)
            if doc and doc["id"] in ready_ids:
                matched.add(doc["id"])
        return matched


runtime: AppRuntime | None = None


def get_runtime() -> AppRuntime:
    global runtime
    if runtime is None:
        runtime = AppRuntime(settings)
    return runtime


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    history: list[dict[str, Any]] | None = None
    docs: list[str] | None = None
    config: dict[str, Any] | None = None


class ExportRequest(BaseModel):
    title: str = "KnowledgeAI Conversation"
    messages: list[dict[str, Any]] = Field(default_factory=list)


def create_app(custom_settings: Settings | None = None) -> FastAPI:
    global runtime, settings
    cfg = custom_settings or settings
    settings = cfg
    cfg.ensure_dirs()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        global runtime
        runtime = AppRuntime(cfg)
        logger.info(
            "KnowledgeAI started | embeddings=%s (%s) | llm_configured=%s (%s)",
            runtime.embedder.provider,
            runtime.embedder.model_name,
            runtime.llm.is_configured,
            runtime.llm.active_model,
        )
        yield

    application = FastAPI(
        title="KnowledgeAI RAG API",
        version="2.0.0",
        description="Hybrid RAG document search and conversational knowledge retrieval backend.",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.cors_origins),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.mount("/files", StaticFiles(directory=str(cfg.upload_dir)), name="files")

    @application.middleware("http")
    async def add_security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        # Prevent search engines from indexing raw backend API endpoints or uploaded user files
        response.headers.setdefault("X-Robots-Tag", "noindex, nofollow")
        return response

    @application.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception):
        logger.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=500,
            content={"detail": "An internal server error occurred. Check backend logs for details."},
        )

    @application.get("/robots.txt", include_in_schema=False)
    def backend_robots():
        return Response(content="User-agent: *\nDisallow: /\n", media_type="text/plain; charset=utf-8")

    # ── Health & Status ───────────────────────────────────────────────────
    @application.get("/")
    def root():
        rt = get_runtime()
        return {
            "status": "ok",
            "service": "KnowledgeAI RAG API",
            "version": "2.0.0",
            "docs_url": "/docs",
            "health_url": "/health",
            "stats": rt.vector_store.stats(),
        }

    @application.get("/health")
    def health():
        rt = get_runtime()
        active_docs = rt.doc_store.list_active()
        sample_files = (
            sorted(
                f.name
                for f in rt.settings.sample_docs_dir.iterdir()
                if f.is_file() and f.suffix.lower() in ALLOWED_EXTENSIONS
            )
            if rt.settings.sample_docs_dir.exists()
            else []
        )
        return {
            "status": "ok",
            "llm_configured": rt.llm.is_configured,
            "llm_provider": rt.settings.llm_provider,
            "llm_model": rt.llm.active_model,
            "documents_total": len(active_docs),
            "documents_ready": sum(1 for d in active_docs if d.get("status") == "ready"),
            "documents_processing": sum(1 for d in active_docs if d.get("status") in {"queued", "processing"}),
            "trash_count": len(rt.doc_store.list_trashed()),
            "index": rt.vector_store.stats(),
            "sample_docs_available": sample_files,
            "max_upload_mb": rt.settings.max_upload_bytes // (1024 * 1024),
        }

    # ── Document Lifecycle Helpers ────────────────────────────────────────
    async def _ingest_uploaded_file(upload_file: UploadFile, background_tasks: BackgroundTasks) -> dict[str, Any]:
        rt = get_runtime()
        original_name = Path(upload_file.filename or "").name.strip()
        if not original_name:
            raise HTTPException(status_code=400, detail="Missing filename.")

        try:
            ext = validate_filename_extension(original_name)
        except IngestionError as exc:
            raise HTTPException(status_code=400, detail=exc.message) from exc

        data = await upload_file.read()
        if not data:
            raise HTTPException(status_code=400, detail=f"'{original_name}' is empty (0 bytes).")
        if len(data) > rt.settings.max_upload_bytes:
            limit_mb = rt.settings.max_upload_bytes // (1024 * 1024)
            actual_mb = len(data) / (1024 * 1024)
            raise HTTPException(
                status_code=413,
                detail=(
                    f"'{original_name}' is {actual_mb:.1f} MB, which exceeds the "
                    f"{limit_mb} MB maximum file size limit. Please upload a smaller file."
                ),
            )

        file_hash = compute_sha256(data)
        existing_active = rt.doc_store.find_by_hash(file_hash, include_trashed=False)
        if existing_active:
            return {
                "status": "duplicate",
                "duplicate": True,
                "message": f"'{original_name}' is already uploaded as '{existing_active['filename']}'.",
                "file": existing_active["filename"],
                "document": rt.doc_store.public_view(existing_active),
            }

        # Avoid clobbering another active file with the same name but different content
        doc_id = uuid.uuid4().hex[:12]
        stored_name = f"{doc_id}_{original_name}"
        target_path = safe_resolve_within(rt.settings.upload_dir, stored_name)
        target_path.write_bytes(data)

        record = rt.doc_store.upsert(
            doc_id,
            {
                "filename": original_name,
                "stored_name": stored_name,
                "file_hash": file_hash,
                "file_type": ext.lstrip(".").upper(),
                "size_bytes": len(data),
                "page_count": 0,
                "chunk_count": 0,
                "total_chars": 0,
                "status": "queued",
                "progress": 10,
                "headings": [],
                "error": None,
                "error_code": None,
                "uploaded_at": utc_now_iso(),
            },
        )

        background_tasks.add_task(rt.index_document_sync, doc_id)
        logger.info("Queued upload '%s' (doc_id=%s, %d bytes)", original_name, doc_id, len(data))
        return {
            "status": "queued",
            "duplicate": False,
            "file": original_name,
            "doc_id": doc_id,
            "document": rt.doc_store.public_view(record),
        }

    # ── Document Endpoints ────────────────────────────────────────────────
    @application.get("/documents")
    def list_documents():
        rt = get_runtime()
        return [rt.doc_store.public_view(d) for d in rt.doc_store.list_active()]

    @application.post("/upload")
    async def upload_single(background_tasks: BackgroundTasks, file: UploadFile = File(...)):
        return await _ingest_uploaded_file(file, background_tasks)

    @application.post("/upload/batch")
    async def upload_batch(background_tasks: BackgroundTasks, files: list[UploadFile] = File(...)):
        results = []
        for f in files:
            try:
                results.append(await _ingest_uploaded_file(f, background_tasks))
            except HTTPException as exc:
                results.append(
                    {
                        "status": "error",
                        "file": Path(f.filename or "unknown").name,
                        "error": exc.detail,
                    }
                )
        return {"results": results}

    @application.post("/documents/import-samples")
    def import_sample_documents(background_tasks: BackgroundTasks):
        rt = get_runtime()
        if not rt.settings.sample_docs_dir.exists():
            raise HTTPException(status_code=404, detail="No sample documents folder found.")

        imported: list[dict[str, Any]] = []
        skipped: list[str] = []

        for sample_path in sorted(rt.settings.sample_docs_dir.iterdir()):
            if not sample_path.is_file() or sample_path.suffix.lower() not in ALLOWED_EXTENSIONS:
                continue
            data = sample_path.read_bytes()
            file_hash = compute_sha256(data)
            if rt.doc_store.find_by_hash(file_hash, include_trashed=False):
                skipped.append(sample_path.name)
                continue

            doc_id = uuid.uuid4().hex[:12]
            stored_name = f"{doc_id}_{sample_path.name}"
            dst = safe_resolve_within(rt.settings.upload_dir, stored_name)
            shutil.copy2(sample_path, dst)

            record = rt.doc_store.upsert(
                doc_id,
                {
                    "filename": sample_path.name,
                    "stored_name": stored_name,
                    "file_hash": file_hash,
                    "file_type": sample_path.suffix.lstrip(".").upper(),
                    "size_bytes": len(data),
                    "status": "queued",
                    "progress": 10,
                    "uploaded_at": utc_now_iso(),
                },
            )
            background_tasks.add_task(rt.index_document_sync, doc_id)
            imported.append(rt.doc_store.public_view(record))

        return {"imported": imported, "skipped": skipped}

    @application.get("/documents/{doc_identifier}/status")
    def document_status(doc_identifier: str):
        rt = get_runtime()
        doc = rt.doc_store.resolve(doc_identifier, include_trashed=True)
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")
        return rt.doc_store.public_view(doc)

    @application.get("/documents/{doc_identifier}/preview")
    def preview_document(doc_identifier: str):
        rt = get_runtime()
        doc = rt.doc_store.resolve(doc_identifier, include_trashed=False)
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")

        chunks = rt.vector_store.get_document_chunks(doc["id"])
        pages_map: dict[int, list[str]] = {}
        for ch in chunks:
            page_num = ch.get("page") or 1
            pages_map.setdefault(page_num, []).append(ch["text"])

        pages = [
            {"page": page_num, "text": "\n\n".join(texts)}
            for page_num, texts in sorted(pages_map.items())
        ]
        return {
            "document": rt.doc_store.public_view(doc),
            "file_url": f"/files/{doc['stored_name']}",
            "pages": pages,
        }

    @application.post("/documents/{doc_identifier}/retry")
    def retry_document(doc_identifier: str, background_tasks: BackgroundTasks):
        rt = get_runtime()
        doc = rt.doc_store.resolve(doc_identifier, include_trashed=False)
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")
        rt.doc_store.update(doc["id"], status="queued", progress=10, error=None, error_code=None)
        background_tasks.add_task(rt.index_document_sync, doc["id"])
        return {"status": "queued", "document": rt.doc_store.public_view(rt.doc_store.get(doc["id"]) or doc)}

    @application.delete("/documents/{doc_identifier}")
    def soft_delete_document(doc_identifier: str):
        rt = get_runtime()
        doc = rt.doc_store.resolve(doc_identifier, include_trashed=False)
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")

        stored_name = doc.get("stored_name") or doc["filename"]
        try:
            src = safe_resolve_within(rt.settings.upload_dir, stored_name)
            dst = safe_resolve_within(rt.settings.trash_dir, stored_name)
            if src.exists():
                shutil.move(str(src), str(dst))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        rt.vector_store.remove_document(doc["id"])
        updated = rt.doc_store.update(doc["id"], status="trashed", progress=0, deleted_at=utc_now_iso())
        return {
            "status": "trashed",
            "doc_id": doc["id"],
            "file": doc["filename"],
            "document": rt.doc_store.public_view(updated or doc),
        }

    # ── Trash Endpoints ───────────────────────────────────────────────────
    @application.get("/trash")
    def list_trash():
        rt = get_runtime()
        return [rt.doc_store.public_view(d) for d in rt.doc_store.list_trashed()]

    @application.post("/documents/undo/{doc_identifier}")
    def restore_document(doc_identifier: str):
        rt = get_runtime()
        doc = rt.doc_store.resolve(doc_identifier, include_trashed=True)
        if not doc or doc.get("status") != "trashed":
            raise HTTPException(status_code=404, detail="Document not found in trash.")

        stored_name = doc.get("stored_name") or doc["filename"]
        try:
            src = safe_resolve_within(rt.settings.trash_dir, stored_name)
            dst = safe_resolve_within(rt.settings.upload_dir, stored_name)
            if not src.exists():
                raise HTTPException(status_code=404, detail="Trashed file is missing from disk.")
            shutil.move(str(src), str(dst))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        rt.doc_store.update(doc["id"], status="queued", progress=15, deleted_at=None)
        reindexed = rt.index_document_sync(doc["id"])
        return {
            "status": reindexed.get("status") if reindexed else "ready",
            "doc_id": doc["id"],
            "file": doc["filename"],
            "document": rt.doc_store.public_view(reindexed or doc),
        }

    @application.delete("/trash/{doc_identifier}")
    def permanent_delete_document(doc_identifier: str):
        rt = get_runtime()
        doc = rt.doc_store.resolve(doc_identifier, include_trashed=True)
        if not doc or doc.get("status") != "trashed":
            raise HTTPException(status_code=404, detail="Document not found in trash.")

        stored_name = doc.get("stored_name") or doc["filename"]
        try:
            target = safe_resolve_within(rt.settings.trash_dir, stored_name)
            if target.exists():
                target.unlink()
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        rt.vector_store.remove_document(doc["id"])
        rt.doc_store.remove(doc["id"])
        return {"status": "deleted", "doc_id": doc["id"], "file": doc["filename"]}

    # ── Suggestions ───────────────────────────────────────────────────────
    @application.get("/suggestions")
    def suggestions():
        rt = get_runtime()
        return {"questions": generate_starter_questions(rt.doc_store.list_active())}

    # ── Shared RAG Pipeline Helper ────────────────────────────────────────
    def _prepare_rag(req: ChatRequest) -> dict[str, Any]:
        rt = get_runtime()
        query = req.message.strip()
        if not query:
            raise HTTPException(status_code=400, detail="Message cannot be empty.")

        greeting_reply = is_greeting_or_smalltalk(query)
        if greeting_reply:
            return {
                "direct_reply": greeting_reply,
                "confidence": "High",
                "grounded": True,
                "sources": [],
                "follow_ups": generate_starter_questions(rt.doc_store.list_active())[:3],
                "rewritten_query": query,
            }

        session_id = str((req.config or {}).get("session") or "default")
        session = rt.get_session(session_id)
        history = normalize_history(req.history)

        allowed_ids = rt.resolve_allowed_doc_ids(req.docs)
        if not allowed_ids:
            active_docs = rt.doc_store.list_active()
            if not active_docs:
                msg = (
                    "Your document library is currently empty. Please upload one or more "
                    "**PDF, DOCX, TXT, PNG, or JPG** files (or import the sample documents) so I can answer with citations."
                )
            elif any(d.get("status") in {"queued", "processing"} for d in active_docs):
                msg = "Your documents are still being indexed. Please wait a moment and try asking again."
            else:
                msg = (
                    "None of the selected documents are ready for search. "
                    "Please check your document selection or retry any failed uploads."
                )
            return {
                "direct_reply": msg,
                "confidence": "Low",
                "grounded": False,
                "sources": [],
                "follow_ups": [],
                "rewritten_query": query,
            }

        # 1) Overview / summary / direct file-or-image questions ("what info is in the image", "summarize this")
        if is_overview_or_meta_query(query):
            search_query = query
            chunks = rt.vector_store.get_chunks_for_docs(
                allowed_ids,
                max_chunks=max(rt.settings.retrieval_top_k, 8),
            )
        else:
            rewritten = rt.llm.rewrite_followup_query(query, history)
            search_query = expand_query_abbreviations(rewritten)
            chunks = rt.vector_store.search(
                search_query,
                top_k=rt.settings.retrieval_top_k,
                allowed_doc_ids=allowed_ids,
                min_similarity=rt.settings.min_similarity_threshold,
            )

            # Retry with the raw (abbreviation-expanded) query if rewrite returned no hits
            if not chunks and rewritten != query:
                expanded_raw = expand_query_abbreviations(query)
                chunks = rt.vector_store.search(
                    expanded_raw,
                    top_k=rt.settings.retrieval_top_k,
                    allowed_doc_ids=allowed_ids,
                    min_similarity=rt.settings.min_similarity_threshold,
                )

            # 2) If the user explicitly scoped 1 small document (e.g., an image or single-page resume),
            # pass all its chunks so differently phrased/typo questions still work cleanly;
            # the LLM strictly refuses if the answer genuinely is not in the document.
            if not chunks and req.docs and len(allowed_ids) == 1:
                only_doc_id = next(iter(allowed_ids))
                all_doc_chunks = rt.vector_store.get_document_chunks(only_doc_id)
                if 0 < len(all_doc_chunks) <= max(rt.settings.retrieval_top_k, 8):
                    chunks = rt.vector_store.get_chunks_for_docs(
                        allowed_ids,
                        max_chunks=max(rt.settings.retrieval_top_k, 8),
                    )

        session["last_query"] = query
        session["turn_count"] = session.get("turn_count", 0) + 1

        if not chunks:
            return {
                "direct_reply": (
                    "The selected documents do not contain sufficient information to answer this question.\n\n"
                    "Try rephrasing with more specific keywords from your files, or expand your document selection."
                ),
                "confidence": "Low",
                "grounded": False,
                "sources": [],
                "follow_ups": generate_starter_questions(
                    [d for d in rt.doc_store.list_active() if d["id"] in allowed_ids]
                )[:3],
                "rewritten_query": search_query,
            }

        return {
            "direct_reply": None,
            "query": query,
            "rewritten_query": search_query,
            "chunks": chunks,
            "history": history,
            "citations": format_citations(chunks, query=search_query),
            "confidence": compute_confidence(chunks),
            "follow_ups": rt.llm.suggest_followups(query, chunks),
        }

    # ── Chat (JSON) ───────────────────────────────────────────────────────
    @application.post("/chat")
    def chat(req: ChatRequest):
        rt = get_runtime()
        prep = _prepare_rag(req)
        if prep["direct_reply"] is not None:
            return {
                "reply": prep["direct_reply"],
                "confidence": prep["confidence"],
                "grounded": prep["grounded"],
                "sources": prep["sources"],
                "follow_ups": prep["follow_ups"],
                "rewritten_query": prep["rewritten_query"],
                "mode": "direct",
            }

        chunks = prep["chunks"]
        mode = "llm"
        if rt.llm.is_configured:
            messages = rt.llm.build_messages(prep["query"], chunks, prep["history"], req.config)
            try:
                answer = rt.llm.complete(messages)
                if not answer:
                    answer = rt.llm.build_extractive_fallback(prep["query"], chunks, reason="empty model response")
                    mode = "extractive"
            except Exception as exc:
                logger.warning("LLM generation failed (%s); falling back to extractive passages.", exc)
                answer = rt.llm.build_extractive_fallback(prep["query"], chunks, reason="LLM service unavailable")
                mode = "extractive"
        else:
            answer = rt.llm.build_extractive_fallback(prep["query"], chunks)
            mode = "extractive"

        return {
            "reply": answer,
            "confidence": prep["confidence"],
            "grounded": True,
            "sources": prep["citations"],
            "follow_ups": prep["follow_ups"],
            "rewritten_query": prep["rewritten_query"],
            "mode": mode,
        }

    # ── Chat (Real SSE Streaming) ─────────────────────────────────────────
    @application.post("/chat/stream")
    def chat_stream(req: ChatRequest):
        rt = get_runtime()
        prep = _prepare_rag(req)

        def event_stream() -> Iterator[str]:
            def emit(event_name: str, payload: dict[str, Any]) -> str:
                return f"event: {event_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"

            if prep["direct_reply"] is not None:
                yield emit(
                    "meta",
                    {
                        "confidence": prep["confidence"],
                        "grounded": prep["grounded"],
                        "sources": prep["sources"],
                        "follow_ups": prep["follow_ups"],
                        "rewritten_query": prep["rewritten_query"],
                        "mode": "direct",
                    },
                )
                yield emit("delta", {"text": prep["direct_reply"]})
                yield emit("done", {"status": "complete"})
                return

            chunks = prep["chunks"]
            mode = "llm" if rt.llm.is_configured else "extractive"
            yield emit(
                "meta",
                {
                    "confidence": prep["confidence"],
                    "grounded": True,
                    "sources": prep["citations"],
                    "follow_ups": prep["follow_ups"],
                    "rewritten_query": prep["rewritten_query"],
                    "mode": mode,
                },
            )

            emitted_any = False
            if rt.llm.is_configured:
                messages = rt.llm.build_messages(prep["query"], chunks, prep["history"], req.config)
                try:
                    for delta in rt.llm.stream(messages):
                        emitted_any = True
                        yield emit("delta", {"text": delta})
                except Exception as exc:
                    logger.warning("LLM stream interrupted (%s); sending extractive fallback.", exc)
                    if not emitted_any:
                        fallback = rt.llm.build_extractive_fallback(
                            prep["query"], chunks, reason="LLM service unavailable"
                        )
                        yield emit("delta", {"text": fallback})
                        emitted_any = True

            if not emitted_any:
                fallback = rt.llm.build_extractive_fallback(prep["query"], chunks)
                yield emit("delta", {"text": fallback})

            yield emit("done", {"status": "complete"})

        return StreamingResponse(
            event_stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    # ── Conversation Exports ──────────────────────────────────────────────
    @application.post("/export/txt")
    def export_txt(req: ExportRequest):
        content = export_conversation_txt(req.title, req.messages)
        safe_title = "".join(c if c.isalnum() or c in "-_ " else "_" for c in (req.title or "chat")).strip() or "chat"
        return Response(
            content=content,
            media_type="text/plain; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{safe_title}.txt"'},
        )

    @application.post("/export/pdf")
    def export_pdf(req: ExportRequest):
        pdf_bytes = export_conversation_pdf(req.title, req.messages)
        safe_title = "".join(c if c.isalnum() or c in "-_ " else "_" for c in (req.title or "chat")).strip() or "chat"
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{safe_title}.pdf"'},
        )

    return application


app = create_app()
