import { useEffect, useRef } from 'react';
import { ArrowUp, Square, FileText, X } from 'lucide-react';

export default function Composer({
  value,
  onChange,
  onSend,
  onStop,
  busy,
  selectedDocNames,
  totalReadyDocs,
  onClearSelection,
}) {
  const textareaRef = useRef(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!busy && value.trim()) {
        onSend();
      }
    }
  };

  return (
    <div className="border-t border-line bg-canvas/85 px-4 py-3 backdrop-blur-md sm:px-6 sm:py-4 lg:px-10">
      <div className="mx-auto w-full max-w-6xl">
        {/* Active scope strip */}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
            <FileText size={12} className="text-ground" />
            {selectedDocNames.length > 0 ? (
              <>
                <span>Scoped to:</span>
                {selectedDocNames.slice(0, 3).map((name) => (
                  <span
                    key={name}
                    className="max-w-[160px] truncate rounded-md border border-line bg-surface px-1.5 py-0.5 font-medium text-ink-secondary"
                    title={name}
                  >
                    {name}
                  </span>
                ))}
                {selectedDocNames.length > 3 && (
                  <span className="font-medium text-ink-secondary">
                    +{selectedDocNames.length - 3} more
                  </span>
                )}
                <button
                  onClick={onClearSelection}
                  className="ml-1 inline-flex items-center gap-0.5 text-accent hover:underline"
                >
                  <X size={11} /> Search all
                </button>
              </>
            ) : totalReadyDocs > 0 ? (
              <span>Searching across all {totalReadyDocs} ready document(s)</span>
            ) : (
              <span>Upload a PDF, DOCX, or TXT file to enable grounded answers</span>
            )}
          </div>
          <span className="hidden text-[11px] text-ink-muted sm:inline">
            Enter to send · Shift+Enter newline
          </span>
        </div>

        {/* Input box */}
        <div className="flex items-end gap-2 rounded-2xl border border-line bg-surface p-2 shadow-soft transition focus-within:border-accent/60 focus-within:ring-2 focus-within:ring-accent/15">
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              totalReadyDocs > 0
                ? 'Ask a question about your documents...'
                : 'Upload documents in the sidebar or say hi...'
            }
            aria-label="Message input"
            className="max-h-40 min-h-[40px] flex-1 resize-none bg-transparent px-2.5 py-2 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus:outline-none"
          />

          {busy ? (
            <button
              onClick={onStop}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-500/15 text-red-500 transition hover:bg-red-500 hover:text-white"
              aria-label="Stop generating"
              title="Stop generating"
            >
              <Square size={15} fill="currentColor" />
            </button>
          ) : (
            <button
              onClick={onSend}
              disabled={!value.trim()}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-white transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Send message"
              title="Send message"
            >
              <ArrowUp size={18} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
