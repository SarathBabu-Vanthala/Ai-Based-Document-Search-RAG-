import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Pencil,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';

function CodeBlock({ className, children, ...props }) {
  const [copied, setCopied] = useState(false);
  const codeText = String(children).replace(/\n$/, '');
  const hasLang = /language-(\w+)/.exec(className || '');
  const isBlock = Boolean(hasLang) || codeText.includes('\n');

  if (!isBlock) {
    return (
      <code className={className} {...props}>
        {children}
      </code>
    );
  }

  const language = hasLang?.[1] || 'text';
  const handleCopy = () => {
    navigator.clipboard.writeText(codeText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-slate-700/50 bg-[#0d1117]">
      <div className="flex items-center justify-between border-b border-slate-700/50 px-3 py-1.5 text-[11px] text-slate-400">
        <span className="font-mono uppercase">{language}</span>
        <button
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-slate-300 transition hover:bg-slate-800 hover:text-white"
        >
          {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="!m-0 !border-0 !rounded-none">
        <code className={className} {...props}>
          {children}
        </code>
      </pre>
    </div>
  );
}

function ConfidenceBadge({ confidence, grounded }) {
  if (!confidence && grounded === undefined) return null;

  const isLow = grounded === false || confidence === 'Low';
  const isHigh = grounded !== false && confidence === 'High';

  const tone = isLow
    ? 'border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400'
    : isHigh
      ? 'border-ground/25 bg-ground-soft text-ground'
      : 'border-accent/25 bg-accent-soft text-accent';

  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${tone}`}>
      {isLow ? <ShieldAlert size={11} /> : <ShieldCheck size={11} />}
      {grounded === false
        ? 'Not in docs'
        : `${confidence || 'Medium'} confidence`}
    </span>
  );
}

function sanitizeDisplayContent(text) {
  if (!text) return '';
  return text
    .replace(/^>\s*\*\*Retrieval Mode\*\*[^\n]*\n*/gim, '')
    .replace(/^Here are the top matching excerpts for[^\n]*:\s*\n*/gim, '')
    .trimStart();
}

export default function MessageBubble({
  message,
  isLast,
  isStreaming,
  speakingId,
  copiedId,
  onCopy,
  onSpeak,
  onEdit,
  onRegenerate,
  onOpenPreviewByDoc,
  onAskFollowUp,
}) {
  const [expandedRef, setExpandedRef] = useState(null);
  const isUser = message.role === 'user';
  const sources = Array.isArray(message.sources) ? message.sources : [];

  const uniqueSources = [];
  const seenKeys = new Set();
  for (const s of sources) {
    const key = `${s.doc_id || s.doc}-${s.page || 1}-${s.chunk_id ?? s.ref ?? ''}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      uniqueSources.push(s);
    }
  }

  return (
    <div className={`flex w-full gap-3 animate-fade-up ${isUser ? 'justify-end' : 'justify-start'}`}>
      {!isUser && (
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-accent shadow-soft">
          <Sparkles size={15} />
        </div>
      )}

      <div className={`min-w-0 max-w-[92%] sm:max-w-[85%] lg:max-w-[82%] ${isUser ? 'items-end' : 'items-start'} flex flex-col`}>
        {/* Bubble */}
        <div
          className={`rounded-2xl px-4 py-3 ${
            isUser
              ? 'rounded-tr-sm bg-accent text-white shadow-soft'
              : 'w-full rounded-tl-sm border border-line bg-surface text-ink shadow-soft'
          }`}
        >
          {isUser ? (
            <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">
              {message.content}
            </div>
          ) : (
            <div className="prose prose-sm max-w-none dark:prose-invert prose-chat">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  code: CodeBlock,
                  table: ({ children, ...props }) => (
                    <div className="my-3 overflow-x-auto rounded-xl border border-line">
                      <table {...props} className="!my-0">
                        {children}
                      </table>
                    </div>
                  ),
                  a: ({ ...props }) => (
                    <a {...props} target="_blank" rel="noreferrer" className="text-accent underline decoration-accent/40 hover:decoration-accent" />
                  ),
                }}
              >
                {sanitizeDisplayContent(message.content || '')}
              </ReactMarkdown>
              {isStreaming && isLast && <span className="stream-caret" aria-hidden="true" />}
            </div>
          )}

          {/* Grounding & clickable citations */}
          {!isUser && !isStreaming && (uniqueSources.length > 0 || message.confidence) && (
            <div className="mt-3.5 border-t border-line pt-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="chip-arrive">
                  <ConfidenceBadge
                    confidence={message.confidence}
                    grounded={message.grounded}
                    mode={message.mode}
                  />
                </div>
                {uniqueSources.slice(0, 5).map((src, idx) => {
                  const refNum = src.ref || idx + 1;
                  const active = expandedRef === idx;
                  return (
                    <button
                      key={`${src.doc_id || src.doc}-${refNum}-${idx}`}
                      onClick={() => setExpandedRef(active ? null : idx)}
                      style={{ animationDelay: `${(idx + 1) * 70}ms` }}
                      className={`chip-arrive inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition ${
                        active
                          ? 'border-accent bg-accent-soft text-accent'
                          : 'border-line bg-canvas text-ink-secondary hover:border-line-strong hover:text-ink'
                      }`}
                      title="Click to inspect extracted passage"
                    >
                      <FileText size={10} />
                      <span>[{refNum}]</span>
                      <span className="max-w-[140px] truncate font-sans">{src.doc}</span>
                      {src.page ? <span className="text-ink-muted">p.{src.page}</span> : null}
                      {active ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                    </button>
                  );
                })}
              </div>

              {/* Expanded source passage */}
              {expandedRef !== null && uniqueSources[expandedRef] && (
                <div className="mt-2.5 rounded-xl border border-line bg-canvas p-3 text-xs animate-fade-in">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-ink">
                      {uniqueSources[expandedRef].doc}
                      {uniqueSources[expandedRef].page
                        ? ` · Page ${uniqueSources[expandedRef].page}`
                        : ''}
                      {uniqueSources[expandedRef].heading
                        ? ` · ${uniqueSources[expandedRef].heading}`
                        : ''}
                    </div>
                    <div className="flex items-center gap-2">
                      {typeof uniqueSources[expandedRef].score === 'number' && (
                        <span className="font-mono text-[10px] text-ink-muted">
                          Score {(uniqueSources[expandedRef].score * 100).toFixed(0)}%
                        </span>
                      )}
                      {uniqueSources[expandedRef].doc_id && onOpenPreviewByDoc && (
                        <button
                          onClick={() =>
                            onOpenPreviewByDoc(
                              uniqueSources[expandedRef].doc_id,
                              uniqueSources[expandedRef].doc
                            )
                          }
                          className="font-semibold text-accent hover:underline"
                        >
                          Open document
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap leading-relaxed text-ink-secondary">
                    {uniqueSources[expandedRef].excerpt || 'Passage preview unavailable.'}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Message actions */}
        {!isStreaming && message.content && (
          <div className={`mt-1.5 flex items-center gap-1 text-[11px] text-ink-muted ${isUser ? 'pr-1' : 'pl-1'}`}>
            <button
              onClick={() => onCopy(message.content, message.id)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 transition hover:bg-subtle hover:text-ink"
              aria-label="Copy message"
            >
              {copiedId === message.id ? (
                <>
                  <Check size={12} className="text-emerald-500" />
                  <span className="text-emerald-500">Copied</span>
                </>
              ) : (
                <>
                  <Copy size={12} />
                  <span>Copy</span>
                </>
              )}
            </button>

            {!isUser && (
              <>
                <button
                  onClick={() => onSpeak(message.content, message.id)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 transition hover:bg-subtle hover:text-ink ${
                    speakingId === message.id ? 'text-accent' : ''
                  }`}
                  aria-label={speakingId === message.id ? 'Stop reading aloud' : 'Read aloud'}
                >
                  {speakingId === message.id ? <VolumeX size={12} /> : <Volume2 size={12} />}
                  <span>{speakingId === message.id ? 'Stop' : 'Listen'}</span>
                </button>

                {isLast && onRegenerate && (
                  <button
                    onClick={onRegenerate}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 transition hover:bg-subtle hover:text-ink"
                    aria-label="Regenerate answer"
                  >
                    <RefreshCw size={12} />
                    <span>Regenerate</span>
                  </button>
                )}
              </>
            )}

            {isUser && onEdit && (
              <button
                onClick={() => onEdit(message.content)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 transition hover:bg-subtle hover:text-ink"
                aria-label="Edit message"
              >
                <Pencil size={12} />
                <span>Edit</span>
              </button>
            )}
          </div>
        )}

        {/* Follow-up suggestions on latest AI message */}
        {!isUser && isLast && !isStreaming && message.follow_ups?.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5 pl-1">
            {message.follow_ups.map((q, idx) => (
              <button
                key={q}
                onClick={() => onAskFollowUp(q)}
                style={{ animationDelay: `${idx * 80}ms` }}
                className="chip-arrive rounded-full border border-line bg-surface px-3 py-1 text-xs text-ink-secondary transition hover:border-accent/50 hover:bg-accent-soft hover:text-accent"
              >
                {q}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
