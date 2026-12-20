import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Briefcase,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Layers,
  MessageSquareText,
  Moon,
  Search,
  SearchCheck,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
} from 'lucide-react';
import { api } from '../api/client';
import AboutModal from './AboutModal';
import UsageAnalytics from './UsageAnalytics';

const USE_CASES = [
  { id: 'research', icon: FlaskConical, label: 'Research', desc: 'Papers, journals & technical reports' },
  { id: 'business', icon: Briefcase, label: 'Business', desc: 'Contracts, proposals & strategy docs' },
  { id: 'education', icon: BookOpen, label: 'Education', desc: 'Textbooks, lecture notes & guides' },
  { id: 'personal', icon: User, label: 'Personal', desc: 'Reference files, manuals & notes' },
];

const DOC_TYPES = [
  { id: 'pdf', icon: FileText, label: 'PDFs', desc: 'Reports, papers & multi-page docs' },
  { id: 'docx', icon: FileSpreadsheet, label: 'Word Docs', desc: 'Structured .docx & tables' },
  { id: 'mixed', icon: Layers, label: 'Mixed', desc: 'PDF, DOCX & TXT together' },
];

const RESPONSE_STYLES = [
  { id: 'concise', label: 'Concise', desc: 'Tight bullet summaries' },
  { id: 'balanced', label: 'Balanced', desc: 'Clear structured answers' },
  { id: 'detailed', label: 'Detailed', desc: 'In-depth explanations' },
];

const CAPABILITIES = [
  {
    icon: SearchCheck,
    title: 'Hybrid RAG Retrieval',
    desc: 'Semantic vectors + BM25 ranking surface exact terms and conceptual answers.',
  },
  {
    icon: MessageSquareText,
    title: 'Cited Conversations',
    desc: 'Follow-ups resolve naturally with clickable source passages and page refs.',
  },
  {
    icon: ShieldCheck,
    title: 'Evidence-First AI',
    desc: 'Clearly reports missing information instead of guessing or fabricating facts.',
  },
];

function loadChatsSnapshot() {
  try {
    const raw = localStorage.getItem('knowledgeai_chats_v2');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function WelcomeScreen({ onGetStarted, darkMode, onToggleTheme }) {
  const [step, setStep] = useState(1);
  const [useCase, setUseCase] = useState('research');
  const [docType, setDocType] = useState('mixed');
  const [responseStyle, setResponseStyle] = useState('balanced');
  const [quickPrompt, setQuickPrompt] = useState('');
  const [showAbout, setShowAbout] = useState(false);

  const [documents, setDocuments] = useState([]);
  const [health, setHealth] = useState(null);
  const [chats] = useState(loadChatsSnapshot);

  useEffect(() => {
    let active = true;
    Promise.allSettled([api.listDocuments(), api.health()]).then(([docsRes, healthRes]) => {
      if (!active) return;
      if (docsRes.status === 'fulfilled' && Array.isArray(docsRes.value)) {
        setDocuments(docsRes.value);
      }
      if (healthRes.status === 'fulfilled') {
        setHealth(healthRes.value);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleLaunch = (initialPrompt = '') => {
    onGetStarted?.({ useCase, docType, responseStyle }, initialPrompt.trim());
  };

  const handleQuickSearch = (e) => {
    e.preventDefault();
    handleLaunch(quickPrompt);
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-canvas text-ink">
      {/* Soft pastel lavender-pink + ice-mint horizon wash */}
      <div className="sunset-wash pointer-events-none fixed inset-0" />

      {/* Top Navigation */}
      <header className="enter-drop stagger-1 relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <button
          type="button"
          onClick={() => setShowAbout(true)}
          className="group flex items-center gap-2.5 rounded-xl p-1 -m-1 text-left transition hover:bg-surface/70"
          title="About KnowledgeAI, features & use cases"
          aria-label="About KnowledgeAI, features and use cases"
        >
          <div className="btn-amber flex h-9 w-9 items-center justify-center rounded-xl transition group-hover:scale-[1.04]">
            <Sparkles size={17} />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-ink">
            Knowledge<span className="text-accent">AI</span>
          </span>
        </button>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => handleLaunch()}
            className="hidden rounded-full border border-line bg-surface/85 px-4 py-1.5 text-xs font-semibold text-ink-secondary backdrop-blur-sm transition hover:border-line-strong hover:text-ink sm:inline-flex"
          >
            Open Workspace
          </button>
          <button
            onClick={onToggleTheme}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface/85 text-ink-secondary backdrop-blur-sm transition hover:border-line-strong hover:text-ink"
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {darkMode ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-20 pt-4 sm:px-8 sm:pt-8">
        {step === 1 ? (
          <>
            {/* Centered serene hero inspired by warm sunset-linen aesthetic */}
            <section className="mx-auto max-w-3xl text-center">
              <div className="enter-rise stagger-1 inline-flex items-center gap-2 rounded-full border border-line bg-surface/85 px-4 py-1.5 text-xs font-medium text-ink-secondary shadow-soft backdrop-blur-sm">
                <span className="h-2 w-2 rounded-full bg-ground" />
                Calm, Verifiable Document Intelligence · PDF, DOCX, TXT, PNG &amp; JPG
              </div>

              <h1 className="enter-rise stagger-2 mt-6 font-display text-4xl font-bold leading-[1.08] tracking-tight text-ink sm:text-6xl">
                Search Peacefully.{' '}
                <span className="text-accent">Know Surely.</span>
              </h1>

              <p className="enter-rise stagger-2 mx-auto mt-4 max-w-xl text-base leading-relaxed text-ink-muted sm:text-lg">
                Ask questions across your documents and get grounded, cited answers backed by
                exact passages—plus live analytics on how your knowledge base is used.
              </p>

              {/* Mode tabs */}
              <div className="mt-8 inline-flex flex-wrap items-center justify-center gap-1 rounded-full bg-surface/75 p-1 shadow-soft backdrop-blur-sm border border-line">
                {[
                  { id: 'research', label: 'Research' },
                  { id: 'business', label: 'Business' },
                  { id: 'education', label: 'Education' },
                  { id: 'personal', label: 'Personal' },
                ].map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setUseCase(m.id)}
                    className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                      useCase === m.id
                        ? 'bg-accent-soft text-accent'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {/* Signature rounded pill search bar with warm amber CTA */}
              <form
                onSubmit={handleQuickSearch}
                className="enter-rise stagger-3 mx-auto mt-4 flex max-w-2xl items-center gap-2 rounded-full border border-line bg-surface/95 p-2 pl-5 shadow-panel backdrop-blur-md transition focus-within:border-accent/50 focus-within:ring-2 focus-within:ring-accent/15"
              >
                <input
                  value={quickPrompt}
                  onChange={(e) => setQuickPrompt(e.target.value)}
                  placeholder="Ask anything from your uploaded documents..."
                  className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink placeholder:text-ink-muted focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="hidden rounded-full border border-line bg-canvas px-3.5 py-2 text-xs font-medium text-ink-secondary transition hover:border-line-strong hover:text-ink sm:inline-flex"
                >
                  Preferences
                </button>
                <button
                  type="submit"
                  className="btn-amber inline-flex shrink-0 items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-semibold transition"
                >
                  <Search size={15} />
                  <span>Ask AI</span>
                </button>
              </form>

              {/* Compact capability strip */}
              <div className="enter-rise stagger-4 mt-10 grid gap-3.5 text-left sm:grid-cols-3">
                {CAPABILITIES.map((cap) => {
                  const Icon = cap.icon;
                  return (
                    <div
                      key={cap.title}
                      className="rounded-2xl border border-line bg-surface/85 p-4 backdrop-blur-sm transition hover:border-line-strong"
                    >
                      <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-ground-soft text-ground">
                        <Icon size={16} />
                      </div>
                      <h3 className="mt-3 text-sm font-semibold text-ink">{cap.title}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-ink-muted">{cap.desc}</p>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Real-data Usage Analytics Graph Dashboard */}
            <UsageAnalytics documents={documents} chats={chats} health={health} />
          </>
        ) : (
          <div className="mx-auto mt-4 w-full max-w-2xl rounded-3xl border border-line bg-surface/95 p-6 shadow-panel backdrop-blur-md sm:p-8 animate-fade-up">
            <div className="flex items-center justify-between">
              <button
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted transition hover:text-ink"
              >
                <ArrowLeft size={14} /> Back to Home
              </button>
              <span className="font-mono text-[11px] text-ink-muted">Workspace Setup</span>
            </div>

            <h2 className="mt-4 font-display text-2xl font-bold tracking-tight text-ink">
              Personalize your workspace
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              Tailor answer style and focus area. Change anytime in Settings.
            </p>

            {/* Use cases */}
            <div className="mt-6">
              <div className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Primary Use Case
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {USE_CASES.map((item) => {
                  const Icon = item.icon;
                  const active = useCase === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setUseCase(item.id)}
                      className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition ${
                        active
                          ? 'border-accent bg-accent/10'
                          : 'border-line bg-canvas/60 hover:border-line-strong'
                      }`}
                    >
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          active ? 'btn-amber' : 'bg-subtle text-ink-secondary'
                        }`}
                      >
                        <Icon size={16} />
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-ink">{item.label}</div>
                        <div className="mt-0.5 text-xs text-ink-muted">{item.desc}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Doc types */}
            <div className="mt-6">
              <div className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Document Focus
              </div>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {DOC_TYPES.map((item) => {
                  const Icon = item.icon;
                  const active = docType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setDocType(item.id)}
                      className={`flex flex-col items-start rounded-2xl border p-3.5 text-left transition ${
                        active
                          ? 'border-accent bg-accent/10'
                          : 'border-line bg-canvas/60 hover:border-line-strong'
                      }`}
                    >
                      <Icon size={18} className={active ? 'text-accent' : 'text-ink-muted'} />
                      <div className="mt-2.5 text-sm font-semibold text-ink">{item.label}</div>
                      <div className="mt-0.5 text-[11px] text-ink-muted">{item.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Response style */}
            <div className="mt-6">
              <div className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Default Answer Style
              </div>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {RESPONSE_STYLES.map((style) => {
                  const active = responseStyle === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => setResponseStyle(style.id)}
                      className={`rounded-2xl border px-3.5 py-3 text-left transition ${
                        active
                          ? 'border-accent bg-accent/10'
                          : 'border-line bg-canvas/60 hover:border-line-strong'
                      }`}
                    >
                      <div className="text-sm font-semibold text-ink">{style.label}</div>
                      <div className="mt-0.5 text-[11px] text-ink-muted">{style.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              onClick={() => handleLaunch()}
              className="btn-amber mt-7 inline-flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold transition"
            >
              Launch KnowledgeAI
              <ArrowRight size={16} />
            </button>
          </div>
        )}
      </main>

      <footer className="relative z-10 mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-6 text-xs text-ink-muted sm:px-8">
        <div>
          <strong className="font-semibold text-ink">KnowledgeAI by Sarath</strong> — AI Document
          Search &amp; Conversational RAG by Sarath Babu Vanthala
        </div>
        <nav aria-label="Footer links" className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setShowAbout(true)}
            className="transition hover:text-accent"
          >
            About &amp; Features
          </button>
          <a
            href="https://github.com/SarathBabu-Vanthala/Ai-Based-Document-Search-RAG-"
            target="_blank"
            rel="noreferrer"
            className="transition hover:text-accent"
          >
            GitHub
          </a>
          <a
            href="https://www.linkedin.com/in/sarathbabu-vanthala-a754b0321/"
            target="_blank"
            rel="noreferrer"
            className="transition hover:text-accent"
          >
            LinkedIn
          </a>
        </nav>
      </footer>

      <AboutModal open={showAbout} onClose={() => setShowAbout(false)} />
    </div>
  );
}
