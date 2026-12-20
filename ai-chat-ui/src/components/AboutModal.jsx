import { useEffect } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Briefcase,
  FileSearch,
  FileText,
  FlaskConical,
  Image as ImageIcon,
  Layers,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from 'lucide-react';

const FEATURES = [
  {
    icon: ImageIcon,
    title: 'Multi-Format & Vision OCR',
    desc: 'Supports PDF, DOCX, TXT, PNG, and JPG/JPEG. Uses Gemini Vision OCR for images and scanned PDF pages so text, tables, and details are preserved.',
    tint: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  },
  {
    icon: Layers,
    title: 'Hybrid RAG Retrieval',
    desc: 'Combines neural semantic embeddings (FAISS + BAAI/bge-small-en-v1.5) with BM25 keyword ranking via Reciprocal Rank Fusion.',
    tint: 'bg-accent-soft text-accent',
  },
  {
    icon: ShieldCheck,
    title: 'Grounded Citations',
    desc: 'Answers stay anchored to your files with inline [1] references, page numbers, and expandable verbatim excerpts. Refuses to guess missing facts.',
    tint: 'bg-ground-soft text-ground',
  },
  {
    icon: MessageSquareText,
    title: 'Smart Conversations',
    desc: 'Understands multi-turn follow-ups, broad summaries ("what info is in the image?"), and shorthand queries, streamed live via SSE.',
    tint: 'bg-pink-500/10 text-pink-600 dark:text-pink-400',
  },
  {
    icon: FileSearch,
    title: 'Library & Export Tools',
    desc: 'Drag-and-drop batch uploads, document scoping, in-app preview, Trash with restore, chat search, stars, and real PDF/TXT exports.',
    tint: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  },
  {
    icon: BarChart3,
    title: 'Live Usage Analytics',
    desc: 'Track your workspace usage level, 7-day query volume, citation rate, and document chunk distribution directly on the Home screen.',
    tint: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
  },
];

const USE_CASES = [
  {
    icon: BookOpen,
    title: 'Students & Education',
    desc: 'Summarize textbooks, query lecture slides, and revise notes faster.',
  },
  {
    icon: FlaskConical,
    title: 'Research & Academia',
    desc: 'Compare papers, extract metrics, and verify claims across reports.',
  },
  {
    icon: Briefcase,
    title: 'Business & Operations',
    desc: 'Search contracts, policies, proposals, invoices, and tables instantly.',
  },
  {
    icon: User,
    title: 'Personal & Career',
    desc: 'Analyze resumes, manuals, screenshots, forms, and reference notes.',
  },
];

const STEPS = [
  { num: '01', label: 'Upload', sub: 'PDF, DOCX, TXT, PNG, JPG' },
  { num: '02', label: 'Index', sub: 'Clean, chunk & embed' },
  { num: '03', label: 'Ask', sub: 'Natural or follow-up' },
  { num: '04', label: 'Verify', sub: 'Cited source passages' },
];

export default function AboutModal({ open, onClose }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-panel animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
          <div className="flex items-center gap-3.5">
            <div className="btn-amber flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl">
              <Sparkles size={20} />
            </div>
            <div>
              <h2 id="about-modal-title" className="font-display text-lg font-bold tracking-tight text-ink">
                Knowledge<span className="text-accent">AI</span>
              </h2>
              <p className="text-xs text-ink-muted">
                AI-Based Document Search &amp; Knowledge Retrieval Platform
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="rounded-xl p-1.5 text-ink-muted transition hover:bg-subtle hover:text-ink"
            aria-label="Close about dialog"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* What this website does */}
          <section className="rounded-2xl border border-line bg-canvas p-4 sm:p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-accent">
              What This Website Does
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
              KnowledgeAI turns your static files—reports, notes, resumes, invoices, and images—into
              an interactive, searchable knowledge base. Instead of manually reading through pages,
              ask questions in plain language and receive structured answers grounded strictly in
              your uploaded documents with clickable source citations.
            </p>

            {/* 4-step pipeline */}
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {STEPS.map((s, idx) => (
                <div
                  key={s.num}
                  className="relative flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2.5"
                >
                  <div>
                    <div className="font-mono text-[10px] font-bold text-accent">{s.num}</div>
                    <div className="text-xs font-semibold text-ink">{s.label}</div>
                    <div className="text-[10px] text-ink-muted">{s.sub}</div>
                  </div>
                  {idx < STEPS.length - 1 && (
                    <ArrowRight size={12} className="ml-auto hidden shrink-0 text-ink-muted sm:block" />
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Key Features */}
          <section>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Key Features
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {FEATURES.map((f) => {
                const Icon = f.icon;
                return (
                  <div
                    key={f.title}
                    className="rounded-2xl border border-line bg-surface p-3.5 shadow-soft"
                  >
                    <div className="flex items-start gap-3">
                      <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${f.tint}`}>
                        <Icon size={17} />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm font-semibold text-ink">{f.title}</h4>
                        <p className="mt-1 text-xs leading-relaxed text-ink-muted">{f.desc}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* What it is used for */}
          <section>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink-muted">
              What It Is Used For
            </h3>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {USE_CASES.map((uc) => {
                const Icon = uc.icon;
                return (
                  <div
                    key={uc.title}
                    className="flex items-start gap-3 rounded-2xl border border-line bg-canvas p-3.5"
                  >
                    <Icon size={16} className="mt-0.5 shrink-0 text-accent" />
                    <div>
                      <div className="text-xs font-semibold text-ink">{uc.title}</div>
                      <div className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">
                        {uc.desc}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Supported Formats & Stack */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-canvas px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <FileText size={14} className="text-accent" />
              <span className="font-semibold text-ink">Supported:</span>
              {['PDF', 'DOCX', 'TXT', 'PNG', 'JPG', 'JPEG'].map((fmt) => (
                <span
                  key={fmt}
                  className="rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-secondary"
                >
                  {fmt}
                </span>
              ))}
            </div>
            <span className="text-[11px] text-ink-muted">Max 25 MB per file · Built with FastAPI, FAISS, BM25 &amp; Gemini</span>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-line px-6 py-3.5">
          <button
            onClick={onClose}
            className="btn-amber rounded-full px-5 py-2 text-xs font-semibold transition"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
