"""Conversational RAG generation, follow-up query rewriting, streaming, and extractive fallback."""

from __future__ import annotations

import json
import logging
import re
from collections.abc import Iterator
from typing import Any

import requests

from backend.config import Settings

logger = logging.getLogger("knowledgeai.llm")

_GREETINGS = {"hi", "hello", "hey", "hii", "good morning", "good afternoon", "good evening", "yo"}
_SMALLTALK = {"how are you", "how r u", "how are you doing", "who are you", "what can you do"}

_FOLLOWUP_PRONOUNS = re.compile(
    r"\b(it|its|this|that|these|those|them|they|previous|above|earlier|more|else|again|continue|same)\b",
    re.IGNORECASE,
)


def is_greeting_or_smalltalk(query: str) -> str | None:
    cleaned = re.sub(r"[^a-z\s]", "", (query or "").lower()).strip()
    if cleaned in _GREETINGS:
        return (
            "Hello! I'm **KnowledgeAI**, your document research assistant. "
            "Upload PDF, DOCX, TXT, PNG, or JPG files—or select documents from the sidebar—and ask me anything about them."
        )
    if cleaned in _SMALLTALK:
        return (
            "I'm ready to help you search, compare, and summarize your uploaded documents "
            "with grounded answers and page citations. What would you like to explore?"
        )
    return None


_OVERVIEW_PATTERNS = re.compile(
    r"\b("
    r"summari[sz]e|summary|overview|tldr|tl;dr|brief|gist|highlights?|key\s+points?|main\s+points?|takeaways?"
    r"|describe|transcribe|extract\s+(?:all|every|the)|read\s+(?:this|the|it|everything)"
    r"|what(?:\s+all|\s+kind\s+of|\s+type\s+of)?\s+(?:info|information|details?|content|text|data|stuff|things?)\s+(?:is|are|in|does)"
    r"|what(?:'s|s|\s+is|\s+are)\s+(?:in|inside|on|written|shown|contained|mentioned)\s+(?:this|the|it)"
    r"|what\s+does\s+(?:this|the|it)\s+(?:\w+\s+)?(?:say|contain|show|have|include|cover|list|mean|explain)"
    r"|tell\s+me\s+(?:about|everything|all)|explain\s+(?:this|the|it|everything)"
    r"|everything\s+(?:in|from|about)|all\s+(?:the\s+)?(?:info|information|details?|text|contents?)"
    r"|list\s+(?:all|everything)|show\s+me\s+(?:all|everything|what)"
    r"|what\s+is\s+this\b|who\s+is\s+this\b|what\s+do\s+you\s+see\b|what\s+is\s+here\b"
    r"|about\s+(?:this|the)\s+(?:image|img|pic|picture|photo|screenshot|pdf|doc|docx|document|file|resume|cv|note|page)"
    r"|in\s+(?:this|the)\s+(?:image|img|pic|picture|photo|screenshot|pdf|doc|docx|document|file|resume|cv|note|page)\b"
    r")",
    re.IGNORECASE,
)

_ABBREVIATIONS: dict[str, str] = {
    "ph": "phone",
    "mob": "mobile phone",
    "no": "number",
    "num": "number",
    "addr": "address",
    "dob": "date of birth",
    "edu": "education",
    "qual": "qualification",
    "exp": "experience",
    "cgpa": "cgpa grade score",
    "gpa": "gpa grade score",
    "sal": "salary",
    "org": "organization company",
    "dept": "department",
    "lang": "languages",
    "proj": "projects",
    "cert": "certifications",
    "cv": "resume cv",
    "img": "image",
    "pic": "image picture",
    "info": "information details",
    "desc": "description",
    "qty": "quantity",
    "amt": "amount",
    "tot": "total",
    "ref": "reference",
}


def is_overview_or_meta_query(query: str) -> bool:
    """Detect broad, summary, or direct file/image-reference questions that lack specific keywords."""
    return bool(_OVERVIEW_PATTERNS.search((query or "").strip()))


def expand_query_abbreviations(query: str) -> str:
    """Expand common informal shorthand/abbreviations so hybrid search matches formal document wording."""
    tokens = (query or "").split()
    if not tokens:
        return query
    expanded: list[str] = []
    for tok in tokens:
        key = re.sub(r"[^a-zA-Z]", "", tok).lower()
        if key in _ABBREVIATIONS:
            expanded.append(f"{tok} {_ABBREVIATIONS[key]}")
        else:
            expanded.append(tok)
    return " ".join(expanded)


def _select_relevant_excerpt(text: str, query: str = "", max_excerpt: int = 520) -> str:
    """Select a query-centered verbatim excerpt so citations display the matching sentence(s)."""
    raw = (text or "").strip()
    if len(raw) <= max_excerpt:
        return raw

    q_words = {
        w
        for w in re.findall(r"[a-zA-Z0-9]+", (query or "").lower())
        if len(w) > 2
        and w not in {"the", "and", "for", "are", "what", "how", "why", "from", "with", "that", "this", "its", "does", "can", "tell", "about", "explain"}
    }
    if not q_words:
        return raw[:max_excerpt].rsplit(" ", 1)[0] + "…"

    best_start = 0
    best_hits = -1
    step = 60
    for start in range(0, max(1, len(raw) - max_excerpt + step), step):
        end = min(len(raw), start + max_excerpt)
        window = raw[start:end].lower()
        hits = sum(1 for w in q_words if w in window)
        if hits > best_hits:
            best_hits = hits
            best_start = start

    if best_start > 0:
        space_idx = raw.find(" ", best_start)
        if space_idx != -1 and space_idx - best_start < 40:
            best_start = space_idx + 1

    end = min(len(raw), best_start + max_excerpt)
    if end < len(raw):
        trimmed_end = raw.rfind(" ", best_start, end)
        if trimmed_end > best_start + max_excerpt // 2:
            end = trimmed_end

    excerpt = raw[best_start:end].strip()
    prefix = "…" if best_start > 0 else ""
    suffix = "…" if end < len(raw) else ""
    return f"{prefix}{excerpt}{suffix}"


def compute_confidence(chunks: list[dict[str, Any]]) -> str:
    if not chunks:
        return "Low"
    top_scores = [c.get("score", 0.0) for c in chunks[:3]]
    avg_top = sum(top_scores) / len(top_scores)
    best = top_scores[0]
    best_cov = float(chunks[0].get("query_coverage", 1.0))
    if best >= 0.62 and avg_top >= 0.45 and best_cov >= 0.40:
        return "High"
    if best >= 0.42 or avg_top >= 0.34:
        return "Medium"
    return "Low"


def format_citations(chunks: list[dict[str, Any]], max_excerpt: int = 520, query: str = "") -> list[dict[str, Any]]:
    citations: list[dict[str, Any]] = []
    for i, c in enumerate(chunks, start=1):
        excerpt = _select_relevant_excerpt(c.get("text", ""), query=query, max_excerpt=max_excerpt)
        citations.append(
            {
                "ref": i,
                "doc_id": c.get("doc_id", ""),
                "doc": c.get("filename", "Unknown"),
                "filename": c.get("filename", "Unknown"),
                "page": c.get("page"),
                "heading": c.get("heading", ""),
                "chunk_id": c.get("chunk_id", i - 1),
                "score": round(float(c.get("score", 0.0)), 2),
                "excerpt": excerpt,
            }
        )
    return citations


def normalize_history(history: list[dict[str, Any]] | None, max_turns: int = 8) -> list[dict[str, str]]:
    """Convert incoming client history into clean {role, content} pairs."""
    if not history:
        return []
    normalized: list[dict[str, str]] = []
    for item in history[-max_turns:]:
        if not isinstance(item, dict):
            continue
        role = str(item.get("role") or "user").lower()
        if role not in {"user", "assistant"}:
            role = "user"
        content = str(item.get("content") or item.get("text") or "").strip()
        if content:
            normalized.append({"role": role, "content": content[:1200]})
    return normalized


def _looks_like_followup(query: str, history: list[dict[str, str]]) -> bool:
    if not history:
        return False
    words = query.strip().split()
    if len(words) <= 5:
        return True
    if _FOLLOWUP_PRONOUNS.search(query):
        return True
    return False


class LLMService:
    """Handles Gemini / Groq / Ollama generation, query rewriting, SSE streaming, and safe fallback."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    @property
    def is_configured(self) -> bool:
        provider = self.settings.llm_provider
        if provider == "gemini":
            return bool(self.settings.gemini_api_key)
        if provider == "ollama":
            return True
        if provider == "groq":
            return bool(self.settings.groq_api_key)
        return False

    @property
    def active_model(self) -> str:
        provider = self.settings.llm_provider
        if provider == "gemini":
            return self.settings.gemini_model
        if provider == "ollama":
            return self.settings.ollama_model
        return self.settings.groq_model

    @staticmethod
    def _to_gemini_payload(
        messages: list[dict[str, str]],
        temperature: float,
        max_tokens: int,
    ) -> dict[str, Any]:
        """Convert OpenAI-style messages into Gemini REST API payload safely."""
        system_parts: list[str] = []
        contents: list[dict[str, Any]] = []

        for msg in messages:
            role = (msg.get("role") or "user").lower()
            text = (msg.get("content") or "").strip()
            if not text:
                continue
            if role == "system":
                system_parts.append(text)
            else:
                gemini_role = "model" if role == "assistant" else "user"
                contents.append({"role": gemini_role, "parts": [{"text": text}]})

        if not contents:
            contents.append({"role": "user", "parts": [{"text": ""}]})

        payload: dict[str, Any] = {
            "contents": contents,
            "generationConfig": {
                "temperature": temperature,
                "maxOutputTokens": max_tokens,
            },
        }
        if system_parts:
            payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}
        return payload

    @staticmethod
    def _extract_gemini_text(data: dict[str, Any]) -> str:
        candidates = data.get("candidates") or []
        if not candidates:
            return ""
        parts = candidates[0].get("content", {}).get("parts") or []
        return "".join(str(p.get("text") or "") for p in parts if not p.get("thought"))

    def rewrite_followup_query(self, query: str, history: list[dict[str, str]]) -> str:
        """
        Resolve pronouns and references ('it', 'that document', 'explain the previous answer')
        into a standalone retrieval query without discarding fresh search.
        """
        if not _looks_like_followup(query, history):
            return query

        if self.is_configured:
            hist_block = "\n".join(f"{m['role'].title()}: {m['content'][:300]}" for m in history[-4:])
            messages = [
                {
                    "role": "system",
                    "content": (
                        "Rewrite the user's latest question as a concise, standalone search query "
                        "using the conversation history to resolve pronouns or references. "
                        "Output ONLY the rewritten query with no quotes or explanation."
                    ),
                },
                {
                    "role": "user",
                    "content": f"Conversation:\n{hist_block}\n\nLatest question: {query}\n\nStandalone query:",
                },
            ]
            rewritten = self.complete(messages, temperature=0.0, max_tokens=80)
            if rewritten and 3 <= len(rewritten) <= 220:
                return rewritten.strip().strip('"').strip("'")

        # Deterministic offline fallback: append key context from the last user turn
        last_user = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")
        if last_user and last_user.lower() not in query.lower():
            return f"{last_user[:160]} {query}"
        return query

    def build_messages(
        self,
        query: str,
        chunks: list[dict[str, Any]],
        history: list[dict[str, str]],
        config: dict[str, Any] | None = None,
    ) -> list[dict[str, str]]:
        """Build grounded multi-turn chat messages preserving markdown and citations."""
        profile_lines: list[str] = []
        if config:
            use_case = str(config.get("useCase") or "").strip()
            doc_type = str(config.get("docType") or "").strip()
            response_style = str(config.get("responseStyle") or "balanced").strip().lower()
            if use_case:
                profile_lines.append(f"Use case: {use_case}.")
            if doc_type:
                profile_lines.append(f"Primary document focus: {doc_type}.")
            if response_style == "concise":
                profile_lines.append("Keep the answer concise (2–4 bullet points or one short paragraph).")
            elif response_style == "detailed":
                profile_lines.append("Provide a thorough, well-structured explanation with key details and examples from the sources.")

        profile_section = f"\nUser preferences: {' '.join(profile_lines)}" if profile_lines else ""

        context_blocks: list[str] = []
        for idx, ch in enumerate(chunks, start=1):
            page_label = f", p. {ch['page']}" if ch.get("page") else ""
            heading_label = f" | Section: {ch['heading']}" if ch.get("heading") else ""
            header = f"[{idx}] {ch['filename']}{page_label}{heading_label}"
            context_blocks.append(f"{header}\n{ch['text']}")

        context_text = "\n\n---\n\n".join(context_blocks)

        system_prompt = f"""You are KnowledgeAI, a precise and trustworthy document search assistant.

GROUNDING RULES (STRICT):
1. Answer strictly using the numbered DOCUMENT EXCERPTS provided below.
2. Never invent facts, numbers, dates, names, quotes, or claims not supported by the excerpts.
3. Preserve exact figures, dates, technical terms, and named entities from the source text.
4. Cite supporting sources inline using brackets like `[1]` or `[1][2]` matching the excerpt numbers.
5. If the excerpts do NOT contain enough information to answer the question, state clearly:
   "The uploaded documents do not contain sufficient information to answer this question."
   Do NOT pretend general knowledge came from the documents.
6. Use previous conversation turns only to resolve references (e.g., "it", "compare those"); never let chat history override the document evidence.
7. Format responses cleanly in Markdown (use bullet points, numbered steps, bold key terms, tables, or code blocks where helpful).{profile_section}"""

        messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]

        # Add recent conversation turns without flooding the context window
        for turn in history[-6:]:
            messages.append({"role": turn["role"], "content": turn["content"]})

        user_prompt = (
            f"DOCUMENT EXCERPTS:\n{context_text}\n\n"
            f"QUESTION:\n{query}\n\n"
            "Provide a clear, direct, cited answer in Markdown:"
        )
        messages.append({"role": "user", "content": user_prompt})
        return messages

    def complete(
        self,
        messages: list[dict[str, str]],
        temperature: float = 0.2,
        max_tokens: int = 900,
    ) -> str:
        if self.settings.llm_provider == "gemini":
            if not self.settings.gemini_api_key:
                return ""
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{self.settings.gemini_model}:generateContent"
            )
            payload = self._to_gemini_payload(messages, temperature=temperature, max_tokens=max_tokens)
            res = requests.post(
                url,
                headers={
                    "x-goog-api-key": self.settings.gemini_api_key,
                    "Content-Type": "application/json",
                },
                json=payload,
                timeout=60,
            )
            if res.status_code != 200:
                logger.error("Gemini API error %s (model=%s)", res.status_code, self.settings.gemini_model)
                raise RuntimeError(f"Gemini API returned HTTP {res.status_code}.")
            return self._extract_gemini_text(res.json()).strip()

        if self.settings.llm_provider == "ollama":
            try:
                res = requests.post(
                    f"{self.settings.ollama_url}/api/chat",
                    json={
                        "model": self.settings.ollama_model,
                        "messages": messages,
                        "stream": False,
                        "options": {"temperature": temperature},
                    },
                    timeout=90,
                )
                res.raise_for_status()
                return (res.json().get("message", {}).get("content") or "").strip()
            except Exception as exc:
                logger.error("Ollama completion failed: %s", exc)
                raise RuntimeError(f"Ollama request failed: {exc}") from exc

        if not self.settings.groq_api_key:
            return ""

        res = requests.post(
            "https://api.groq.com/openai/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {self.settings.groq_api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": self.settings.groq_model,
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
            },
            timeout=60,
        )
        if res.status_code != 200:
            logger.error("Groq API error %s: %s", res.status_code, res.text[:300])
            raise RuntimeError(f"LLM API returned HTTP {res.status_code}.")
        data = res.json()
        return (data["choices"][0]["message"]["content"] or "").strip()

    def stream(
        self,
        messages: list[dict[str, str]],
        temperature: float = 0.2,
        max_tokens: int = 900,
    ) -> Iterator[str]:
        """Yield incremental text deltas from Gemini, Groq, or Ollama."""
        if self.settings.llm_provider == "gemini":
            if not self.settings.gemini_api_key:
                return
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{self.settings.gemini_model}:streamGenerateContent?alt=sse"
            )
            payload = self._to_gemini_payload(messages, temperature=temperature, max_tokens=max_tokens)
            with requests.post(
                url,
                headers={
                    "x-goog-api-key": self.settings.gemini_api_key,
                    "Content-Type": "application/json",
                },
                json=payload,
                stream=True,
                timeout=60,
            ) as res:
                if res.status_code != 200:
                    logger.error("Gemini stream error %s (model=%s)", res.status_code, self.settings.gemini_model)
                    raise RuntimeError(f"Gemini API returned HTTP {res.status_code}.")
                for raw_line in res.iter_lines(decode_unicode=True):
                    if not raw_line or not raw_line.startswith("data:"):
                        continue
                    chunk_str = raw_line[5:].strip()
                    if not chunk_str or chunk_str == "[DONE]":
                        continue
                    try:
                        data = json.loads(chunk_str)
                    except json.JSONDecodeError:
                        continue
                    delta = self._extract_gemini_text(data)
                    if delta:
                        yield delta
            return

        if self.settings.llm_provider == "ollama":
            with requests.post(
                f"{self.settings.ollama_url}/api/chat",
                json={
                    "model": self.settings.ollama_model,
                    "messages": messages,
                    "stream": True,
                    "options": {"temperature": temperature},
                },
                stream=True,
                timeout=90,
            ) as res:
                res.raise_for_status()
                for line in res.iter_lines(decode_unicode=True):
                    if not line:
                        continue
                    try:
                        obj = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    delta = obj.get("message", {}).get("content")
                    if delta:
                        yield delta
            return

        if not self.settings.groq_api_key:
            return

        with requests.post(
            "https://api.groq.com/openai/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {self.settings.groq_api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": self.settings.groq_model,
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
                "stream": True,
            },
            stream=True,
            timeout=60,
        ) as res:
            if res.status_code != 200:
                logger.error("Groq stream error %s: %s", res.status_code, res.text[:300])
                raise RuntimeError(f"LLM API returned HTTP {res.status_code}.")
            for raw_line in res.iter_lines(decode_unicode=True):
                if not raw_line or not raw_line.startswith("data:"):
                    continue
                payload = raw_line[5:].strip()
                if payload == "[DONE]":
                    break
                try:
                    data = json.loads(payload)
                    delta = data["choices"][0].get("delta", {}).get("content")
                    if delta:
                        yield delta
                except (json.JSONDecodeError, KeyError, IndexError):
                    continue

    def build_extractive_fallback(self, query: str, chunks: list[dict[str, Any]], reason: str = "") -> str:
        """
        Clean, direct evidence-based answer when no LLM API key is configured or the LLM call fails.
        Returns concise matching content directly without verbose banners, raw headings, or quote boxes.
        """
        if not chunks:
            return "The uploaded documents do not contain sufficient information to answer this question."

        parts: list[str] = []
        for idx, ch in enumerate(chunks[:3], start=1):
            snippet = _select_relevant_excerpt(ch["text"], query=query, max_excerpt=380)
            # Flatten markdown heading hashes so giant H1/H2 headings don't break chat typography
            cleaned_lines: list[str] = []
            for raw_line in snippet.splitlines():
                line = raw_line.strip()
                if not line:
                    continue
                if line.startswith("#"):
                    heading_txt = re.sub(r"^#{1,6}\s+", "", line).strip()
                    if heading_txt:
                        cleaned_lines.append(f"**{heading_txt}**")
                else:
                    cleaned_lines.append(line)
            body = " ".join(cleaned_lines).strip()
            if not body:
                continue
            parts.append(f"- {body} [{idx}]")

        if not parts:
            return "The uploaded documents do not contain sufficient information to answer this question."

        return "\n".join(parts)

    def suggest_followups(self, query: str, chunks: list[dict[str, Any]]) -> list[str]:
        """Generate up to 3 grounded follow-up question suggestions."""
        if not chunks:
            return []

        headings: list[str] = []
        for ch in chunks:
            h = (ch.get("heading") or "").strip()
            if h and h.lower() not in query.lower() and h not in headings:
                headings.append(h)

        suggestions: list[str] = []
        if headings:
            suggestions.append(f"Explain more about {headings[0]}")
        if len(headings) >= 2:
            suggestions.append(f"How does {headings[0]} relate to {headings[1]}?")

        doc_names = list(dict.fromkeys(c.get("filename", "") for c in chunks if c.get("filename")))
        if len(doc_names) >= 2:
            suggestions.append(f"Compare what {doc_names[0]} and {doc_names[1]} say on this topic")
        elif doc_names:
            suggestions.append(f"Summarize the key takeaways from {doc_names[0]}")

        suggestions.append("List the key points in a concise bullet summary")
        # Deduplicate preserving order
        unique: list[str] = []
        for s in suggestions:
            if s not in unique:
                unique.append(s)
        return unique[:3]


def generate_starter_questions(docs: list[dict[str, Any]]) -> list[str]:
    """Generate practical starter questions derived from actual uploaded document metadata."""
    ready = [d for d in docs if d.get("status") == "ready"]
    if not ready:
        return [
            "Upload a PDF, DOCX, or TXT document to start asking questions.",
        ]

    questions: list[str] = []
    headings: list[tuple[str, str]] = []
    for doc in ready:
        name = doc.get("filename", "the document")
        for h in doc.get("headings") or []:
            if h and len(h) >= 4:
                headings.append((name, h))

    if len(ready) == 1:
        name = ready[0]["filename"]
        questions.append(f"Give me a concise summary of {name}")
        for _, h in headings[:3]:
            questions.append(f"What does {name} say about {h}?")
    else:
        names = [d["filename"] for d in ready[:2]]
        questions.append(f"Compare the key concepts in {names[0]} and {names[1]}")
        for doc_name, h in headings[:2]:
            questions.append(f"What is {h} according to {doc_name}?")
        questions.append("Summarize the main points across all uploaded documents")

    # Deduplicate and cap at 4
    out: list[str] = []
    for q in questions:
        if q not in out:
            out.append(q)
    return out[:4]
