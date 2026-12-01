import React from 'react';

export interface SectionCardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  noPadding?: boolean;
  overflowHidden?: boolean;
  className?: string;
  bodyClassName?: string;
}

export const SectionCard: React.FC<SectionCardProps> = ({
  title,
  subtitle,
  actions,
  children,
  noPadding = false,
  overflowHidden = false,
  className = '',
  bodyClassName = '',
}) => {
  const hasHeader = Boolean(title || subtitle || actions);

  return (
    <section
      className={`bg-white dark:bg-[#161d26] border border-[#dde3ec] dark:border-[#293545] rounded-lg ${
        overflowHidden ? 'overflow-hidden' : ''
      } ${className}`}
    >
      {hasHeader && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between px-4 py-3 border-b border-[#e9eef5] dark:border-[#1e2836]">
          <div className="min-w-0">
            {title && (
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {actions}
            </div>
          )}
        </div>
      )}
      <div className={`${noPadding ? '' : 'p-4'} ${bodyClassName}`}>
        {children}
      </div>
    </section>
  );
};
