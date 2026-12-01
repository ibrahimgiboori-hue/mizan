import { AlertTriangle, CheckCircle2, Undo2, X, XCircle } from 'lucide-react';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Language } from '../../types';

/**
 * App-wide feedback: floating toasts (optionally with an "Undo" action) and a
 * styled confirmation dialog that replaces the browser's window.confirm().
 */

type ToastType = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
  actionLabel?: string;
  onAction?: () => void;
}

export interface ConfirmOptions {
  title: string;
  message?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Optional middle button; when set, use choose() to know which one was pressed */
  secondaryLabel?: string;
}

export type ChoiceResult = 'primary' | 'secondary' | null;

interface FeedbackApi {
  toast: (
    message: string,
    opts?: { type?: ToastType; actionLabel?: string; onAction?: () => void; durationMs?: number }
  ) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  /** Three-way dialog: primary (confirm), secondary, or null (cancel/escape) */
  choose: (opts: ConfirmOptions & { secondaryLabel: string }) => Promise<ChoiceResult>;
}

const FeedbackContext = createContext<FeedbackApi>({
  toast: () => undefined,
  confirm: async () => false,
  choose: async () => null,
});

export function useFeedback(): FeedbackApi {
  return useContext(FeedbackContext);
}

export function FeedbackProvider({ lang, children }: { lang: Language; children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [dialog, setDialog] = useState<(ConfirmOptions & { resolve: (v: ChoiceResult) => void }) | null>(
    null
  );
  const idRef = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback<FeedbackApi['toast']>(
    (message, opts) => {
      const id = ++idRef.current;
      setToasts((prev) => [
        ...prev.slice(-2),
        { id, message, type: opts?.type ?? 'success', actionLabel: opts?.actionLabel, onAction: opts?.onAction },
      ]);
      const ms = opts?.durationMs ?? (opts?.onAction ? 8000 : 3500);
      window.setTimeout(() => dismiss(id), ms);
    },
    [dismiss]
  );

  const confirm = useCallback<FeedbackApi['confirm']>(
    (opts) =>
      new Promise<boolean>((resolve) =>
        setDialog({ ...opts, secondaryLabel: undefined, resolve: (v) => resolve(v === 'primary') })
      ),
    []
  );

  const choose = useCallback<FeedbackApi['choose']>(
    (opts) => new Promise<ChoiceResult>((resolve) => setDialog({ ...opts, resolve })),
    []
  );

  const close = (v: ChoiceResult) => {
    dialog?.resolve(v);
    setDialog(null);
  };

  return (
    <FeedbackContext.Provider value={{ toast, confirm, choose }}>
      {children}

      {/* Floating toasts — never push page content around */}
      <div
        className="no-print fixed z-[70] bottom-4 inset-x-0 flex flex-col items-center gap-2 px-4 pointer-events-none"
        aria-live="polite"
      >
        {toasts.map((t) => {
          const Icon = t.type === 'error' ? XCircle : t.type === 'info' ? AlertTriangle : CheckCircle2;
          return (
            <div
              key={t.id}
              className={`pointer-events-auto w-full max-w-md flex items-center gap-3 px-4 py-3 rounded-xl border shadow-lg text-sm toast-in ${
                t.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : t.type === 'info'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-slate-900 border-slate-800 text-slate-50'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="flex-1 min-w-0">{t.message}</span>
              {t.actionLabel && t.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    t.onAction?.();
                    dismiss(t.id);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-md bg-teal-600 text-white hover:bg-teal-500 shrink-0"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  {t.actionLabel}
                </button>
              )}
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="p-0.5 opacity-60 hover:opacity-100 shrink-0"
                aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>

      {dialog && <ConfirmDialog lang={lang} {...dialog} onClose={close} />}
    </FeedbackContext.Provider>
  );
}

function ConfirmDialog({
  lang,
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger,
  secondaryLabel,
  onClose,
}: ConfirmOptions & { lang: Language; onClose: (v: ChoiceResult) => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    (danger ? cancelRef : okRef).current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [danger, onClose]);

  return (
    <div
      className="no-print fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px] drawer-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose(null);
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden"
      >
        <div className="p-5 flex items-start gap-3">
          {danger && (
            <div className="w-9 h-9 rounded-full bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4 text-red-700" />
            </div>
          )}
          <div className="min-w-0 space-y-1.5">
            <h3 className="text-base font-bold text-slate-900">{title}</h3>
            {message && <div className="text-sm text-slate-600 leading-relaxed">{message}</div>}
          </div>
        </div>
        <div className="px-5 py-3.5 bg-slate-100/70 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2.5">
          <button
            ref={cancelRef}
            type="button"
            onClick={() => onClose(null)}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
          >
            {cancelLabel ?? (lang === 'ar' ? 'إلغاء' : 'Cancel')}
          </button>
          {secondaryLabel && (
            <button
              type="button"
              onClick={() => onClose('secondary')}
              className="px-4 py-2 text-sm font-semibold text-red-800 bg-white border border-red-300 hover:bg-red-50 rounded-lg"
            >
              {secondaryLabel}
            </button>
          )}
          <button
            ref={okRef}
            type="button"
            onClick={() => onClose('primary')}
            className={`px-5 py-2 text-sm font-semibold text-white rounded-lg ${
              danger ? 'bg-red-700 hover:bg-red-800' : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            {confirmLabel ?? (lang === 'ar' ? 'تأكيد' : 'Confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
