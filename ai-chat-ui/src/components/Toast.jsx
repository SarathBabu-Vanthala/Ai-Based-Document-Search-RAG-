import { CheckCircle2, AlertCircle, Info, RotateCcw, X } from 'lucide-react';

export default function Toast({ toast, onDismiss }) {
  if (!toast) return null;

  const iconMap = {
    success: <CheckCircle2 size={16} className="shrink-0 text-emerald-500" />,
    error: <AlertCircle size={16} className="shrink-0 text-red-500" />,
    info: <Info size={16} className="shrink-0 text-accent" />,
  };

  return (
    <div
      className="fixed bottom-24 left-1/2 z-[1150] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 overflow-hidden rounded-2xl border border-line bg-elevated shadow-panel animate-fade-up"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3 px-4 py-3">
        {iconMap[toast.type] || iconMap.info}
        <span className="flex-1 text-sm font-medium text-ink">{toast.message}</span>
        {toast.actionLabel && toast.onAction && (
          <button
            onClick={toast.onAction}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent transition hover:bg-accent hover:text-white"
          >
            <RotateCcw size={12} />
            {toast.actionLabel}
          </button>
        )}
        <button
          onClick={onDismiss}
          className="shrink-0 rounded-lg p-1 text-ink-muted transition hover:bg-subtle hover:text-ink"
          aria-label="Dismiss notification"
        >
          <X size={14} />
        </button>
      </div>
      {toast.showProgress && (
        <div className="h-[3px] w-full bg-subtle">
          <div className="h-full bg-accent animate-delete-timer" />
        </div>
      )}
    </div>
  );
}
