"""Thread-safe hybrid retrieval engine: FAISS cosine index + BM25 + RRF + MMR diversity."""

from __future__ import annotations

import json
import logging
import os
import pickle
import re
from pathlib import Path
from threading import RLock
from typing import Any

import faiss
import numpy as np
from rank_bm25 import BM25Okapi

from backend.embeddings import EmbeddingBackend

logger = logging.getLogger("knowledgeai.retrieval")

_TOKEN_RE = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9+\-]*")
_STOPWORDS = {
    "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for", "of",
    "with", "by", "from", "as", "is", "are", "was", "were", "be", "been", "being",
    "this", "that", "these", "those", "it", "its", "about", "what", "which", "who",
    "when", "where", "why", "how", "can", "could", "would", "should", "do", "does",
    "did", "have", "has", "had", "into", "over", "after", "before", "between",
}


def tokenize_for_bm25(text: str) -> list[str]:
    return [t for t in _TOKEN_RE.findall(text.lower()) if t not in _STOPWORDS and len(t) > 1]


def _jaccard_similarity(a: str, b: str) -> float:
    ta = set(tokenize_for_bm25(a))
    tb = set(tokenize_for_bm25(b))
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)


class HybridVectorStore:
    """
    Maintains a strictly aligned FAISS IndexFlatIP + BM25Okapi index over document chunks.
    Supports exact document filtering, atomic persistence, soft-delete exclusion, and clean rebuilds.
    """

    def __init__(
        self,
        embedding_backend: EmbeddingBackend,
        index_path: Path,
        chunks_path: Path,
        vectorizer_path: Path,
        meta_path: Path,
    ) -> None:
        self.embedder = embedding_backend
        self._index_path = index_path
        self._chunks_path = chunks_path
        self._vectorizer_path = vectorizer_path
        self._meta_path = meta_path

        self._lock = RLock()
        self._chunks: list[dict[str, Any]] = []
        self._vectors: list[np.ndarray] | None = None  # used when neural embeddings are cached
        self._index: faiss.IndexFlatIP | None = None
        self._bm25: BM25Okapi | None = None
        self._tokenized_corpus: list[list[str]] = []
        self.needs_reindex = False

        self._load()

    def _load(self) -> None:
        with self._lock:
            if not (self._chunks_path.exists() and self._meta_path.exists()):
                return
            try:
                meta = json.loads(self._meta_path.read_text(encoding="utf-8"))
                stored_fp = meta.get("embedding_fingerprint", "")
                if stored_fp != self.embedder.fingerprint:
                    logger.warning(
                        "Embedding fingerprint changed (%s -> %s); flagging index for rebuild.",
                        stored_fp,
                        self.embedder.fingerprint,
                    )
                    self.needs_reindex = True
                    return

                with open(self._chunks_path, "rb") as f:
                    payload = pickle.load(f)
                self._chunks = payload.get("chunks", [])
                self._vectors = payload.get("vectors")

                if self.embedder.requires_corpus_fit:
                    if not self.embedder.load_state(self._vectorizer_path):
                        self.needs_reindex = True
                        self._chunks = []
                        return

                if self._index_path.exists() and self._chunks:
                    loaded_index = faiss.read_index(str(self._index_path))
                    if loaded_index.ntotal == len(self._chunks):
                        self._index = loaded_index
                    else:
                        logger.warning(
                            "FAISS/metadata count mismatch (%d vs %d); flagging rebuild.",
                            loaded_index.ntotal,
                            len(self._chunks),
                        )
                        self.needs_reindex = True
                        return

                self._rebuild_bm25_locked()
                logger.info(
                    "Loaded hybrid index: %d chunks, provider=%s",
                    len(self._chunks),
                    self.embedder.provider,
                )
            except Exception as exc:
                logger.warning("Failed to load persisted index (%s); starting clean.", exc)
                self._chunks = []
                self._vectors = None
                self._index = None
                self._bm25 = None
                self.needs_reindex = True

    def _rebuild_bm25_locked(self) -> None:
        if not self._chunks:
            self._tokenized_corpus = []
            self._bm25 = None
            return
        self._tokenized_corpus = [tokenize_for_bm25(f"{c.get('heading', '')} {c['text']}") for c in self._chunks]
        if any(self._tokenized_corpus):
            self._bm25 = BM25Okapi(self._tokenized_corpus)
        else:
            self._bm25 = None

    def _rebuild_index_locked(self) -> None:
        """Rebuild FAISS + BM25 from self._chunks atomically in memory, then persist."""
        if not self._chunks:
            self._index = None
            self._vectors = [] if not self.embedder.requires_corpus_fit else None
            self._bm25 = None
            self._tokenized_corpus = []
            self._persist_locked()
            return

        if self.embedder.requires_corpus_fit:
            texts = [f"{c.get('heading', '')}\n{c['text']}".strip() for c in self._chunks]
            mat = self.embedder.encode_documents(texts)
            if mat.size == 0 or mat.shape[1] == 0:
                self._index = None
            else:
                idx = faiss.IndexFlatIP(mat.shape[1])
                idx.add(np.ascontiguousarray(mat, dtype="float32"))
                self._index = idx
            self._vectors = None
        else:
            # Ensure every chunk has a cached embedding vector
            if self._vectors is None or len(self._vectors) != len(self._chunks):
                texts = [f"{c.get('heading', '')}\n{c['text']}".strip() for c in self._chunks]
                mat = self.embedder.encode_documents(texts)
                self._vectors = [mat[i] for i in range(mat.shape[0])]
            else:
                mat = np.vstack(self._vectors).astype("float32")
            idx = faiss.IndexFlatIP(mat.shape[1])
            idx.add(np.ascontiguousarray(mat, dtype="float32"))
            self._index = idx

        self._rebuild_bm25_locked()
        self._persist_locked()

    def _persist_locked(self) -> None:
        self._index_path.parent.mkdir(parents=True, exist_ok=True)

        if self._index is not None and self._chunks:
            tmp_idx = self._index_path.with_suffix(".index.tmp")
            faiss.write_index(self._index, str(tmp_idx))
            os.replace(tmp_idx, self._index_path)
        elif self._index_path.exists():
            self._index_path.unlink()

        tmp_chunks = self._chunks_path.with_suffix(".pkl.tmp")
        with open(tmp_chunks, "wb") as f:
            pickle.dump({"chunks": self._chunks, "vectors": self._vectors}, f)
        os.replace(tmp_chunks, self._chunks_path)

        self.embedder.save_state(self._vectorizer_path)

        meta = {
            "version": 2,
            "embedding_fingerprint": self.embedder.fingerprint,
            "provider": self.embedder.provider,
            "model_name": self.embedder.model_name,
            "is_semantic_neural": self.embedder.is_semantic_neural,
            "chunk_count": len(self._chunks),
            "vector_dim": int(self._index.d) if self._index is not None else 0,
        }
        tmp_meta = self._meta_path.with_suffix(".json.tmp")
        tmp_meta.write_text(json.dumps(meta, indent=2), encoding="utf-8")
        os.replace(tmp_meta, self._meta_path)

    def add_document_chunks(self, doc_id: str, new_chunks: list[dict[str, Any]]) -> None:
        """Replace any existing chunks for doc_id and atomically rebuild search indexes."""
        with self._lock:
            kept_chunks: list[dict[str, Any]] = []
            kept_vectors: list[np.ndarray] | None = [] if not self.embedder.requires_corpus_fit else None

            for i, ch in enumerate(self._chunks):
                if ch.get("doc_id") == doc_id:
                    continue
                kept_chunks.append(ch)
                if kept_vectors is not None and self._vectors and i < len(self._vectors):
                    kept_vectors.append(self._vectors[i])

            if new_chunks:
                if kept_vectors is not None:
                    texts = [f"{c.get('heading', '')}\n{c['text']}".strip() for c in new_chunks]
                    mat = self.embedder.encode_documents(texts)
                    for i, ch in enumerate(new_chunks):
                        kept_chunks.append(ch)
                        kept_vectors.append(mat[i])
                else:
                    kept_chunks.extend(new_chunks)

            self._chunks = kept_chunks
            self._vectors = kept_vectors
            self._rebuild_index_locked()
            self.needs_reindex = False
            logger.info("Indexed doc_id=%s (%d chunks; total=%d)", doc_id, len(new_chunks), len(self._chunks))

    def remove_document(self, doc_id: str) -> int:
        """Remove all chunks belonging to doc_id and rebuild aligned indexes."""
        with self._lock:
            kept_chunks: list[dict[str, Any]] = []
            kept_vectors: list[np.ndarray] | None = [] if not self.embedder.requires_corpus_fit else None
            removed = 0

            for i, ch in enumerate(self._chunks):
                if ch.get("doc_id") == doc_id:
                    removed += 1
                    continue
                kept_chunks.append(ch)
                if kept_vectors is not None and self._vectors and i < len(self._vectors):
                    kept_vectors.append(self._vectors[i])

            if removed:
                self._chunks = kept_chunks
                self._vectors = kept_vectors
                self._rebuild_index_locked()
                logger.info("Removed %d chunks for doc_id=%s (total=%d)", removed, doc_id, len(self._chunks))
            return removed

    def search(
        self,
        query: str,
        top_k: int = 8,
        allowed_doc_ids: set[str] | None = None,
        min_similarity: float = 0.14,
    ) -> list[dict[str, Any]]:
        """
        Hybrid retrieval combining FAISS dense cosine similarity + BM25 lexical ranking
        via Reciprocal Rank Fusion (RRF), exact doc filtering, and diversity deduplication.
        """
        query = (query or "").strip()
        if not query:
            return []

        with self._lock:
            if not self._chunks:
                return []

            # Filter eligible chunk indices by exact doc_id
            if allowed_doc_ids is not None:
                if not allowed_doc_ids:
                    return []
                eligible = {i for i, c in enumerate(self._chunks) if c.get("doc_id") in allowed_doc_ids}
                if not eligible:
                    return []
            else:
                eligible = None

            total = len(self._chunks)
            fetch_k = min(total, max(top_k * 5, 30))

            # 1) Dense vector search via FAISS (cosine similarity on L2-normalized vectors)
            vector_scores: dict[int, float] = {}
            vector_ranks: dict[int, int] = {}
            if self._index is not None and self._index.ntotal == total:
                q_vec = self.embedder.encode_query(query)
                if q_vec.size == self._index.d and np.linalg.norm(q_vec) > 0:
                    sims, ids = self._index.search(q_vec.reshape(1, -1).astype("float32"), fetch_k)
                    rank = 1
                    for sim, idx in zip(sims[0], ids[0]):
                        if idx < 0 or idx >= total:
                            continue
                        if eligible is not None and idx not in eligible:
                            continue
                        score_val = float(sim)
                        if score_val <= 0.0:
                            continue
                        vector_scores[idx] = score_val
                        vector_ranks[idx] = rank
                        rank += 1

            # 2) BM25 sparse lexical search
            bm25_scores: dict[int, float] = {}
            bm25_ranks: dict[int, int] = {}
            q_tokens = tokenize_for_bm25(query)
            if self._bm25 is not None and q_tokens:
                raw_bm25 = self._bm25.get_scores(q_tokens)
                ranked_indices = np.argsort(raw_bm25)[::-1]
                rank = 1
                for idx_np in ranked_indices:
                    idx = int(idx_np)
                    if eligible is not None and idx not in eligible:
                        continue
                    score_val = float(raw_bm25[idx])
                    if score_val <= 0.0:
                        break
                    bm25_scores[idx] = score_val
                    bm25_ranks[idx] = rank
                    rank += 1
                    if rank > fetch_k:
                        break

            # Candidate union
            candidates = set(vector_scores.keys()) | set(bm25_scores.keys())
            if not candidates:
                return []

            # 3) Combine signals: Reciprocal Rank Fusion (RRF) + coverage-aware score
            rrf_k = 60.0
            max_bm25 = max(bm25_scores.values()) if bm25_scores else 1.0
            q_token_set = set(q_tokens)
            scored: list[tuple[float, float, float, float, int]] = []

            for idx in candidates:
                v_sim = vector_scores.get(idx, 0.0)
                b_raw = bm25_scores.get(idx, 0.0)
                b_norm = (b_raw / max_bm25) if max_bm25 > 0 else 0.0

                # Compute exact query-term coverage so 1 matching common word cannot inflate score to 1.0
                doc_token_set = set(self._tokenized_corpus[idx]) if idx < len(self._tokenized_corpus) else set()
                coverage = (len(q_token_set & doc_token_set) / len(q_token_set)) if q_token_set else 0.0
                b_adjusted = b_norm * (0.35 + 0.65 * coverage)

                # Gate out weak noise with model-appropriate thresholds:
                # Neural BGE cosine similarities sit higher (~0.59+ without lexical match, ~0.48+ with lexical match)
                if self.embedder.is_semantic_neural:
                    zero_bm25_floor = max(min_similarity, 0.59)
                    with_bm25_floor = max(min_similarity, 0.48)
                    if b_raw <= 0.0 and v_sim < zero_bm25_floor:
                        continue
                    if b_raw > 0.0 and v_sim < with_bm25_floor:
                        continue
                    # Reject low-coverage single-word accidental overlaps with mediocre semantic similarity
                    if len(q_token_set) >= 5 and coverage <= 0.25 and v_sim < 0.60:
                        continue
                else:
                    tfidf_floor = max(0.08, min_similarity * 0.7)
                    if v_sim < tfidf_floor and b_raw <= 0.0:
                        continue

                rrf = 0.0
                if idx in vector_ranks:
                    rrf += 1.0 / (rrf_k + vector_ranks[idx])
                if idx in bm25_ranks:
                    rrf += 1.0 / (rrf_k + bm25_ranks[idx])

                # Blend dense similarity with coverage-adjusted BM25 strength
                if self.embedder.is_semantic_neural:
                    combined_score = (0.58 * v_sim) + (0.42 * b_adjusted)
                else:
                    combined_score = (0.45 * v_sim) + (0.55 * b_adjusted)
                if idx in vector_ranks and idx in bm25_ranks and coverage >= 0.35:
                    combined_score = min(1.0, combined_score + 0.10)

                scored.append((rrf + 0.015 * combined_score, combined_score, v_sim, coverage, idx))

            scored.sort(key=lambda item: (item[0], item[1]), reverse=True)

            # 4) Lightweight diversity deduplication (avoid near-identical overlapping chunks)
            results: list[dict[str, Any]] = []
            for _, combined_score, v_sim, coverage, idx in scored:
                ch = self._chunks[idx]
                is_redundant = any(
                    r["doc_id"] == ch["doc_id"]
                    and r.get("page") == ch.get("page")
                    and _jaccard_similarity(r["text"], ch["text"]) > 0.72
                    for r in results
                )
                if is_redundant:
                    continue

                results.append(
                    {
                        "doc_id": ch["doc_id"],
                        "filename": ch["filename"],
                        "page": ch.get("page"),
                        "heading": ch.get("heading", ""),
                        "chunk_id": ch.get("chunk_index", idx),
                        "text": ch["text"],
                        "score": round(min(1.0, max(0.0, combined_score)), 4),
                        "vector_score": round(v_sim, 4),
                        "bm25_score": round(bm25_scores.get(idx, 0.0), 4),
                        "query_coverage": round(coverage, 3),
                    }
                )
                if len(results) >= top_k:
                    break

            return results

    def get_document_chunks(self, doc_id: str) -> list[dict[str, Any]]:
        with self._lock:
            items = [dict(c) for c in self._chunks if c.get("doc_id") == doc_id]
        items.sort(key=lambda c: c.get("chunk_index", 0))
        return items

    def get_chunks_for_docs(self, doc_ids: set[str], max_chunks: int = 8) -> list[dict[str, Any]]:
        """Return chunks in natural reading order for overview/summary/meta questions."""
        if not doc_ids:
            return []
        with self._lock:
            matched = [dict(c) for c in self._chunks if c.get("doc_id") in doc_ids]
        matched.sort(key=lambda c: (c.get("filename", ""), c.get("page") or 0, c.get("chunk_index", 0)))
        selected = matched[:max_chunks]
        return [
            {
                "doc_id": c["doc_id"],
                "filename": c["filename"],
                "page": c.get("page"),
                "heading": c.get("heading", ""),
                "chunk_id": c.get("chunk_index", idx),
                "text": c["text"],
                "score": 0.90,
                "vector_score": 0.90,
                "bm25_score": 0.0,
                "query_coverage": 1.0,
            }
            for idx, c in enumerate(selected)
        ]

    def stats(self) -> dict[str, Any]:
        with self._lock:
            return {
                "chunk_count": len(self._chunks),
                "vector_dim": int(self._index.d) if self._index is not None else 0,
                "provider": self.embedder.provider,
                "model_name": self.embedder.model_name,
                "is_semantic_neural": self.embedder.is_semantic_neural,
                "bm25_ready": self._bm25 is not None,
            }
