import { useId } from 'react';

interface BrandLogoProps {
  variant?: 'mark' | 'lockup';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const MARK_SIZE_CLASS: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'h-7 w-7',
  md: 'h-8 w-8',
  lg: 'h-9 w-9',
};

const WORDMARK_SIZE_CLASS: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'text-[15px]',
  md: 'text-[16px]',
  lg: 'text-[19px]',
};

export function BrandLogo({ variant = 'lockup', size = 'sm', className = '' }: BrandLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `sl-bg-${uid}`;
  const lakeId = `sl-lake-${uid}`;

  const mark = (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden={variant === 'lockup'}
      role={variant === 'mark' ? 'img' : undefined}
      aria-label={variant === 'mark' ? 'SiftLake' : undefined}
      className={`${MARK_SIZE_CLASS[size]} shrink-0 drop-shadow-[0_1px_3px_rgba(29,78,216,0.28)]`}
    >
      <defs>
        <linearGradient id={bgId} x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2563eb" />
          <stop offset="100%" stopColor="#1e3a8a" />
        </linearGradient>
        <linearGradient id={lakeId} x1="10" y1="22.5" x2="22" y2="22.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="100%" stopColor="#60a5fa" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="7.5" fill={`url(#${bgId})`} />
      <rect
        x="1.5"
        y="1.5"
        width="29"
        height="29"
        rx="7"
        stroke="#ffffff"
        strokeOpacity="0.18"
        strokeWidth="1"
      />
      {/* Top stratum: multi-source raw intake */}
      <rect x="6.5" y="8" width="19" height="3.2" rx="1.6" fill="#ffffff" />
      {/* Middle stratum: sift & schema validation gate */}
      <rect x="8.5" y="14.4" width="10.2" height="3.2" rx="1.6" fill="#bfdbfe" />
      <rect x="20.5" y="14.4" width="3" height="3.2" rx="1.5" fill="#93c5fd" fillOpacity="0.74" />
      {/* Bottom stratum: validated lake bed */}
      <rect x="10.5" y="20.8" width="11" height="3.4" rx="1.7" fill={`url(#${lakeId})`} />
    </svg>
  );

  if (variant === 'mark') {
    return <span className={`inline-flex items-center justify-center ${className}`}>{mark}</span>;
  }

  return (
    <span className={`inline-flex min-w-0 items-center gap-2.5 whitespace-nowrap ${className}`}>
      {mark}
      <span
        className={`truncate font-display font-bold tracking-[-0.025em] leading-none ${WORDMARK_SIZE_CLASS[size]}`}
      >
        <span className="text-slate-900 dark:text-slate-100">Sift</span>
        <span className="text-blue-700 dark:text-blue-400">Lake</span>
      </span>
    </span>
  );
}
