import { AlertTriangle, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  inputLabel?: string;
  inputPlaceholder?: string;
  onConfirm: (noteValue?: string) => void;
  onClose: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  busy = false,
  inputLabel,
  inputPlaceholder,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open) {
      setNote('');
      return;
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
        onClick={() => {
          if (!busy) onClose();
        }}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md rounded-lg border border-[#dde3ec] bg-white shadow-xl dark:border-[#293545] dark:bg-[#161d26]">
        <div className="flex items-start justify-between gap-3 border-b border-[#dde3ec] px-5 py-4 dark:border-[#293545]">
          <div className="flex items-center gap-2.5">
            {tone === 'danger' && <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />}
            <h3
              id="confirm-modal-title"
              className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-[#1e2733] dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{description}</p>
          {inputLabel && (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{inputLabel}</span>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={inputPlaceholder}
                className="w-full rounded-md border border-[#dde3ec] bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-600 dark:border-[#293545] dark:bg-[#0f141a] dark:text-slate-100 dark:focus:border-blue-500"
              />
            </label>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#dde3ec] bg-[#eef2f6]/60 px-5 py-3 dark:border-[#293545] dark:bg-[#0f141a]/70">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-md border border-[#dde3ec] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#293545] dark:bg-[#1e2733] dark:text-slate-200 dark:hover:bg-[#253040]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(inputLabel ? note : undefined)}
            className={`rounded-md px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50 ${
              tone === 'danger'
                ? 'bg-red-600 hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500'
                : 'bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
