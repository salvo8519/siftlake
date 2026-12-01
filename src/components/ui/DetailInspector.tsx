import { ReactNode, useState } from 'react';
import { Check, Copy } from 'lucide-react';

function safeCopyText(text: string): void {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).catch(() => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // Ignore clipboard denial in restricted iframes
      }
    });
    return;
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  } catch {
    // Ignore clipboard denial
  }
}

interface DetailSectionProps {
  title: string;
  children: ReactNode;
  noDivider?: boolean;
}

export function DetailSection({ title, children, noDivider = false }: DetailSectionProps) {
  return (
    <section
      className={`space-y-3 ${
        noDivider ? '' : 'border-b border-[#dde3ec] dark:border-[#293545] pb-5'
      }`}
    >
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {title}
      </h3>
      {children}
    </section>
  );
}

interface DetailGridProps {
  children: ReactNode;
  columns?: 1 | 2;
}

export function DetailGrid({ children, columns = 2 }: DetailGridProps) {
  return (
    <dl
      className={`grid grid-cols-1 gap-x-5 gap-y-3.5 ${
        columns === 2 ? 'sm:grid-cols-2' : ''
      }`}
    >
      {children}
    </dl>
  );
}

interface DetailFieldProps {
  label: string;
  value?: ReactNode;
  mono?: boolean;
  fullWidth?: boolean;
  copyValue?: string;
  valueClassName?: string;
}

export function DetailField({
  label,
  value,
  mono = false,
  fullWidth = false,
  copyValue,
  valueClassName = '',
}: DetailFieldProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (!copyValue) return;
    safeCopyText(copyValue);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const isEmpty =
    value === undefined ||
    value === null ||
    (typeof value === 'string' && value.trim() === '');

  return (
    <div className={fullWidth ? 'sm:col-span-2 min-w-0' : 'min-w-0'}>
      <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="mt-1 flex items-start gap-1.5 min-w-0">
        <div
          className={`min-w-0 flex-1 break-words text-xs ${
            mono ? 'font-mono text-[11px]' : ''
          } ${
            isEmpty
              ? 'text-slate-400 dark:text-slate-500'
              : 'text-slate-900 dark:text-slate-100'
          } ${valueClassName}`}
        >
          {isEmpty ? '—' : value}
        </div>
        {copyValue && !isEmpty && (
          <button
            type="button"
            onClick={handleCopy}
            title="Copia"
            aria-label={`Copia ${label}`}
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-[#1e2733] dark:hover:text-slate-200"
          >
            {copied ? (
              <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
          </button>
        )}
      </dd>
    </div>
  );
}

interface DetailCodeBlockProps {
  label?: string;
  content: string;
  maxHeightClass?: string;
}

export function DetailCodeBlock({
  label,
  content,
  maxHeightClass = 'max-h-72',
}: DetailCodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    safeCopyText(content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        {label ? (
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {label}
          </span>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-[#1e2733] dark:hover:text-slate-200"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
              <span className="text-emerald-700 dark:text-emerald-400">Copiato</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copia</span>
            </>
          )}
        </button>
      </div>
      <pre
        className={`${maxHeightClass} overflow-auto rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a] p-3 font-mono text-[11px] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words`}
      >
        {content}
      </pre>
    </div>
  );
}

interface DetailStatusProps {
  tone: 'emerald' | 'amber' | 'red' | 'blue' | 'slate';
  label: string;
}

const DOT_MAP: Record<DetailStatusProps['tone'], string> = {
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-red-500',
  blue: 'bg-blue-500',
  slate: 'bg-slate-400 dark:bg-slate-500',
};

const TEXT_MAP: Record<DetailStatusProps['tone'], string> = {
  emerald: 'text-emerald-700 dark:text-emerald-400',
  amber: 'text-amber-700 dark:text-amber-400',
  red: 'text-red-700 dark:text-red-400',
  blue: 'text-blue-700 dark:text-blue-400',
  slate: 'text-slate-600 dark:text-slate-400',
};

export function DetailStatus({ tone, label }: DetailStatusProps) {
  return (
    <span className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold ${TEXT_MAP[tone]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${DOT_MAP[tone]}`} aria-hidden="true" />
      {label}
    </span>
  );
}
