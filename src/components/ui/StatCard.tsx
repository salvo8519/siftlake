import React from 'react';

export type StatTone = 'default' | 'success' | 'warning' | 'danger' | 'accent';

export interface StatCardProps {
  label: string;
  value: React.ReactNode;
  subValue?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: StatTone;
  onClick?: () => void;
  className?: string;
}

const VALUE_TONE_CLASSES: Record<StatTone, string> = {
  default: 'text-slate-900 dark:text-slate-100',
  success: 'text-emerald-700 dark:text-emerald-400',
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-red-700 dark:text-red-400',
  accent: 'text-blue-700 dark:text-blue-400',
};

const ICON_TONE_CLASSES: Record<StatTone, string> = {
  default: 'text-slate-400 dark:text-slate-500',
  success: 'text-emerald-600 dark:text-emerald-400',
  warning: 'text-amber-600 dark:text-amber-400',
  danger: 'text-red-600 dark:text-red-400',
  accent: 'text-blue-600 dark:text-blue-400',
};

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  subValue,
  icon,
  tone = 'default',
  onClick,
  className = '',
}) => {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left w-full bg-white dark:bg-[#161d26] border border-[#dde3ec] dark:border-[#293545] rounded-lg px-4 py-3.5 transition-colors ${
        onClick
          ? 'hover:border-blue-500/60 dark:hover:border-blue-400/60 hover:bg-[#fafbfd] dark:hover:bg-[#1b2430] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40'
          : ''
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400 truncate">
          {label}
        </span>
        {icon && <span className={`shrink-0 ${ICON_TONE_CLASSES[tone]}`}>{icon}</span>}
      </div>
      <div className={`mt-1.5 text-2xl font-semibold tracking-tight tabular-nums ${VALUE_TONE_CLASSES[tone]}`}>
        {value}
      </div>
      {subValue && (
        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
          {subValue}
        </div>
      )}
    </Tag>
  );
};
