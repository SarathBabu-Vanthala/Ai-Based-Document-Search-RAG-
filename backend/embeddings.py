"""Unified embedding provider supporting fastembed, sentence-transformers, and TF-IDF fallback."""

from __future__ import annotations

import logging
import pickle
from pathlib import Path
from typing import Protocol

import numpy as np

logger = logging.getLogger("knowledgeai.embeddings")


class EmbeddingBackend(Protocol):
    provider: str
    model_name: str
    is_semantic_neural: bool
    requires_corpus_fit: bool

    @property
    def fingerprint(self) -> str: ...

    def encode_documents(self, texts: list[str]) -> np.ndarray: ...

    def encode_query(self, query: str) -> np.ndarray: ...

    def save_state(self, path: Path) -> None: ...

    def load_state(self, path: Path) -> bool: ...


def _l2_normalize(mat: np.ndarray) -> np.ndarray:
    arr = np.asarray(mat, dtype="float32")
    if arr.ndim == 1:
        arr = arr.reshape(1, -1)
    norms = np.linalg.norm(arr, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return arr / norms


class FastEmbedBackend:
    """Lightweight ONNX semantic embedding backend (BAAI/bge-small-en-v1.5)."""

    provider = "fastembed"
    is_semantic_neural = True
    requires_corpus_fit = False

    def __init__(self, model_name: str) -> None:
        from fastembed import TextEmbedding

        self.model_name = model_name
        self._model = TextEmbedding(model_name=model_name)
        logger.info("Loaded fastembed model: %s", model_name)

    @property
    def fingerprint(self) -> str:
        return f"fastembed:{self.model_name}"

    def encode_documents(self, texts: list[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, 384), dtype="float32")
        vecs = list(self._model.embed(texts))
        return _l2_normalize(np.vstack(vecs))

    def encode_query(self, query: str) -> np.ndarray:
        if hasattr(self._model, "query_embed"):
            vecs = list(self._model.query_embed(query))
        else:
            vecs = list(self._model.embed([query]))
        return _l2_normalize(np.vstack(vecs))[0]

    def save_state(self, path: Path) -> None:
        return None

    def load_state(self, path: Path) -> bool:
        return True


class SentenceTransformerBackend:
    """PyTorch sentence-transformers semantic embedding backend."""

    provider = "sentence-transformers"
    is_semantic_neural = True
    requires_corpus_fit = False

    def __init__(self, model_name: str) -> None:
        from sentence_transformers import SentenceTransformer

        self.model_name = model_name
        self._model = SentenceTransformer(model_name)
        logger.info("Loaded sentence-transformers model: %s", model_name)

    @property
    def fingerprint(self) -> str:
        return f"sentence-transformers:{self.model_name}"

    def encode_documents(self, texts: list[str]) -> np.ndarray:
        if not texts:
            dim = self._model.get_sentence_embedding_dimension() or 384
            return np.zeros((0, dim), dtype="float32")
        vecs = self._model.encode(texts, normalize_embeddings=True, show_progress_bar=False)
        return _l2_normalize(np.asarray(vecs, dtype="float32"))

    def encode_query(self, query: str) -> np.ndarray:
        if "bge" in self.model_name.lower():
            query = f"Represent this sentence for searching relevant passages: {query}"
        vec = self._model.encode([query], normalize_embeddings=True, show_progress_bar=False)
        return _l2_normalize(np.asarray(vec, dtype="float32"))[0]

    def save_state(self, path: Path) -> None:
        return None

    def load_state(self, path: Path) -> bool:
        return True


class TfidfEmbeddingBackend:
    """
    Corpus-fitted TF-IDF dense vector backend (real lexical-vector similarity).
    Used when no neural embedding package/model is installed or when explicitly configured.
    Always fitted across the active corpus so queries and documents share the exact same space.
    """

    provider = "tfidf"
    model_name = "tfidf-word-ngram-v1"
    is_semantic_neural = False
    requires_corpus_fit = True

    def __init__(self, max_features: int = 4096) -> None:
        self.max_features = max_features
        self._vectorizer = None
        self.dim = 0

    @property
    def fingerprint(self) -> str:
        return f"tfidf:{self.model_name}:{self.max_features}"

    def fit_transform(self, texts: list[str]) -> np.ndarray:
        from sklearn.feature_extraction.text import TfidfVectorizer

        if not texts:
            self._vectorizer = None
            self.dim = 0
            return np.zeros((0, 0), dtype="float32")

        self._vectorizer = TfidfVectorizer(
            lowercase=True,
            strip_accents="unicode",
            ngram_range=(1, 2),
            sublinear_tf=True,
            max_features=self.max_features,
            token_pattern=r"(?u)\b[a-zA-Z0-9][a-zA-Z0-9+\-]*\b",
        )
        matrix = self._vectorizer.fit_transform(texts)
        dense = matrix.toarray().astype("float32")
        self.dim = dense.shape[1]
        return _l2_normalize(dense)

    def encode_documents(self, texts: list[str]) -> np.ndarray:
        return self.fit_transform(texts)

    def encode_query(self, query: str) -> np.ndarray:
        if self._vectorizer is None or self.dim == 0:
            return np.zeros((0,), dtype="float32")
        vec = self._vectorizer.transform([query]).toarray().astype("float32")
        return _l2_normalize(vec)[0]

    def save_state(self, path: Path) -> None:
        if self._vectorizer is None:
            if path.exists():
                path.unlink()
            return
        tmp = path.with_suffix(".tmp")
        with open(tmp, "wb") as f:
            pickle.dump({"vectorizer": self._vectorizer, "dim": self.dim}, f)
        tmp.replace(path)

    def load_state(self, path: Path) -> bool:
        if not path.exists():
            return False
        try:
            with open(path, "rb") as f:
                data = pickle.load(f)
            self._vectorizer = data["vectorizer"]
            self.dim = int(data["dim"])
            return True
        except Exception as exc:
            logger.warning("Failed to load TF-IDF vectorizer state: %s", exc)
            return False


def create_embedding_backend(provider: str = "auto", model_name: str = "BAAI/bge-small-en-v1.5") -> EmbeddingBackend:
    """Create the best available embedding backend according to configuration."""
    normalized = (provider or "auto").strip().lower()

    if normalized == "fastembed":
        return FastEmbedBackend(model_name)

    if normalized == "sentence-transformers":
        return SentenceTransformerBackend(model_name)

    if normalized == "tfidf":
        logger.info("Using TF-IDF vector backend (configured explicitly).")
        return TfidfEmbeddingBackend()

    # Auto mode: prefer lightweight ONNX fastembed, then sentence-transformers, then TF-IDF
    try:
        return FastEmbedBackend(model_name)
    except Exception as exc:
        logger.info("fastembed unavailable (%s); checking sentence-transformers.", type(exc).__name__)

    try:
        return SentenceTransformerBackend(model_name)
    except Exception as exc:
        logger.info("sentence-transformers unavailable (%s); using TF-IDF + BM25 hybrid backend.", type(exc).__name__)

    return TfidfEmbeddingBackend()
