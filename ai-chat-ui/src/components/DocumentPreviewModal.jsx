import { useEffect, useState } from 'react';
import { ExternalLink, FileText, Loader2, X } from 'lucide-react';
import { api, resolveFileUrl } from '../api/client';

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function DocumentPreviewContent({ doc, onClose }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const isImage = ['PNG', 'JPG', 'JPEG'].includes((doc.file_type || '').toUpperCase());
  const isPdf = (doc.file_type || '').toUpperCase() === 'PDF';
  const [viewMode, setViewMode] = useState(isPdf || isImage ? 'original' : 'extracted');

  useEffect(() => {
    let active = true;
    api
      .previewDocument(doc.id)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load document preview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [doc.id]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const fileUrl = data?.file_url ? resolveFileUrl(data.file_url) : '';

  return (
    <div
      className="fixed inset-0 z-[1150] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${doc.filename}`}
      onClick={onClose}
    >
      <div
        className="flex h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-panel animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <FileText size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="truncate font-display text-base font-semibold text-ink">
                {doc.filename}
              </h2>
              <p className="text-xs text-ink-muted">
                {doc.file_type} · {formatBytes(doc.size_bytes)} · {doc.page_count || 0} page(s) ·{' '}
                {doc.chunk_count || 0} chunks
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(isPdf || isImage) && (
              <div className="flex rounded-xl border border-line bg-canvas p-0.5 text-xs">
                <button
                  onClick={() => setViewMode('original')}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${
                    viewMode === 'original'
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {isImage ? 'Original Image' : 'Original PDF'}
                </button>
                <button
                  onClick={() => setViewMode('extracted')}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${
                    viewMode === 'extracted'
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Extracted Text
                </button>
              </div>
            )}

            {fileUrl && (
              <a
                href={fileUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line px-3 text-xs font-medium text-ink-secondary transition hover:bg-subtle hover:text-ink"
              >
                <ExternalLink size={14} />
                <span className="hidden sm:inline">Open</span>
              </a>
            )}

            <button
              onClick={onClose}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line text-ink-muted transition hover:bg-subtle hover:text-ink"
              aria-label="Close preview"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto bg-canvas">
          {loading ? (
            <div className="flex h-full items-center justify-center gap-2 text-sm text-ink-muted">
              <Loader2 size={18} className="animate-spin text-accent" />
              Loading preview...
            </div>
          ) : error ? (
            <div className="flex h-full items-center justify-center p-6 text-center text-sm text-red-500">
              {error}
            </div>
          ) : viewMode === 'original' && isPdf && fileUrl ? (
            <iframe
              src={fileUrl}
              title={doc.filename}
              className="h-full w-full border-0 bg-white"
            />
          ) : viewMode === 'original' && isImage && fileUrl ? (
            <div className="flex h-full items-center justify-center p-5">
              <img
                src={fileUrl}
                alt={doc.filename}
                className="max-h-full max-w-full rounded-2xl border border-line bg-surface object-contain shadow-soft"
              />
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-5 p-5 sm:p-7">
              {data?.pages?.length ? (
                data.pages.map((page) => (
                  <article
                    key={page.page}
                    className="rounded-2xl border border-line bg-surface p-5 shadow-soft"
                  >
                    <div className="mb-3 flex items-center justify-between border-b border-line pb-2">
                      <span className="font-mono text-xs font-semibold text-accent">
                        Page {page.page}
                      </span>
                      <span className="text-[11px] text-ink-muted">
                        {page.text.length.toLocaleString()} chars
                      </span>
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-ink-secondary">
                      {page.text}
                    </pre>
                  </article>
                ))
              ) : (
                <div className="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-ink-muted">
                  No extracted text available for this document yet.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function DocumentPreviewModal({ doc, onClose }) {
  if (!doc) return null;
  return <DocumentPreviewContent key={doc.id} doc={doc} onClose={onClose} />;
}
