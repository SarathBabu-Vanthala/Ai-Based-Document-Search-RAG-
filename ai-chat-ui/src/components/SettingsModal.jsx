import { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Moon,
  RotateCcw,
  Search,
  Star,
  Sun,
  Trash2,
  X,
  AlertCircle,
} from 'lucide-react';

export default function SettingsModal({
  open,
  onClose,
  darkMode,
  onToggleTheme,
  userConfig,
  onUpdateConfig,
  health,
  chats,
  favouriteIds,
  onOpenChat,
  onRemoveFavourite,
  trashDocs,
  onRestoreDoc,
  onPermanentDeleteDoc,
}) {
  const [tab, setTab] = useState('general');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const favChats = chats.filter((c) => favouriteIds.includes(c.id));
  const filteredChats = chats.filter((c) => {
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      (c.title || '').toLowerCase().includes(q) ||
      (c.messages || []).some((m) => (m.content || '').toLowerCase().includes(q))
    );
  });

  const tabs = [
    { id: 'general', label: 'Preferences' },
    { id: 'history', label: 'History' },
    { id: 'fav', label: `Starred (${favChats.length})` },
    { id: 'trash', label: `Trash (${trashDocs.length})` },
  ];

  return (
    <div
      className="fixed inset-0 z-[1150] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={onClose}
    >
      <div
        className="flex max-h-[84vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-panel animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 className="font-display text-lg font-semibold text-ink">Settings</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-muted transition hover:bg-subtle hover:text-ink"
            aria-label="Close settings"
          >
            <X size={17} />
          </button>
        </div>

        {/* Tab bar */}
        <div className="flex gap-1 overflow-x-auto border-b border-line px-4 py-2 no-scrollbar">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                tab === t.id
                  ? 'bg-accent-soft text-accent'
                  : 'text-ink-muted hover:bg-subtle hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {tab === 'general' && (
            <div className="space-y-6">
              {/* Theme */}
              <div className="flex items-center justify-between rounded-2xl border border-line bg-canvas p-4">
                <div>
                  <div className="text-sm font-semibold text-ink">Appearance</div>
                  <div className="text-xs text-ink-muted">
                    Switch between {darkMode ? 'obsidian dark' : 'crisp light'} theme
                  </div>
                </div>
                <button
                  onClick={onToggleTheme}
                  className="inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-line-strong"
                >
                  {darkMode ? <Sun size={14} /> : <Moon size={14} />}
                  {darkMode ? 'Light mode' : 'Dark mode'}
                </button>
              </div>

              {/* Response style */}
              <div>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Answer Style
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'concise', label: 'Concise', desc: 'Short bullets' },
                    { id: 'balanced', label: 'Balanced', desc: 'Structured' },
                    { id: 'detailed', label: 'Detailed', desc: 'In-depth' },
                  ].map((opt) => {
                    const active = (userConfig?.responseStyle || 'balanced') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        onClick={() => onUpdateConfig({ ...userConfig, responseStyle: opt.id })}
                        className={`rounded-2xl border p-3 text-left transition ${
                          active
                            ? 'border-accent bg-accent-soft'
                            : 'border-line bg-canvas hover:border-line-strong'
                        }`}
                      >
                        <div className="text-xs font-semibold text-ink">{opt.label}</div>
                        <div className="mt-0.5 text-[11px] text-ink-muted">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live system diagnostics */}
              <div className="rounded-2xl border border-line bg-canvas p-4">
                <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  <Activity size={13} className="text-ground" />
                  Backend &amp; RAG Engine Status
                </div>
                {health ? (
                  <div className="grid gap-2.5 text-xs sm:grid-cols-2">
                    <div className="flex items-center gap-2 rounded-xl border border-line bg-surface p-2.5">
                      <Cpu size={14} className="text-accent" />
                      <div className="min-w-0">
                        <div className="text-[10px] text-ink-muted">Embeddings</div>
                        <div className="truncate font-mono font-medium text-ink">
                          {health.index?.model_name || health.index?.provider}
                        </div>
                        <div className="text-[10px] text-ink-muted">
                          {health.index?.is_semantic_neural ? 'Neural ONNX (fastembed)' : 'Hybrid TF-IDF'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 rounded-xl border border-line bg-surface p-2.5">
                      {health.llm_configured ? (
                        <CheckCircle2 size={14} className="text-ground" />
                      ) : (
                        <AlertCircle size={14} className="text-amber-500" />
                      )}
                      <div className="min-w-0">
                        <div className="text-[10px] text-ink-muted">LLM Generation</div>
                        <div className="truncate font-medium text-ink">
                          {health.llm_configured
                            ? health.llm_model
                            : 'Retrieval Mode (no API key)'}
                        </div>
                        {health.llm_configured && (
                          <div className="text-[10px] capitalize text-ink-muted">
                            Provider: {health.llm_provider}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="rounded-xl border border-line bg-surface p-2.5">
                      <div className="text-[10px] text-ink-muted">Indexed Chunks</div>
                      <div className="font-mono font-semibold text-ink">
                        {health.index?.chunk_count ?? 0} chunks (dim {health.index?.vector_dim ?? 0})
                      </div>
                    </div>
                    <div className="rounded-xl border border-line bg-surface p-2.5">
                      <div className="text-[10px] text-ink-muted">Documents Ready</div>
                      <div className="font-mono font-semibold text-ink">
                        {health.documents_ready ?? 0} / {health.documents_total ?? 0}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-red-500">
                    Unable to reach backend health endpoint. Verify FastAPI is running.
                  </p>
                )}
              </div>
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-3">
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-2.5 text-ink-muted" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search conversation titles & messages..."
                  className="w-full rounded-xl border border-line bg-canvas py-2 pl-9 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-accent/50 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                {filteredChats.length === 0 ? (
                  <p className="py-8 text-center text-xs text-ink-muted">No matching conversations.</p>
                ) : (
                  filteredChats.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => {
                        onOpenChat(c.id);
                        onClose();
                      }}
                      className="flex w-full items-center justify-between rounded-xl border border-line bg-canvas p-3 text-left transition hover:border-accent/40 hover:bg-accent/5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-ink">{c.title}</div>
                        <div className="mt-0.5 text-[11px] text-ink-muted">
                          {c.messages?.length || 0} message(s)
                        </div>
                      </div>
                      <span className="text-[11px] font-medium text-accent">Open</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'fav' && (
            <div className="space-y-2">
              {favChats.length === 0 ? (
                <p className="py-8 text-center text-xs text-ink-muted">
                  Star any conversation from the header to keep it pinned here.
                </p>
              ) : (
                favChats.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas p-3"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Star size={14} className="shrink-0 text-amber-500" fill="currentColor" />
                      <span className="truncate text-xs font-semibold text-ink">{c.title}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        onClick={() => {
                          onOpenChat(c.id);
                          onClose();
                        }}
                        className="font-medium text-accent hover:underline"
                      >
                        Open
                      </button>
                      <button
                        onClick={() => onRemoveFavourite(c.id)}
                        className="text-ink-muted hover:text-red-500"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'trash' && (
            <div className="space-y-2">
              {trashDocs.length === 0 ? (
                <p className="py-8 text-center text-xs text-ink-muted">
                  Trash is empty. Deleted documents can be restored here before permanent removal.
                </p>
              ) : (
                trashDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas p-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-ink">{doc.filename}</div>
                      <div className="text-[10px] text-ink-muted">
                        {doc.file_type} · {doc.page_count || 0} page(s)
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        onClick={() => onRestoreDoc(doc)}
                        className="inline-flex items-center gap-1 rounded-lg bg-accent-soft px-2.5 py-1 text-[11px] font-semibold text-accent transition hover:bg-accent hover:text-white"
                      >
                        <RotateCcw size={11} /> Restore
                      </button>
                      <button
                        onClick={() => onPermanentDeleteDoc(doc)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-red-500 transition hover:bg-red-500/10"
                      >
                        <Trash2 size={11} /> Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
