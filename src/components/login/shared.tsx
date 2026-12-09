export type LoginFieldKey =
  | 'usernameOrEmail'
  | 'fullName'
  | 'bootstrapUsername'
  | 'email'
  | 'password'
  | 'confirmPassword';

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const USERNAME_PATTERN = /^[a-zA-Z0-9._-]+$/;

export function EnterpriseBackdrop() {
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden select-none" aria-hidden="true">
      {/* Modern layered silk-slate ambient mesh — Light Mode */}
      <div
        className="absolute inset-0 dark:hidden"
        style={{
          background: [
            'radial-gradient(65% 55% at 15% 10%, rgba(37, 99, 235, 0.11) 0%, rgba(37, 99, 235, 0.03) 45%, transparent 75%)',
            'radial-gradient(60% 50% at 88% 85%, rgba(14, 116, 144, 0.08) 0%, rgba(59, 130, 246, 0.03) 45%, transparent 75%)',
            'radial-gradient(50% 45% at 80% 15%, rgba(99, 102, 241, 0.06) 0%, transparent 70%)',
            'linear-gradient(180deg, #f8fafd 0%, #f1f5fa 52%, #edf2f8 100%)',
          ].join(', '),
        }}
      />

      {/* Modern layered obsidian-sapphire ambient mesh — Dark Mode */}
      <div
        className="hidden dark:block absolute inset-0"
        style={{
          background: [
            'radial-gradient(65% 55% at 18% 12%, rgba(37, 99, 235, 0.18) 0%, rgba(30, 64, 175, 0.05) 48%, transparent 75%)',
            'radial-gradient(55% 50% at 85% 88%, rgba(14, 165, 233, 0.10) 0%, rgba(30, 58, 138, 0.04) 45%, transparent 75%)',
            'radial-gradient(45% 40% at 50% 0%, rgba(59, 130, 246, 0.12) 0%, transparent 65%)',
            'linear-gradient(180deg, #0b1017 0%, #0f151e 55%, #0c1118 100%)',
          ].join(', '),
        }}
      />

      {/* Architectural squares + precision intersection dots (quadrattoni e puntini) */}
      <svg
        className="absolute inset-0 h-full w-full text-slate-400 dark:text-slate-400"
        style={{
          maskImage: 'radial-gradient(ellipse 82% 76% at 50% 46%, #000 28%, transparent 92%)',
          WebkitMaskImage: 'radial-gradient(ellipse 82% 76% at 50% 46%, #000 28%, transparent 92%)',
        }}
      >
        <defs>
          <pattern id="udc-grid-squares-dots" width="56" height="56" patternUnits="userSpaceOnUse">
            {/* Crisp square tile border */}
            <path
              d="M 56 0 L 0 0 0 56"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              className="opacity-[0.22] dark:opacity-[0.11]"
            />
            {/* Precision dot at each square vertex */}
            <circle cx="0" cy="0" r="1.5" fill="currentColor" className="opacity-[0.42] dark:opacity-[0.24]" />
            <circle cx="56" cy="0" r="1.5" fill="currentColor" className="opacity-[0.42] dark:opacity-[0.24]" />
            <circle cx="0" cy="56" r="1.5" fill="currentColor" className="opacity-[0.42] dark:opacity-[0.24]" />
            <circle cx="56" cy="56" r="1.5" fill="currentColor" className="opacity-[0.42] dark:opacity-[0.24]" />
            {/* Subtle center micro-dot inside each square */}
            <circle cx="28" cy="28" r="1" fill="currentColor" className="opacity-[0.22] dark:opacity-[0.12]" />
          </pattern>

          {/* Subtle translucent highlighted square tiles snapped to the 56px grid */}
          <pattern id="udc-grid-accent-tiles" width="336" height="336" patternUnits="userSpaceOnUse">
            <rect
              x="56"
              y="56"
              width="56"
              height="56"
              fill="currentColor"
              className="opacity-[0.045] dark:opacity-[0.035]"
            />
            <rect
              x="224"
              y="112"
              width="56"
              height="56"
              fill="currentColor"
              className="opacity-[0.035] dark:opacity-[0.028]"
            />
            <rect
              x="112"
              y="224"
              width="56"
              height="56"
              fill="currentColor"
              className="opacity-[0.04] dark:opacity-[0.03]"
            />
            <rect
              x="280"
              y="280"
              width="56"
              height="56"
              fill="currentColor"
              className="opacity-[0.03] dark:opacity-[0.025]"
            />
          </pattern>
        </defs>

        <rect
          width="100%"
          height="100%"
          fill="url(#udc-grid-accent-tiles)"
          className="text-blue-600 dark:text-blue-400"
        />
        <rect width="100%" height="100%" fill="url(#udc-grid-squares-dots)" />
      </svg>

      {/* Subtle top-edge sapphire highlight */}
      <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-blue-600/55 to-transparent dark:via-blue-500/65" />
    </div>
  );
}
