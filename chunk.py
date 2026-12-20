"""Backward-compatible wrapper delegating to backend.chunking.chunk_text."""

from backend.chunking import chunk_pages, chunk_text

__all__ = ["chunk_text", "chunk_pages"]
