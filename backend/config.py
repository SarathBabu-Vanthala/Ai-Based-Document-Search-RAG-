"""Centralized environment-driven configuration and logging setup."""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def _parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _parse_int(value: str | None, default: int, minimum: int = 1) -> int:
    try:
        parsed = int(value) if value is not None else default
        return max(minimum, parsed)
    except (TypeError, ValueError):
        return default


def _parse_float(value: str | None, default: float) -> float:
    try:
        return float(value) if value is not None else default
    except (TypeError, ValueError):
        return default


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    upload_dir: Path
    trash_dir: Path
    index_dir: Path
    sample_docs_dir: Path
    index_path: Path
    chunks_path: Path
    vectorizer_path: Path
    index_meta_path: Path
    catalog_path: Path

    gemini_api_key: str
    gemini_model: str
    groq_api_key: str
    groq_model: str
    llm_provider: str
    ollama_url: str
    ollama_model: str

    embedding_provider: str
    embedding_model: str

    chunk_size: int
    chunk_overlap: int
    retrieval_top_k: int
    min_similarity_threshold: float

    cors_origins: tuple[str, ...]
    max_upload_bytes: int
    log_level: str
    max_sessions: int

    def ensure_dirs(self) -> None:
        for directory in (self.upload_dir, self.trash_dir, self.index_dir):
            directory.mkdir(parents=True, exist_ok=True)


def load_settings(base_dir: Path | str | None = None) -> Settings:
    root = Path(base_dir or os.getenv("DATA_DIR") or PROJECT_ROOT).resolve()
    upload_dir = root / "uploaded_docs"
    trash_dir = root / "uploaded_docs_trash"
    index_dir = root / "rag_index"

    raw_origins = os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173,https://ai-based-document-search-rag.vercel.app",
    )
    origins = tuple(o.strip() for o in raw_origins.split(",") if o.strip())

    max_upload_mb = _parse_int(os.getenv("MAX_UPLOAD_MB"), 25, minimum=1)
    chunk_size = _parse_int(os.getenv("CHUNK_SIZE"), 750, minimum=200)
    raw_overlap = _parse_int(os.getenv("CHUNK_OVERLAP"), 120, minimum=0)
    chunk_overlap = min(raw_overlap, chunk_size // 2)

    settings = Settings(
        data_dir=root,
        upload_dir=upload_dir,
        trash_dir=trash_dir,
        index_dir=index_dir,
        sample_docs_dir=PROJECT_ROOT / "data" / "docs",
        index_path=index_dir / "vector.index",
        chunks_path=index_dir / "chunks.pkl",
        vectorizer_path=index_dir / "tfidf_vectorizer.pkl",
        index_meta_path=index_dir / "index_meta.json",
        catalog_path=index_dir / "documents.json",
        gemini_api_key=(os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip(),
        gemini_model=(os.getenv("GEMINI_MODEL") or "gemini-2.5-flash").strip(),
        groq_api_key=(os.getenv("GROQ_API_KEY") or "").strip(),
        groq_model=(os.getenv("GROQ_MODEL") or "llama-3.1-8b-instant").strip(),
        llm_provider=(os.getenv("LLM_PROVIDER") or "gemini").strip().lower(),
        ollama_url=(os.getenv("OLLAMA_URL") or "http://localhost:11434").strip().rstrip("/"),
        ollama_model=(os.getenv("OLLAMA_MODEL") or "mistral").strip(),
        embedding_provider=(os.getenv("EMBEDDING_PROVIDER") or "auto").strip().lower(),
        embedding_model=(os.getenv("EMBEDDING_MODEL") or "BAAI/bge-small-en-v1.5").strip(),
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        retrieval_top_k=_parse_int(os.getenv("RETRIEVAL_TOP_K"), 8, minimum=1),
        min_similarity_threshold=_parse_float(os.getenv("MIN_SIMILARITY_THRESHOLD"), 0.14),
        cors_origins=origins or ("http://localhost:5173",),
        max_upload_bytes=max_upload_mb * 1024 * 1024,
        log_level=(os.getenv("LOG_LEVEL") or "INFO").strip().upper(),
        max_sessions=_parse_int(os.getenv("MAX_SESSIONS"), 200, minimum=10),
    )
    settings.ensure_dirs()
    return settings


def configure_logging(level: str = "INFO") -> logging.Logger:
    numeric_level = getattr(logging, level.upper(), logging.INFO)
    logging.basicConfig(
        level=numeric_level,
        format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
    return logging.getLogger("knowledgeai")


def safe_resolve_within(directory: Path, filename: str) -> Path:
    """Prevent path traversal by ensuring the resolved path stays inside directory."""
    clean_name = Path(filename).name
    if not clean_name or clean_name in {".", ".."}:
        raise ValueError("Invalid filename.")
    base = directory.resolve()
    candidate = (base / clean_name).resolve()
    if candidate.parent != base:
        raise ValueError("Invalid file path.")
    return candidate


def parse_bool_env(name: str, default: bool = False) -> bool:
    return _parse_bool(os.getenv(name), default=default)
