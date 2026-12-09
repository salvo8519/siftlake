import { Loader2 } from 'lucide-react';
import type React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'xs' | 'sm' | 'md';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
}

const BUTTON_VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white border border-transparent shadow-xs disabled:opacity-50',
  secondary:
    'bg-white dark:bg-[#1e2733] hover:bg-[#eef2f6] dark:hover:bg-[#253040] text-slate-700 dark:text-slate-200 border border-[#dde3ec] dark:border-[#293545] disabled:opacity-50',
  ghost:
    'bg-transparent hover:bg-[#eef2f6] dark:hover:bg-[#1e2733] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent disabled:opacity-50',
  danger:
    'bg-red-600 hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500 text-white border border-transparent disabled:opacity-50',
};

const BUTTON_SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'px-2 py-1 text-[11px] gap-1 rounded',
  sm: 'px-3 py-1.5 text-xs gap-1.5 rounded-md',
  md: 'px-3.5 py-2 text-xs gap-2 rounded-md',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'sm',
  loading = false,
  icon,
  children,
  disabled,
  className = '',
  type = 'button',
  ...rest
}) => {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-medium transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 ${BUTTON_VARIANT_CLASSES[variant]} ${BUTTON_SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {loading ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
      ) : (
        icon && <span className="shrink-0">{icon}</span>
      )}
      {children}
    </button>
  );
};

export interface FormFieldProps {
  label?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const FormField: React.FC<FormFieldProps> = ({ label, hint, error, required, children, className = '' }) => (
  <div className={`space-y-1 ${className}`}>
    {label && (
      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
        {label}
        {required && <span className="text-red-600 dark:text-red-400 ml-0.5">*</span>}
      </label>
    )}
    {children}
    {error ? (
      <p className="text-[11px] text-red-600 dark:text-red-400">{error}</p>
    ) : hint ? (
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{hint}</p>
    ) : null}
  </div>
);

const BASE_INPUT_CLASSES =
  'w-full px-3 py-1.5 text-xs rounded-md bg-white dark:bg-[#0f141a] border border-[#dde3ec] dark:border-[#293545] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 dark:focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:focus:ring-blue-500/20 disabled:opacity-60 disabled:bg-[#eef2f6] dark:disabled:bg-[#1e2733] transition-colors';

export const FormInput: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({ className = '', ...props }) => (
  <input className={`${BASE_INPUT_CLASSES} ${className}`} {...props} />
);

export const FormSelect: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({
  className = '',
  children,
  ...props
}) => (
  <select className={`${BASE_INPUT_CLASSES} ${className}`} {...props}>
    {children}
  </select>
);

export const FormTextarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({
  className = '',
  ...props
}) => <textarea className={`${BASE_INPUT_CLASSES} ${className}`} {...props} />;

export type StatusTone = 'default' | 'success' | 'warning' | 'danger' | 'accent' | 'muted';

export interface StatusTextProps {
  tone?: StatusTone;
  children: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}

const STATUS_TONE_CLASSES: Record<StatusTone, string> = {
  default: 'text-slate-700 dark:text-slate-200',
  success: 'text-emerald-700 dark:text-emerald-400',
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-red-700 dark:text-red-400',
  accent: 'text-blue-700 dark:text-blue-400',
  muted: 'text-slate-500 dark:text-slate-400',
};

export const StatusText: React.FC<StatusTextProps> = ({ tone = 'default', children, icon, className = '' }) => (
  <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${STATUS_TONE_CLASSES[tone]} ${className}`}>
    {icon && <span className="shrink-0">{icon}</span>}
    <span>{children}</span>
  </span>
);
