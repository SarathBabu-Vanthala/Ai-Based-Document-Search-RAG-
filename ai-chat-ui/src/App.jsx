import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api/client';
import ChatHeader from './components/ChatHeader';
import Composer from './components/Composer';
import ConfirmDialog from './components/ConfirmDialog';
import DocumentPreviewModal from './components/DocumentPreviewModal';
import MessageList from './components/MessageList';
import SettingsModal from './components/SettingsModal';
import Sidebar from './components/Sidebar';
import Toast from './components/Toast';

const CHATS_KEY = 'knowledgeai_chats_v2';
const TABS_KEY = 'knowledgeai_open_tabs_v2';
const ACTIVE_TAB_KEY = 'knowledgeai_active_tab_v2';
const FAV_KEY = 'knowledgeai_fav_ids_v2';
const SELECTED_DOCS_KEY = 'knowledgeai_selected_docs_v2';

function createEmptyChat(number = 1) {
  return {
    id: Date.now() + Math.floor(Math.random() * 1000),
    title: `Chat ${number}`,
    messages: [],
    createdAt: new Date().toISOString(),
  };
}

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota / restricted storage errors cleanly
  }
}

export default function App({
  userConfig,
  onUpdateConfig,
  darkMode,
  onToggleTheme,
  initialPrompt = '',
  onConsumeInitialPrompt,
  onGoHome,
}) {
  const [chats, setChats] = useState(() => {
    const saved = loadJson(CHATS_KEY, null);
    return Array.isArray(saved) && saved.length ? saved : [createEmptyChat(1)];
  });
  const [openTabIds, setOpenTabIds] = useState(() => {
    const saved = loadJson(TABS_KEY, null);
    const valid = Array.isArray(saved) ? saved.filter((id) => chats.some((c) => c.id === id)) : [];
    return valid.length ? valid : [chats[0].id];
  });
  const [activeTabId, setActiveTabId] = useState(() => {
    const saved = loadJson(ACTIVE_TAB_KEY, null);
    return saved ?? chats[0].id;
  });
  const [favouriteIds, setFavouriteIds] = useState(() => loadJson(FAV_KEY, []));
  const [selectedDocIds, setSelectedDocIds] = useState(() => loadJson(SELECTED_DOCS_KEY, []));

  const [documents, setDocuments] = useState([]);
  const [trashDocs, setTrashDocs] = useState([]);
  const [health, setHealth] = useState(null);
  const [starterQuestions, setStarterQuestions] = useState([]);

  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 768);
  const [input, setInput] = useState(() => initialPrompt || '');
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [speakingId, setSpeakingId] = useState(null);

  const [previewDoc, setPreviewDoc] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [confirmState, setConfirmState] = useState(null);
  const [toast, setToast] = useState(null);

  const [sessionId] = useState(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now())
  );

  const fileInputRef = useRef(null);
  const abortRef = useRef(null);
  const toastTimerRef = useRef(null);
  const typewriterTimerRef = useRef(null);

  const showToast = useCallback((opts) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(opts);
    toastTimerRef.current = setTimeout(() => setToast(null), opts.duration || 4500);
  }, []);

  // Persist client workspace state safely
  useEffect(() => {
    saveJson(CHATS_KEY, chats);
  }, [chats]);
  useEffect(() => {
    saveJson(TABS_KEY, openTabIds);
  }, [openTabIds]);
  useEffect(() => {
    saveJson(ACTIVE_TAB_KEY, activeTabId);
  }, [activeTabId]);
  useEffect(() => {
    saveJson(FAV_KEY, favouriteIds);
  }, [favouriteIds]);
  useEffect(() => {
    saveJson(SELECTED_DOCS_KEY, selectedDocIds);
  }, [selectedDocIds]);

  // Keep activeTabId valid
  useEffect(() => {
    if (!chats.some((c) => c.id === activeTabId)) {
      const next = chats[0]?.id;
      if (next) setActiveTabId(next);
    }
  }, [chats, activeTabId]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeTabId) || chats[0],
    [chats, activeTabId]
  );

  // Sync documents, trash, health, and starter questions from backend
  const refreshBackendState = useCallback(async () => {
    try {
      const [docsRes, trashRes, healthRes, sugRes] = await Promise.all([
        api.listDocuments(),
        api.listTrash(),
        api.health(),
        api.suggestions(),
      ]);
      setDocuments(Array.isArray(docsRes) ? docsRes : []);
      setTrashDocs(Array.isArray(trashRes) ? trashRes : []);
      setHealth(healthRes);
      setStarterQuestions(sugRes?.questions || []);

      // Drop stale selected IDs that no longer exist
      const validIds = new Set((docsRes || []).filter((d) => d.status === 'ready').map((d) => d.id));
      setSelectedDocIds((prev) => prev.filter((id) => validIds.has(id)));
    } catch (err) {
      console.error('Failed to reach backend:', err);
      setHealth(null);
    }
  }, []);

  useEffect(() => {
    refreshBackendState();
  }, [refreshBackendState]);

  useEffect(() => {
    if (initialPrompt) {
      onConsumeInitialPrompt?.();
    }
  }, [initialPrompt, onConsumeInitialPrompt]);

  // Poll real indexing progress whenever any document is queued or processing
  const hasProcessing = documents.some((d) => d.status === 'queued' || d.status === 'processing');
  useEffect(() => {
    if (!hasProcessing) return;
    const timer = setInterval(refreshBackendState, 1200);
    return () => clearInterval(timer);
  }, [hasProcessing, refreshBackendState]);

  // Stop speech synthesis & typing timers on unmount
  useEffect(() => {
    return () => {
      window.speechSynthesis?.cancel();
      abortRef.current?.abort();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (typewriterTimerRef.current) clearInterval(typewriterTimerRef.current);
    };
  }, []);

  const readyDocs = useMemo(() => documents.filter((d) => d.status === 'ready'), [documents]);
  const selectedDocNames = useMemo(
    () =>
      readyDocs
        .filter((d) => selectedDocIds.includes(d.id))
        .map((d) => d.filename || d.name),
    [readyDocs, selectedDocIds]
  );

  // ── Document Actions ──────────────────────────────────────────────────
  const maxUploadMb = health?.max_upload_mb || 25;

  const handleUploadFiles = async (files) => {
    const maxBytes = maxUploadMb * 1024 * 1024;
    const oversized = [];
    const allowed = [];

    for (const file of files) {
      if (file.size > maxBytes) {
        oversized.push(file);
      } else {
        allowed.push(file);
      }
    }

    if (oversized.length > 0 && allowed.length === 0) {
      const f = oversized[0];
      const sizeMb = (f.size / (1024 * 1024)).toFixed(1);
      showToast({
        type: 'error',
        duration: 6500,
        message: `"${f.name}" is ${sizeMb} MB — maximum allowed file size is ${maxUploadMb} MB.`,
      });
      return;
    }

    try {
      const res =
        allowed.length === 1
          ? { results: [await api.uploadFile(allowed[0])] }
          : await api.uploadBatch(allowed);
      const results = res.results || [];
      const queued = results.filter((r) => r.status === 'queued').length;
      const dups = results.filter((r) => r.duplicate).length;
      const errors = results.filter((r) => r.status === 'error');

      await refreshBackendState();

      if (oversized.length > 0) {
        const f = oversized[0];
        const sizeMb = (f.size / (1024 * 1024)).toFixed(1);
        showToast({
          type: 'info',
          duration: 6500,
          message: `Skipped "${f.name}" (${sizeMb} MB exceeds ${maxUploadMb} MB limit). Queued ${queued} valid file(s).`,
        });
      } else if (errors.length) {
        showToast({ type: 'error', message: errors[0].error || `Failed to upload ${errors[0].file}` });
      } else if (queued && dups) {
        showToast({ type: 'info', message: `Queued ${queued} file(s); skipped ${dups} duplicate(s).` });
      } else if (dups && !queued) {
        showToast({ type: 'info', message: `Skipped ${dups} duplicate document(s).` });
      } else {
        showToast({ type: 'success', message: `Uploading & indexing ${queued} document(s)...` });
      }
    } catch (err) {
      showToast({ type: 'error', message: err.message || 'Upload failed.' });
    }
  };

  const handleImportSamples = async () => {
    try {
      const res = await api.importSamples();
      await refreshBackendState();
      const count = res.imported?.length || 0;
      if (count > 0) {
        showToast({ type: 'success', message: `Imported ${count} sample document(s). Indexing now...` });
      } else {
        showToast({ type: 'info', message: 'Sample documents are already in your library.' });
      }
    } catch (err) {
      showToast({ type: 'error', message: err.message || 'Could not import sample documents.' });
    }
  };

  const handleDeleteDoc = async (doc) => {
    try {
      await api.deleteDocument(doc.id);
      setSelectedDocIds((prev) => prev.filter((id) => id !== doc.id));
      await refreshBackendState();
      showToast({
        type: 'info',
        message: `Moved "${doc.filename}" to Trash.`,
        actionLabel: 'Undo',
        showProgress: true,
        duration: 6000,
        onAction: async () => {
          try {
            await api.restoreDocument(doc.id);
            await refreshBackendState();
            showToast({ type: 'success', message: `Restored "${doc.filename}".` });
          } catch (err) {
            showToast({ type: 'error', message: err.message || 'Restore failed.' });
          }
        },
      });
    } catch (err) {
      showToast({ type: 'error', message: err.message || 'Delete failed.' });
    }
  };

  const handleRestoreDoc = async (doc) => {
    try {
      await api.restoreDocument(doc.id);
      await refreshBackendState();
      showToast({ type: 'success', message: `Restored "${doc.filename}" and re-indexed.` });
    } catch (err) {
      showToast({ type: 'error', message: err.message || 'Restore failed.' });
    }
  };

  const handlePermanentDeleteDoc = (doc) => {
    setConfirmState({
      title: 'Permanently delete document?',
      description: `"${doc.filename}" will be permanently removed from disk and cannot be recovered.`,
      confirmLabel: 'Delete Permanently',
      destructive: true,
      onConfirm: async () => {
        setConfirmState(null);
        try {
          await api.permanentDeleteTrash(doc.id);
          await refreshBackendState();
          showToast({ type: 'success', message: `Permanently deleted "${doc.filename}".` });
        } catch (err) {
          showToast({ type: 'error', message: err.message || 'Permanent delete failed.' });
        }
      },
    });
  };

  const handleRetryDoc = async (docId) => {
    try {
      await api.retryDocument(docId);
      await refreshBackendState();
      showToast({ type: 'info', message: 'Re-indexing started...' });
    } catch (err) {
      showToast({ type: 'error', message: err.message || 'Retry failed.' });
    }
  };

  const handleOpenPreviewByDocId = (docId, fallbackName) => {
    const found = documents.find((d) => d.id === docId || d.filename === fallbackName);
    if (found) setPreviewDoc(found);
  };

  // ── Chat Actions ──────────────────────────────────────────────────────
  const handleNewChat = () => {
    const next = createEmptyChat(chats.length + 1);
    setChats((prev) => [...prev, next]);
    setOpenTabIds((prev) => [...prev, next.id]);
    setActiveTabId(next.id);
  };

  const handleOpenChat = (id) => {
    if (!openTabIds.includes(id)) setOpenTabIds((prev) => [...prev, id]);
    setActiveTabId(id);
  };

  const handleRenameChat = (id, title) => {
    setChats((prev) => prev.map((c) => (c.id === id ? { ...c, title } : c)));
  };

  const handleRequestDeleteChat = (id) => {
    const target = chats.find((c) => c.id === id);
    if (!target) return;
    setConfirmState({
      title: 'Delete conversation?',
      description: `This will remove "${target.title}" and its message history.`,
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () => {
        setConfirmState(null);
        setFavouriteIds((prev) => prev.filter((fid) => fid !== id));
        setOpenTabIds((prev) => prev.filter((tid) => tid !== id));
        setChats((prev) => {
          const remaining = prev.filter((c) => c.id !== id);
          if (!remaining.length) {
            const fresh = createEmptyChat(1);
            setOpenTabIds([fresh.id]);
            setActiveTabId(fresh.id);
            return [fresh];
          }
          if (activeTabId === id) {
            setActiveTabId(remaining[0].id);
          }
          return remaining;
        });
      },
    });
  };

  const handleRequestClearChat = () => {
    if (!activeChat?.messages?.length) return;
    setConfirmState({
      title: 'Clear all messages?',
      description: `Messages inside "${activeChat.title}" will be cleared. Your uploaded documents remain untouched.`,
      confirmLabel: 'Clear Chat',
      destructive: false,
      onConfirm: () => {
        setConfirmState(null);
        setChats((prev) =>
          prev.map((c) => (c.id === activeChat.id ? { ...c, messages: [] } : c))
        );
      },
    });
  };

  const handleToggleFavourite = () => {
    if (!activeChat) return;
    setFavouriteIds((prev) =>
      prev.includes(activeChat.id)
        ? prev.filter((id) => id !== activeChat.id)
        : [...prev, activeChat.id]
    );
  };

  const handleShare = () => {
    if (!activeChat?.messages?.length) return;
    const text = activeChat.messages
      .map((m) => `${m.role === 'user' ? 'You' : 'KnowledgeAI'}: ${m.content}`)
      .join('\n\n');
    navigator.clipboard.writeText(text);
    showToast({ type: 'success', message: 'Conversation copied to clipboard.' });
  };

  const handleExport = async (format) => {
    if (!activeChat?.messages?.length) return;
    try {
      await api.exportConversation(format, activeChat.title, activeChat.messages);
      showToast({ type: 'success', message: `Exported conversation as ${format.toUpperCase()}.` });
    } catch (err) {
      showToast({ type: 'error', message: err.message || 'Export failed.' });
    }
  };

  // ── Messaging + Real SSE Streaming with Smooth Arriving Typewriter ────
  const stopGeneration = () => {
    abortRef.current?.abort();
    if (typewriterTimerRef.current) {
      clearInterval(typewriterTimerRef.current);
      typewriterTimerRef.current = null;
    }
    setLoading(false);
    setStreaming(false);
  };

  const runStreamForChat = async (targetChatId, promptText, historyPayload) => {
    const assistantMsgId = Date.now() + Math.random();
    const controller = new AbortController();
    abortRef.current = controller;

    if (typewriterTimerRef.current) {
      clearInterval(typewriterTimerRef.current);
      typewriterTimerRef.current = null;
    }

    setLoading(true);
    setStreaming(false);

    // Append empty assistant placeholder scoped cleanly to targetChatId
    setChats((prev) =>
      prev.map((c) =>
        c.id === targetChatId
          ? {
              ...c,
              messages: [
                ...c.messages,
                {
                  id: assistantMsgId,
                  role: 'assistant',
                  content: '',
                  sources: [],
                  createdAt: new Date().toISOString(),
                },
              ],
            }
          : c
      )
    );

    // Smooth word-by-word arriving queue driven by real incoming SSE deltas
    const state = { target: '', shown: 0, streamDone: false, errored: false };

    const flushSlice = (textSlice) => {
      setChats((prev) =>
        prev.map((c) =>
          c.id === targetChatId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId ? { ...m, content: textSlice } : m
                ),
              }
            : c
        )
      );
    };

    const ensureTypewriterRunning = () => {
      if (typewriterTimerRef.current) return;
      typewriterTimerRef.current = setInterval(() => {
        const pending = state.target.length - state.shown;
        if (pending > 0) {
          // Adaptive step: glide smoothly word-by-word without lagging on long answers
          let step;
          if (pending > 300) {
            step = Math.ceil(pending / 14);
          } else {
            const nextSpace = state.target.indexOf(' ', state.shown + 1);
            if (nextSpace !== -1 && nextSpace - state.shown <= 12) {
              step = nextSpace - state.shown + 1;
            } else {
              step = Math.min(pending, 4);
            }
          }
          state.shown = Math.min(state.target.length, state.shown + Math.max(1, step));
          flushSlice(state.target.slice(0, state.shown));
        } else if (state.streamDone || state.errored) {
          clearInterval(typewriterTimerRef.current);
          typewriterTimerRef.current = null;
          setLoading(false);
          setStreaming(false);
        }
      }, 24);
    };

    try {
      await api.streamChat(
        {
          message: promptText,
          history: historyPayload,
          docs: selectedDocIds.length ? selectedDocIds : null,
          config: { ...userConfig, session: `${sessionId}-${targetChatId}` },
        },
        {
          signal: controller.signal,
          onMeta: (meta) => {
            setStreaming(true);
            setChats((prev) =>
              prev.map((c) =>
                c.id === targetChatId
                  ? {
                      ...c,
                      messages: c.messages.map((m) =>
                        m.id === assistantMsgId
                          ? {
                              ...m,
                              confidence: meta.confidence,
                              grounded: meta.grounded,
                              sources: meta.sources || [],
                              follow_ups: meta.follow_ups || [],
                              mode: meta.mode,
                            }
                          : m
                      ),
                    }
                  : c
              )
            );
          },
          onDelta: (textChunk) => {
            setStreaming(true);
            state.target += textChunk;
            ensureTypewriterRunning();
          },
          onDone: () => {
            state.streamDone = true;
            if (!typewriterTimerRef.current && state.shown >= state.target.length) {
              setLoading(false);
              setStreaming(false);
            }
          },
        }
      );
      state.streamDone = true;
      if (!typewriterTimerRef.current && state.shown >= state.target.length) {
        setLoading(false);
        setStreaming(false);
      }
    } catch (err) {
      state.errored = true;
      if (typewriterTimerRef.current) {
        clearInterval(typewriterTimerRef.current);
        typewriterTimerRef.current = null;
      }
      if (err.name === 'AbortError') {
        showToast({ type: 'info', message: 'Generation stopped.' });
      } else {
        setChats((prev) =>
          prev.map((c) =>
            c.id === targetChatId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          content:
                            m.content ||
                            `Could not reach the backend server: ${err.message || 'Unknown error'}.`,
                          confidence: 'Low',
                          grounded: false,
                        }
                      : m
                  ),
                }
              : c
          )
        );
      }
      setLoading(false);
      setStreaming(false);
    } finally {
      abortRef.current = null;
    }
  };

  const handleSendMessage = async (overrideText) => {
    const text = (overrideText ?? input).trim();
    if (!text || !activeChat || loading || streaming) return;

    const targetChatId = activeChat.id;
    const isFirstUserMsg = !activeChat.messages.some((m) => m.role === 'user');
    const historyPayload = activeChat.messages.slice(-8).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const userMsg = {
      id: Date.now() + Math.random(),
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    setInput('');

    setChats((prev) =>
      prev.map((c) =>
        c.id === targetChatId
          ? {
              ...c,
              title: isFirstUserMsg && /^Chat \d+$/.test(c.title)
                ? text.slice(0, 32) + (text.length > 32 ? '…' : '')
                : c.title,
              messages: [...c.messages, userMsg],
            }
          : c
      )
    );

    await runStreamForChat(targetChatId, text, historyPayload);
  };

  const handleRegenerate = async () => {
    if (!activeChat || loading || streaming) return;
    const msgs = activeChat.messages;
    const lastUserIdx = [...msgs].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIdx === -1) return;
    const realUserIdx = msgs.length - 1 - lastUserIdx;
    const lastUserText = msgs[realUserIdx].content;
    const priorHistory = msgs.slice(0, realUserIdx).slice(-8).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setChats((prev) =>
      prev.map((c) =>
        c.id === activeChat.id
          ? { ...c, messages: c.messages.slice(0, realUserIdx + 1) }
          : c
      )
    );

    await runStreamForChat(activeChat.id, lastUserText, priorHistory);
  };

  const handleCopy = (text, id) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleSpeak = (text, id) => {
    if (!window.speechSynthesis) return;
    if (speakingId === id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const cleaned = text.replace(/[#*_`>[\]]/g, '');
    const utter = new SpeechSynthesisUtterance(cleaned);
    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => v.lang.includes('en-IN')) ||
      voices.find((v) => v.lang.includes('en-US'));
    if (preferred) utter.voice = preferred;
    utter.onend = () => setSpeakingId(null);
    utter.onerror = () => setSpeakingId(null);
    setSpeakingId(id);
    window.speechSynthesis.speak(utter);
  };

  return (
    <div className="sunset-wash flex h-screen w-full overflow-hidden bg-canvas text-ink">
      <Sidebar
        open={sidebarOpen}
        onCloseMobile={() => {
          if (window.innerWidth < 768) setSidebarOpen(false);
        }}
        documents={documents}
        selectedDocIds={selectedDocIds}
        onToggleSelectDoc={(id) =>
          setSelectedDocIds((prev) =>
            prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
          )
        }
        onSelectAllReady={() => setSelectedDocIds(readyDocs.map((d) => d.id))}
        onClearDocSelection={() => setSelectedDocIds([])}
        onUploadFiles={handleUploadFiles}
        fileInputRef={fileInputRef}
        hasSampleDocs={(health?.sample_docs_available?.length || 0) > 0}
        onImportSamples={handleImportSamples}
        onPreviewDoc={setPreviewDoc}
        onRetryDoc={handleRetryDoc}
        onDeleteDoc={handleDeleteDoc}
        chats={chats}
        activeTabId={activeChat?.id}
        onOpenChat={handleOpenChat}
        onNewChat={handleNewChat}
        onRequestDeleteChat={handleRequestDeleteChat}
        trashCount={trashDocs.length}
        maxUploadMb={maxUploadMb}
        onOpenSettings={() => setShowSettings(true)}
        onGoHome={onGoHome}
      />

      <main className="flex min-w-0 flex-1 flex-col bg-transparent">
        <ChatHeader
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((p) => !p)}
          chats={chats}
          openTabIds={openTabIds}
          activeTabId={activeChat?.id}
          onSelectTab={setActiveTabId}
          onNewChat={handleNewChat}
          onRenameChat={handleRenameChat}
          onRequestDeleteChat={handleRequestDeleteChat}
          onRequestClearChat={handleRequestClearChat}
          darkMode={darkMode}
          onToggleTheme={onToggleTheme}
          isFavourite={favouriteIds.includes(activeChat?.id)}
          onToggleFavourite={handleToggleFavourite}
          onShare={handleShare}
          onExport={handleExport}
          hasMessages={(activeChat?.messages?.length || 0) > 0}
        />

        <MessageList
          messages={activeChat?.messages || []}
          loading={loading}
          streaming={streaming}
          starterQuestions={starterQuestions}
          readyDocCount={readyDocs.length}
          hasSampleDocs={(health?.sample_docs_available?.length || 0) > 0}
          onImportSamples={handleImportSamples}
          onTriggerUpload={() => fileInputRef.current?.click()}
          onAskQuestion={(q) => handleSendMessage(q)}
          speakingId={speakingId}
          copiedId={copiedId}
          onCopy={handleCopy}
          onSpeak={handleSpeak}
          onEdit={(content) => setInput(content)}
          onRegenerate={handleRegenerate}
          onOpenPreviewByDoc={handleOpenPreviewByDocId}
        />

        <Composer
          value={input}
          onChange={setInput}
          onSend={() => handleSendMessage()}
          onStop={stopGeneration}
          busy={loading || streaming}
          selectedDocNames={selectedDocNames}
          totalReadyDocs={readyDocs.length}
          onClearSelection={() => setSelectedDocIds([])}
        />
      </main>

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />

      <SettingsModal
        open={showSettings}
        onClose={() => setShowSettings(false)}
        darkMode={darkMode}
        onToggleTheme={onToggleTheme}
        userConfig={userConfig}
        onUpdateConfig={onUpdateConfig}
        health={health}
        chats={chats}
        favouriteIds={favouriteIds}
        onOpenChat={handleOpenChat}
        onRemoveFavourite={(id) =>
          setFavouriteIds((prev) => prev.filter((fid) => fid !== id))
        }
        trashDocs={trashDocs}
        onRestoreDoc={handleRestoreDoc}
        onPermanentDeleteDoc={handlePermanentDeleteDoc}
      />

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title}
        description={confirmState?.description}
        confirmLabel={confirmState?.confirmLabel}
        destructive={confirmState?.destructive}
        onConfirm={confirmState?.onConfirm}
        onCancel={() => setConfirmState(null)}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
