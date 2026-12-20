import { useEffect, useRef } from 'react';
import { FileUp, Sparkles, ArrowUpRight, Loader2 } from 'lucide-react';
import MessageBubble from './MessageBubble';

export default function MessageList({
  messages,
  loading,
  streaming,
  starterQuestions,
  readyDocCount,
  hasSampleDocs,
  onImportSamples,
  onTriggerUpload,
  onAskQuestion,
  speakingId,
  copiedId,
  onCopy,
  onSpeak,
  onEdit,
  onRegenerate,
  onOpenPreviewByDoc,
}) {
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: streaming ? 'auto' : 'smooth' });
  }, [messages, loading, streaming]);

  const showEmptyHero = messages.length === 0;

  return (
    <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-7 lg:px-10">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
        {showEmptyHero ? (
          <div className="mx-auto my-auto flex w-full max-w-xl flex-col items-center py-8 text-center animate-fade-up">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-surface text-accent shadow-soft">
              <Sparkles size={24} />
            </div>
            <h2 className="mt-5 font-display text-2xl font-bold tracking-tight text-ink">
              {readyDocCount > 0
                ? 'Ask anything from your knowledge base'
                : 'Add documents to get started'}
            </h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-muted">
              {readyDocCount > 0
                ? `Searching across ${readyDocCount} indexed document(s) with hybrid vector + keyword retrieval and clickable citations.`
                : 'Upload PDF, DOCX, or TXT files in the sidebar—or import the included sample AI/ML documents—to start asking grounded questions.'}
            </p>

            {readyDocCount === 0 && (
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  onClick={onTriggerUpload}
                  className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow-soft transition hover:bg-accent-hover"
                >
                  <FileUp size={16} />
                  Upload Documents
                </button>
                {hasSampleDocs && (
                  <button
                    onClick={onImportSamples}
                    className="inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition hover:border-line-strong hover:bg-subtle"
                  >
                    Import Sample Docs
                  </button>
                )}
              </div>
            )}

            {readyDocCount > 0 && starterQuestions?.length > 0 && (
              <div className="mt-7 grid w-full gap-2 sm:grid-cols-2">
                {starterQuestions.map((q) => (
                  <button
                    key={q}
                    onClick={() => onAskQuestion(q)}
                    className="group flex items-start justify-between gap-2 rounded-2xl border border-line bg-surface p-3.5 text-left text-xs leading-relaxed text-ink-secondary shadow-soft transition hover:border-accent/50 hover:bg-accent/5 hover:text-ink"
                  >
                    <span>{q}</span>
                    <ArrowUpRight
                      size={14}
                      className="mt-0.5 shrink-0 text-ink-muted transition group-hover:text-accent"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          messages.map((msg, idx) => {
            // Hide empty assistant placeholder until streaming begins so no blank card flashes beneath the loader
            if (msg.role === 'assistant' && !msg.content && !streaming && idx === messages.length - 1) {
              return null;
            }
            return (
              <MessageBubble
                key={msg.id}
                message={msg}
                isLast={idx === messages.length - 1}
                isStreaming={streaming && idx === messages.length - 1 && msg.role === 'assistant'}
                speakingId={speakingId}
                copiedId={copiedId}
                onCopy={onCopy}
                onSpeak={onSpeak}
                onEdit={onEdit}
                onRegenerate={onRegenerate}
                onOpenPreviewByDoc={onOpenPreviewByDoc}
                onAskFollowUp={onAskQuestion}
              />
            );
          })
        )}

        {loading && !streaming && (
          <div className="flex items-center gap-3 animate-fade-in">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-line bg-surface text-accent shadow-soft">
              <Loader2 size={15} className="animate-spin" />
            </div>
            <div className="rounded-2xl border border-line bg-surface px-4 py-2.5 text-xs font-medium text-ink-muted shadow-soft">
              Searching documents &amp; synthesizing grounded answer...
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
