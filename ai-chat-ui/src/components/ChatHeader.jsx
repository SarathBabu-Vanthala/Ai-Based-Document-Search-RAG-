import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  Eraser,
  Menu,
  Moon,
  MoreVertical,
  Pencil,
  Plus,
  Share2,
  Star,
  Sun,
  Trash2,
  FileText,
  FileType2,
} from 'lucide-react';

export default function ChatHeader({
  sidebarOpen,
  onToggleSidebar,
  chats,
  openTabIds,
  activeTabId,
  onSelectTab,
  onNewChat,
  onRenameChat,
  onRequestDeleteChat,
  onRequestClearChat,
  darkMode,
  onToggleTheme,
  isFavourite,
  onToggleFavourite,
  onShare,
  onExport,
  hasMessages,
}) {
  const [menuTabId, setMenuTabId] = useState(null);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
  const [renamingId, setRenamingId] = useState(null);
  const [renameText, setRenameText] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef(null);

  useEffect(() => {
    const close = (e) => {
      if (exportRef.current && !exportRef.current.contains(e.target)) {
        setExportOpen(false);
      }
      if (!e.target.closest('.tab-menu-trigger') && !e.target.closest('.tab-menu-popover')) {
        setMenuTabId(null);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setMenuTabId(null);
        setExportOpen(false);
      }
    };
    const onResize = () => setMenuTabId(null);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const commitRename = (id) => {
    if (renameText.trim()) {
      onRenameChat(id, renameText.trim());
    }
    setRenamingId(null);
  };

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-line bg-surface/90 px-3 py-2.5 backdrop-blur-md sm:px-4">
      {/* Left: Menu button + tabs */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          onClick={onToggleSidebar}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-canvas text-ink-secondary transition hover:border-line-strong hover:text-ink"
          aria-label={sidebarOpen ? 'Collapse sidebar' : 'Open sidebar'}
        >
          <Menu size={17} />
        </button>

        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          {openTabIds.map((id) => {
            const chat = chats.find((c) => c.id === id);
            if (!chat) return null;
            const active = id === activeTabId;

            return (
              <div
                key={id}
                onClick={() => onSelectTab(id)}
                className={`group relative flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-accent/30 bg-accent-soft text-accent'
                    : 'border-transparent bg-canvas/80 text-ink-secondary hover:border-line hover:text-ink'
                }`}
              >
                {renamingId === id ? (
                  <input
                    autoFocus
                    value={renameText}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setRenameText(e.target.value)}
                    onBlur={() => commitRename(id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename(id);
                      if (e.key === 'Escape') setRenamingId(null);
                    }}
                    className="w-24 rounded bg-surface px-1.5 py-0.5 text-xs text-ink outline-none ring-1 ring-accent"
                  />
                ) : (
                  <span className="max-w-[130px] truncate">{chat.title}</span>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (menuTabId === id) {
                      setMenuTabId(null);
                    } else {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const menuWidth = 144;
                      const clampedLeft = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
                      setMenuPos({ top: rect.bottom + 6, left: clampedLeft });
                      setMenuTabId(id);
                    }
                  }}
                  className="tab-menu-trigger rounded p-0.5 text-ink-muted opacity-70 transition hover:bg-surface hover:text-ink hover:opacity-100"
                  aria-label={`Options for ${chat.title}`}
                >
                  <MoreVertical size={12} />
                </button>

                {menuTabId === id &&
                  createPortal(
                    <div
                      className="tab-menu-popover fixed z-[1100] w-36 overflow-hidden rounded-xl border border-line bg-elevated shadow-panel animate-fade-in"
                      style={{ top: `${menuPos.top}px`, left: `${menuPos.left}px` }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        onClick={() => {
                          setRenamingId(id);
                          setRenameText(chat.title);
                          setMenuTabId(null);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-secondary transition hover:bg-subtle hover:text-ink"
                      >
                        <Pencil size={12} /> Rename
                      </button>
                      <button
                        onClick={() => {
                          setMenuTabId(null);
                          onRequestDeleteChat(id);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-red-500 transition hover:bg-red-500/10"
                      >
                        <Trash2 size={12} /> Delete
                      </button>
                    </div>,
                    document.body
                  )}
              </div>
            );
          })}

          <button
            onClick={onNewChat}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-dashed border-line text-ink-muted transition hover:border-accent hover:text-accent"
            aria-label="New chat tab"
            title="New chat"
          >
            <Plus size={14} />
          </button>
        </div>
      </div>

      {/* Right: Actions */}
      <div className="flex shrink-0 items-center gap-1">
        <button
          onClick={onToggleFavourite}
          className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border border-transparent transition hover:bg-subtle ${
            isFavourite ? 'text-amber-500' : 'text-ink-muted hover:text-ink'
          }`}
          aria-label={isFavourite ? 'Remove from favourites' : 'Add to favourites'}
          title={isFavourite ? 'Unstar conversation' : 'Star conversation'}
        >
          <Star size={16} fill={isFavourite ? 'currentColor' : 'none'} />
        </button>

        <button
          onClick={onShare}
          disabled={!hasMessages}
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-transparent text-ink-muted transition hover:bg-subtle hover:text-ink disabled:opacity-40"
          aria-label="Copy conversation"
          title="Copy conversation"
        >
          <Share2 size={16} />
        </button>

        <button
          onClick={onRequestClearChat}
          disabled={!hasMessages}
          className="hidden h-9 w-9 items-center justify-center rounded-xl border border-transparent text-ink-muted transition hover:bg-subtle hover:text-ink disabled:opacity-40 sm:inline-flex"
          aria-label="Clear conversation"
          title="Clear messages"
        >
          <Eraser size={16} />
        </button>

        {/* Export dropdown */}
        <div className="relative" ref={exportRef}>
          <button
            onClick={() => setExportOpen((p) => !p)}
            disabled={!hasMessages}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-canvas px-2.5 text-xs font-medium text-ink-secondary transition hover:border-line-strong hover:text-ink disabled:opacity-40"
            aria-label="Export conversation"
          >
            <Download size={14} />
            <span className="hidden md:inline">Export</span>
          </button>

          {exportOpen && (
            <div className="absolute right-0 top-full z-50 mt-1.5 w-44 overflow-hidden rounded-xl border border-line bg-elevated p-1 shadow-panel animate-fade-in">
              <button
                onClick={() => {
                  setExportOpen(false);
                  onExport('pdf');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-ink-secondary transition hover:bg-subtle hover:text-ink"
              >
                <FileText size={13} className="text-red-500" />
                Export as PDF
              </button>
              <button
                onClick={() => {
                  setExportOpen(false);
                  onExport('txt');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-ink-secondary transition hover:bg-subtle hover:text-ink"
              >
                <FileType2 size={13} className="text-accent" />
                Export as TXT
              </button>
            </div>
          )}
        </div>

        <button
          onClick={onToggleTheme}
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-canvas text-ink-secondary transition hover:border-line-strong hover:text-ink"
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {darkMode ? <Sun size={15} /> : <Moon size={15} />}
        </button>
      </div>
    </header>
  );
}
