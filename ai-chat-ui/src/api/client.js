// Centralized API client — uses VITE_API_URL when set, Vite's /api proxy in dev,
// and the deployed Render backend in production builds.
const RAW_BASE = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const DEFAULT_PROD_API = 'https://ai-based-document-search-rag.onrender.com';
export const API_BASE = RAW_BASE || (import.meta.env.DEV ? '/api' : DEFAULT_PROD_API);

export function resolveFileUrl(relativeUrl) {
  if (!relativeUrl) return '';
  if (/^https?:\/\//i.test(relativeUrl)) return relativeUrl;
  return `${API_BASE}${relativeUrl.startsWith('/') ? '' : '/'}${relativeUrl}`;
}

async function parseError(res) {
  try {
    const data = await res.json();
    return data.detail || data.message || `Request failed (${res.status})`;
  } catch {
    return `Request failed (${res.status})`;
  }
}

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, options);
  if (!res.ok) {
    throw new Error(await parseError(res));
  }
  return res.json();
}

export const api = {
  health: () => request('/health'),

  listDocuments: () => request('/documents'),

  listTrash: () => request('/trash'),

  suggestions: () => request('/suggestions'),

  getDocumentStatus: (docId) => request(`/documents/${encodeURIComponent(docId)}/status`),

  previewDocument: (docId) => request(`/documents/${encodeURIComponent(docId)}/preview`),

  retryDocument: (docId) =>
    request(`/documents/${encodeURIComponent(docId)}/retry`, { method: 'POST' }),

  importSamples: () => request('/documents/import-samples', { method: 'POST' }),

  uploadFile: (file) => {
    const form = new FormData();
    form.append('file', file);
    return request('/upload', { method: 'POST', body: form });
  },

  uploadBatch: (files) => {
    const form = new FormData();
    for (const file of files) {
      form.append('files', file);
    }
    return request('/upload/batch', { method: 'POST', body: form });
  },

  deleteDocument: (docId) =>
    request(`/documents/${encodeURIComponent(docId)}`, { method: 'DELETE' }),

  restoreDocument: (docId) =>
    request(`/documents/undo/${encodeURIComponent(docId)}`, { method: 'POST' }),

  permanentDeleteTrash: (docId) =>
    request(`/trash/${encodeURIComponent(docId)}`, { method: 'DELETE' }),

  async exportConversation(format, title, messages) {
    const endpoint = format === 'pdf' ? '/export/pdf' : '/export/txt';
    const res = await fetch(`${API_BASE}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, messages }),
    });
    if (!res.ok) {
      throw new Error(await parseError(res));
    }
    const blob = await res.blob();
    const safeTitle = (title || 'knowledgeai-chat').replace(/[^\w\- ]+/g, '_').trim() || 'chat';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeTitle}.${format === 'pdf' ? 'pdf' : 'txt'}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  /**
   * Real Server-Sent Events (SSE) chat stream.
   * Calls onMeta(meta), onDelta(textChunk), and onDone() cleanly.
   */
  async streamChat(payload, { onMeta, onDelta, onDone, signal }) {
    const res = await fetch(`${API_BASE}/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok) {
      throw new Error(await parseError(res));
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const events = buffer.split('\n\n');
      buffer = events.pop() || '';

      for (const block of events) {
        if (!block.trim()) continue;
        let eventName = 'message';
        let dataStr = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataStr += line.slice(5).trim();
          }
        }
        if (!dataStr) continue;
        let parsed;
        try {
          parsed = JSON.parse(dataStr);
        } catch {
          continue;
        }
        if (eventName === 'meta' && onMeta) onMeta(parsed);
        else if (eventName === 'delta' && onDelta && parsed.text) onDelta(parsed.text);
        else if (eventName === 'done' && onDone) onDone(parsed);
      }
    }
  },
};
