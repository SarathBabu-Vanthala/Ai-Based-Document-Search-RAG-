# KnowledgeAI — Document Search & Conversational RAG

KnowledgeAI is a full-stack Retrieval-Augmented Generation (RAG) workspace that lets you upload **PDF, DOCX, and TXT** documents and ask natural-language questions with **grounded, cited answers** across multi-turn conversations.

## Key Capabilities

- **Hybrid RAG Retrieval** — Combines **FAISS cosine similarity** (real neural embeddings via `fastembed` / `BAAI/bge-small-en-v1.5` ONNX, with automatic `sentence-transformers` or corpus-fitted `TF-IDF` fallback) and **BM25Okapi** lexical ranking using **Reciprocal Rank Fusion (RRF)** and diversity deduplication.
- **Structure-Preserving Ingestion** — Extracts PDFs via `pdfplumber` (with `pypdf` fallback and table extraction), DOCX files in reading order (headings, paragraphs, tables), and TXT files (multi-encoding fallback). Handles empty, corrupted, password-protected, and duplicate files cleanly via SHA-256 hashing.
- **Exact Document Scoping** — Filter searches to one or multiple selected documents using exact `doc_id` matching (no substring collisions).
- **Multi-Turn Conversational Intelligence** — Resolves follow-up references (e.g., *"it"*, *"explain more"*) via query rewriting and executes fresh retrieval on every turn so stale context never overrides evidence.
- **Real SSE Streaming & Citations** — Streams responses over Server-Sent Events (`/chat/stream`) with clickable inline citation chips, expandable source passages, page numbers, confidence badges, and follow-up question suggestions.
- **Honest Retrieval Mode** — When no LLM API key is configured (or if the LLM endpoint fails), KnowledgeAI falls back to clearly labeled extractive passages with citations instead of inventing prose.
- **Document & Conversation Management** — Drag-and-drop batch uploads, real indexing progress polling, extracted-text + PDF preview modal, backend-synced soft-delete Trash with restore/re-indexing and permanent deletion, conversation search, rename, star/favourites, regenerate, copy, text-to-speech, and **real PDF & TXT exports** (`fpdf2`).
- **Modern Accessible UI** — React 19 + Vite + Tailwind CSS workspace with dark & light modes, full Markdown/table/code rendering (`react-markdown` + `remark-gfm`), responsive desktop/tablet/mobile layout, and live backend diagnostics inside Settings.

## Architecture

```text
Ai-Based-Document-Search-RAG-/
├── app.py                     # FastAPI entry point & REST/SSE endpoints
├── backend/
│   ├── config.py              # Environment config, safe path resolution, logging
│   ├── ingestion.py           # PDF, DOCX, TXT extraction + validation + hashing
│   ├── chunking.py            # Structure-preserving cleaning & recursive chunking
│   ├── embeddings.py          # fastembed (ONNX) / sentence-transformers / TF-IDF
│   ├── retrieval.py           # Atomic FAISS IndexFlatIP + BM25 + RRF hybrid store
│   ├── store.py               # Thread-safe persistent document & trash catalog
│   ├── llm.py                 # Groq/Ollama prompting, query rewrite, SSE & fallback
│   └── export.py              # Real binary PDF (fpdf2) and TXT conversation exports
├── ai-chat-ui/                # React 19 + Vite + Tailwind frontend
│   └── src/
│       ├── api/client.js      # Centralized API client (VITE_API_URL + Vite proxy)
│       ├── Root.jsx           # Onboarding gate & theme state
│       ├── App.jsx            # Workspace orchestrator & SSE streaming handler
│       └── components/        # Modular UI (Sidebar, ChatHeader, MessageBubble, etc.)
├── data/docs/                 # Optional sample docs (AI TXT, DL DOCX, ML PDF)
├── tests/
│   └── test_rag_backend.py    # Automated pytest suite for backend & RAG pipeline
├── .env.example               # Environment configuration template
└── requirements.txt           # Python 3.13 compatible dependencies
```

## Quick Start

### 1. Backend Setup

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Edit `.env` to enable synthesized LLM answers (optional — retrieval mode works out of the box):

```env
# Option A: Google Gemini API (recommended)
LLM_PROVIDER=gemini
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-2.5-flash

# Option B: Groq API
# LLM_PROVIDER=groq
# GROQ_API_KEY=your_groq_api_key_here
# GROQ_MODEL=llama-3.1-8b-instant

# Option C: Local Ollama
# LLM_PROVIDER=ollama
# OLLAMA_URL=http://localhost:11434
# OLLAMA_MODEL=mistral
```

Start the FastAPI backend:

```bash
uvicorn app:app --reload --port 8000
```

On first run with internet access, `fastembed` downloads the compact `BAAI/bge-small-en-v1.5` ONNX model (~67 MB) automatically.

### 2. Frontend Setup

```bash
cd ai-chat-ui
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. In development, Vite proxies `/api/*` requests directly to `http://127.0.0.1:8000`. For production builds pointing at a hosted backend, set `VITE_API_URL` before running `npm run build`.

### 3. Run Automated Tests

```bash
# Backend RAG & API tests (uses deterministic TF-IDF mode for fast offline execution)
EMBEDDING_PROVIDER=tfidf venv/bin/python -m pytest -v tests/test_rag_backend.py

# Frontend lint & production build
npm --prefix ai-chat-ui run lint
npm --prefix ai-chat-ui run build
```

## Key API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Engine status, embedding provider/model, LLM config, index stats |
| `GET` | `/documents` | List active documents with indexing status and metadata |
| `POST` | `/upload` / `/upload/batch` | Upload one or multiple PDF, DOCX, or TXT files |
| `POST` | `/documents/import-samples` | Import the 3 sample documents from `data/docs/` |
| `GET` | `/documents/{id}/status` | Check real indexing progress |
| `GET` | `/documents/{id}/preview` | Extracted text grouped by page + file URL |
| `POST` | `/documents/{id}/retry` | Retry indexing a failed upload |
| `DELETE` | `/documents/{id}` | Soft-delete to Trash & atomically update search index |
| `GET` | `/trash` | List trashed documents |
| `POST` | `/documents/undo/{id}` | Restore from Trash & re-index immediately |
| `DELETE` | `/trash/{id}` | Permanently delete file and catalog entry |
| `POST` | `/chat` / `/chat/stream` | Grounded RAG answer (JSON or real SSE stream) |
| `GET` | `/suggestions` | Starter questions generated from indexed documents |
| `POST` | `/export/pdf` / `/export/txt` | Export conversation as real PDF or plain text |

## Limitations

- **Scanned / image-only PDFs**: OCR is not built in yet; image-only PDFs will report an `empty_document` error instead of indexing garbage.
- **No user authentication**: Designed as a single-workspace app (conversations live in browser `localStorage`; uploaded files and index persist on the server filesystem).
- **LLM API key required for prose synthesis**: Without `GROQ_API_KEY` or a running Ollama instance, KnowledgeAI operates transparently in extractive **Retrieval Mode** showing cited matching passages.
- **PDF export font range**: The built-in `fpdf2` Helvetica core font sanitizes unsupported Unicode glyphs (e.g., emojis or non-Latin scripts) to ASCII/Latin-1 equivalents.
- **Accuracy depends on source quality**: Hybrid retrieval and strict grounding reduce hallucinations, but complex multi-table PDFs or poorly formatted documents can still yield partial excerpts.
