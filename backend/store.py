"""Thread-safe persistent catalog for uploaded documents and trash."""

from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from threading import RLock
from typing import Any

logger = logging.getLogger("knowledgeai.store")


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
    os.replace(tmp, path)


class DocumentStore:
    """Tracks document lifecycle metadata (queued, processing, ready, error, trashed)."""

    def __init__(self, catalog_path: Path) -> None:
        self._path = catalog_path
        self._lock = RLock()
        self._docs: dict[str, dict[str, Any]] = {}
        self._load()

    def _load(self) -> None:
        with self._lock:
            if not self._path.exists():
                self._docs = {}
                return
            try:
                raw = json.loads(self._path.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    self._docs = raw.get("documents", {}) if "documents" in raw else raw
                else:
                    self._docs = {}
            except Exception as exc:
                logger.warning("Could not load document catalog (%s); starting fresh.", exc)
                self._docs = {}

    def _save(self) -> None:
        _atomic_write_json(self._path, {"version": 2, "documents": self._docs})

    def upsert(self, doc_id: str, record: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            merged = {**self._docs.get(doc_id, {}), **record, "id": doc_id}
            self._docs[doc_id] = merged
            self._save()
            return dict(merged)

    def update(self, doc_id: str, **fields: Any) -> dict[str, Any] | None:
        with self._lock:
            if doc_id not in self._docs:
                return None
            self._docs[doc_id].update(fields)
            self._save()
            return dict(self._docs[doc_id])

    def get(self, doc_id: str) -> dict[str, Any] | None:
        with self._lock:
            doc = self._docs.get(doc_id)
            return dict(doc) if doc else None

    def find_by_hash(self, file_hash: str, include_trashed: bool = False) -> dict[str, Any] | None:
        with self._lock:
            for doc in self._docs.values():
                if doc.get("file_hash") != file_hash:
                    continue
                if not include_trashed and doc.get("status") == "trashed":
                    continue
                return dict(doc)
            return None

    def find_by_filename(self, filename: str, include_trashed: bool = False) -> dict[str, Any] | None:
        target = filename.lower()
        with self._lock:
            for doc in self._docs.values():
                if (doc.get("filename") or "").lower() != target:
                    continue
                if not include_trashed and doc.get("status") == "trashed":
                    continue
                return dict(doc)
            return None

    def resolve(self, identifier: str, include_trashed: bool = False) -> dict[str, Any] | None:
        """Look up a document by doc_id or exact filename."""
        doc = self.get(identifier)
        if doc and (include_trashed or doc.get("status") != "trashed"):
            return doc
        return self.find_by_filename(identifier, include_trashed=include_trashed)

    def list_active(self) -> list[dict[str, Any]]:
        with self._lock:
            docs = [dict(d) for d in self._docs.values() if d.get("status") != "trashed"]
        docs.sort(key=lambda d: d.get("uploaded_at") or "", reverse=True)
        return docs

    def list_trashed(self) -> list[dict[str, Any]]:
        with self._lock:
            docs = [dict(d) for d in self._docs.values() if d.get("status") == "trashed"]
        docs.sort(key=lambda d: d.get("deleted_at") or "", reverse=True)
        return docs

    def list_ready_ids(self) -> set[str]:
        with self._lock:
            return {doc_id for doc_id, d in self._docs.items() if d.get("status") == "ready"}

    def remove(self, doc_id: str) -> dict[str, Any] | None:
        with self._lock:
            doc = self._docs.pop(doc_id, None)
            if doc is not None:
                self._save()
            return dict(doc) if doc else None

    def public_view(self, doc: dict[str, Any]) -> dict[str, Any]:
        """Return safe API representation without bulky internal text dumps."""
        return {
            "id": doc["id"],
            "name": doc.get("filename", doc["id"]),
            "filename": doc.get("filename", doc["id"]),
            "stored_name": doc.get("stored_name", ""),
            "file_type": doc.get("file_type", ""),
            "size_bytes": doc.get("size_bytes", 0),
            "page_count": doc.get("page_count", 0),
            "chunk_count": doc.get("chunk_count", 0),
            "total_chars": doc.get("total_chars", 0),
            "status": doc.get("status", "unknown"),
            "progress": doc.get("progress", 0),
            "error": doc.get("error"),
            "error_code": doc.get("error_code"),
            "uploaded_at": doc.get("uploaded_at"),
            "indexed_at": doc.get("indexed_at"),
            "deleted_at": doc.get("deleted_at"),
            "headings": doc.get("headings", [])[:12],
            "file_hash": doc.get("file_hash", "")[:16],
        }
