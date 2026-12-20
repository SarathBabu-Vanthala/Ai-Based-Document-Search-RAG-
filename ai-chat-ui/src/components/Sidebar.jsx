import { useEffect, useState } from 'react';
import AboutModal from './AboutModal';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileText,
  Github,
  Home,
  Linkedin,
  Loader2,
  Mail,
  MessageSquare,
  MoreVertical,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';

function fileBadgeColor(type) {
  const t = (type || '').toUpperCase();
  if (t === 'PDF') return 'bg-red-500/10 text-red-600 dark:text-red-400';
  if (t === 'DOCX') return 'bg-blue-500/10 text-blue-600 dark:text-blue-400';
  if (t === 'PNG' || t === 'JPG' || t === 'JPEG') return 'bg-violet-500/10 text-violet-600 dark:text-violet-400';
  return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400';
}

export default function Sidebar({
  open,
  onCloseMobile,
  documents,
  selectedDocIds,
  onToggleSelectDoc,
  onSelectAllReady,
  onClearDocSelection,
  onUploadFiles,
  fileInputRef,
  hasSampleDocs,
  onImportSamples,
  onPreviewDoc,
  onRetryDoc,
  onDeleteDoc,
  chats,
  activeTabId,
  onOpenChat,
  onNewChat,
  onRequestDeleteChat,
  trashCount,
  maxUploadMb = 25,
  onOpenSettings,
  onGoHome,
}) {
  const [docSearch, setDocSearch] = useState('');
  const [chatSearch, setChatSearch] = useState('');
  const [activeDocMenu, setActiveDocMenu] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [showContact, setShowContact] = useState(false);
  const [showAbout, setShowAbout] = useState(false);

  useEffect(() => {
    const closeMenus = (e) => {
      if (!e.target.closest('.doc-menu-zone')) {
        setActiveDocMenu(null);
      }
      if (!e.target.closest('.contact-menu-zone')) {
        setShowContact(false);
      }
    };
    window.addEventListener('mousedown', closeMenus);
    return () => window.removeEventListener('mousedown', closeMenus);
  }, []);

  const readyDocs = documents.filter((d) => d.status === 'ready');
  const filteredDocs = documents.filter((d) =>
    (d.filename || d.name || '').toLowerCase().includes(docSearch.toLowerCase())
  );

  const filteredChats = chats.filter((c) => {
    const q = chatSearch.toLowerCase().trim();
    if (!q) return true;
    if ((c.title || '').toLowerCase().includes(q)) return true;
    return (c.messages || []).some((m) => (m.content || '').toLowerCase().includes(q));
  });

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) onUploadFiles(files);
  };

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[2px] md:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[290px] flex-col border-r border-line bg-surface transition-transform duration-200 ease-out md:relative md:z-20 ${
          open ? 'translate-x-0 md:flex' : '-translate-x-full md:hidden'
        }`}
      >
        {/* Brand header — clickable to view About, Features & Use Cases */}
        <div className="flex items-center justify-between border-b border-line px-4 py-3.5">
          <button
            type="button"
            onClick={() => setShowAbout(true)}
            className="group flex items-center gap-2.5 rounded-xl p-1 -m-1 text-left transition hover:bg-subtle/70"
            title="About KnowledgeAI, features & use cases"
            aria-label="About KnowledgeAI, features and use cases"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-white shadow-soft transition group-hover:scale-[1.04]">
              <Sparkles size={17} />
            </div>
            <div>
              <h1 className="font-display text-sm font-bold tracking-tight text-ink">
                Knowledge<span className="text-accent">AI</span>
              </h1>
              <p className="text-[11px] text-ink-muted">Document Intelligence</p>
            </div>
          </button>
          <button
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-subtle hover:text-ink md:hidden"
            aria-label="Close sidebar"
          >
            <X size={16} />
          </button>
        </div>

        {/* New Chat + Upload CTA */}
        <div className="space-y-2.5 px-3.5 pt-3.5">
          <button
            onClick={() => {
              onNewChat();
              onCloseMobile();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2.5 text-xs font-semibold text-ink transition hover:border-accent/40 hover:bg-accent-soft hover:text-accent"
          >
            <Plus size={15} />
            New Conversation
          </button>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`rounded-2xl border border-dashed p-3 text-center transition ${
              dragActive
                ? 'border-accent bg-accent-soft'
                : 'border-line-strong bg-canvas/70 hover:border-accent/50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.txt,.png,.jpg,.jpeg"
              hidden
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                if (files.length) onUploadFiles(files);
                e.target.value = '';
              }}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full flex-col items-center gap-1"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Upload size={15} />
              </div>
              <span className="text-xs font-semibold text-ink">
                Drop files or click to upload
              </span>
              <span className="text-[10px] text-ink-muted">
                PDF · DOCX · TXT · PNG · JPG · Max {maxUploadMb} MB
              </span>
            </button>
          </div>
        </div>

        {/* Scrollable Library & Conversations */}
        <div className="mt-3 flex-1 space-y-5 overflow-y-auto px-3.5 pb-4">
          {/* Documents section */}
          <section>
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Documents ({documents.length})
              </span>
              {readyDocs.length > 0 && (
                <button
                  onClick={selectedDocIds.length === readyDocs.length ? onClearDocSelection : onSelectAllReady}
                  className="text-[11px] font-medium text-accent hover:underline"
                >
                  {selectedDocIds.length === readyDocs.length ? 'Clear' : 'Select all'}
                </button>
              )}
            </div>

            {documents.length > 0 && (
              <div className="relative mb-2">
                <Search size={13} className="pointer-events-none absolute left-2.5 top-2.5 text-ink-muted" />
                <input
                  value={docSearch}
                  onChange={(e) => setDocSearch(e.target.value)}
                  placeholder="Filter documents..."
                  className="w-full rounded-xl border border-line bg-canvas py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-accent/50 focus:outline-none"
                />
              </div>
            )}

            {filteredDocs.length === 0 ? (
              <div className="rounded-xl border border-line bg-canvas/50 p-3 text-center text-xs text-ink-muted">
                <p>{documents.length === 0 ? 'No documents yet.' : 'No matching documents.'}</p>
                {documents.length === 0 && hasSampleDocs && (
                  <button
                    onClick={onImportSamples}
                    className="mt-2 font-semibold text-accent hover:underline"
                  >
                    Import 3 sample files
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                {filteredDocs.map((doc) => {
                  const selected = selectedDocIds.includes(doc.id);
                  const isProcessing = doc.status === 'queued' || doc.status === 'processing';
                  const isError = doc.status === 'error';
                  const ext = (doc.file_type || doc.filename?.split('.').pop() || 'FILE').toUpperCase();

                  return (
                    <div
                      key={doc.id}
                      className={`group relative rounded-xl border p-2 transition ${
                        selected
                          ? 'border-accent/40 bg-accent/5'
                          : 'border-line bg-canvas/50 hover:border-line-strong'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={doc.status !== 'ready'}
                          onChange={() => onToggleSelectDoc(doc.id)}
                          className="mt-1 h-3.5 w-3.5 shrink-0 cursor-pointer rounded accent-sky-500 disabled:opacity-40"
                          aria-label={`Select ${doc.filename}`}
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${fileBadgeColor(ext)}`}
                            >
                              {ext}
                            </span>
                            <button
                              onClick={() => onPreviewDoc(doc)}
                              className="truncate text-left text-xs font-medium text-ink hover:text-accent"
                              title={doc.filename}
                            >
                              {doc.filename}
                            </button>
                          </div>

                          <div className="mt-1 flex items-center gap-1.5 text-[10px] text-ink-muted">
                            {isProcessing ? (
                              <>
                                <Loader2 size={10} className="animate-spin text-accent" />
                                <span>Indexing ({doc.progress || 20}%)...</span>
                              </>
                            ) : isError ? (
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  doc.error_code === 'ocr_unavailable'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-red-500'
                                }`}
                                title={doc.error_code === 'ocr_unavailable' ? 'Image text extraction unavailable' : doc.error}
                              >
                                <AlertCircle size={10} />
                                {doc.error_code === 'ocr_unavailable' ? 'Retry needed' : 'Error'}
                              </span>
                            ) : (
                              <>
                                <CheckCircle2 size={10} className="text-ground" />
                                <span>
                                  {doc.page_count || 1}p · {doc.chunk_count || 0} chunks
                                </span>
                              </>
                            )}
                          </div>

                          {isProcessing && (
                            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-subtle">
                              <div
                                className="h-full bg-accent transition-all duration-300"
                                style={{ width: `${Math.max(15, doc.progress || 20)}%` }}
                              />
                            </div>
                          )}

                          {isError && doc.error && (
                            <div className="mt-1 flex items-center justify-between gap-2">
                              <p className="text-[10px] leading-snug text-ink-muted">
                                {doc.error_code === 'ocr_unavailable'
                                  ? 'Image reading is temporarily unavailable on the server.'
                                  : doc.error}
                              </p>
                              <button
                                onClick={() => onRetryDoc(doc.id)}
                                className="shrink-0 text-[10px] font-semibold text-accent hover:underline"
                              >
                                Retry
                              </button>
                            </div>
                          )}
                        </div>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveDocMenu(activeDocMenu === doc.id ? null : doc.id);
                          }}
                          className="doc-menu-zone shrink-0 rounded p-1 text-ink-muted opacity-70 transition hover:bg-subtle hover:text-ink hover:opacity-100"
                          aria-label={`Actions for ${doc.filename}`}
                        >
                          <MoreVertical size={13} />
                        </button>
                      </div>

                      {activeDocMenu === doc.id && (
                        <div
                          className="doc-menu-zone absolute right-2 top-9 z-40 w-36 overflow-hidden rounded-xl border border-line bg-elevated shadow-panel animate-fade-in"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {doc.status === 'ready' && (
                            <button
                              onClick={() => {
                                setActiveDocMenu(null);
                                onPreviewDoc(doc);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-secondary hover:bg-subtle hover:text-ink"
                            >
                              <Eye size={12} /> Preview
                            </button>
                          )}
                          {isError && (
                            <button
                              onClick={() => {
                                setActiveDocMenu(null);
                                onRetryDoc(doc.id);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-accent hover:bg-subtle"
                            >
                              <RefreshCw size={12} /> Retry
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setActiveDocMenu(null);
                              onDeleteDoc(doc);
                            }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-red-500 hover:bg-red-500/10"
                          >
                            <Trash2 size={12} /> Move to Trash
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Conversations section */}
          <section>
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Conversations ({chats.length})
              </span>
            </div>

            {chats.length > 2 && (
              <div className="relative mb-2">
                <Search size={13} className="pointer-events-none absolute left-2.5 top-2.5 text-ink-muted" />
                <input
                  value={chatSearch}
                  onChange={(e) => setChatSearch(e.target.value)}
                  placeholder="Search chats..."
                  className="w-full rounded-xl border border-line bg-canvas py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-accent/50 focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-1">
              {filteredChats.length === 0 ? (
                <p className="px-2 py-2 text-xs text-ink-muted">No conversations match your search.</p>
              ) : (
                filteredChats.map((chat) => {
                  const active = chat.id === activeTabId;
                  return (
                    <div
                      key={chat.id}
                      className={`group flex items-center gap-1 rounded-xl px-2 py-1.5 transition ${
                        active ? 'bg-accent-soft text-accent' : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                      }`}
                    >
                      <button
                        onClick={() => {
                          onOpenChat(chat.id);
                          onCloseMobile();
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-medium"
                      >
                        <MessageSquare size={13} className="shrink-0 opacity-70" />
                        <span className="truncate">{chat.title}</span>
                      </button>
                      <button
                        onClick={() => onRequestDeleteChat(chat.id)}
                        className="rounded p-1 text-ink-muted opacity-0 transition hover:text-red-500 group-hover:opacity-100"
                        aria-label={`Delete ${chat.title}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>

        {/* Footer actions */}
        <div className="relative border-t border-line px-3 py-3">
          <div className="flex items-center gap-1.5">
            <button
              onClick={onOpenSettings}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs font-medium text-ink-secondary transition hover:border-line-strong hover:text-ink"
            >
              <Settings size={14} />
              <span>Settings</span>
              {trashCount > 0 && (
                <span className="rounded-full bg-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted">
                  {trashCount}
                </span>
              )}
            </button>

            <button
              onClick={onGoHome}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-canvas text-ink-secondary transition hover:border-line-strong hover:text-ink"
              aria-label="Home screen"
              title="Welcome screen"
            >
              <Home size={14} />
            </button>

            <button
              onClick={() => setShowContact((p) => !p)}
              className="contact-menu-zone inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-canvas text-ink-secondary transition hover:border-line-strong hover:text-ink"
              aria-label="Developer contact links"
              title="About & Contact"
            >
              <User size={14} />
            </button>
          </div>

          {showContact && (
            <div className="contact-menu-zone absolute bottom-full right-3 z-50 mb-2 w-48 space-y-1 rounded-2xl border border-line bg-elevated p-2 shadow-panel animate-fade-in">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                Connect
              </div>
              <a
                href="https://github.com/SarathBabu-Vanthala"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-ink-secondary transition hover:bg-subtle hover:text-ink"
              >
                <Github size={14} /> GitHub
              </a>
              <a
                href="https://www.linkedin.com/in/sarathbabu-vanthala-a754b0321/"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-ink-secondary transition hover:bg-subtle hover:text-ink"
              >
                <Linkedin size={14} /> LinkedIn
              </a>
              <a
                href="https://mail.google.com/mail/?view=cm&to=sarathbabuvanthala@gmail.com"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-ink-secondary transition hover:bg-subtle hover:text-ink"
              >
                <Mail size={14} /> Email
              </a>
            </div>
          )}
        </div>
      </aside>

      <AboutModal open={showAbout} onClose={() => setShowAbout(false)} />
    </>
  );
}
