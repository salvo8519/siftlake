import { Moon, Sun } from 'lucide-react';
import { LoginPanel } from './login/LoginPanel';
import { EnterpriseBackdrop } from './login/shared';
import { useLogin } from './login/useLogin';

export function LoginView() {
  const vm = useLogin();
  const { setTheme, isIt, isDark } = vm;

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#f5f7fa] px-4 py-12 text-slate-900 dark:bg-[#0b1017] dark:text-slate-100">
      <EnterpriseBackdrop />

      {/* Whisper-quiet top-right Light/Dark toggle (no border, no version/language clutter) */}
      <button
        type="button"
        onClick={() => setTheme(isDark ? 'light' : 'dark')}
        title={isDark ? (isIt ? 'Tema chiaro' : 'Light theme') : isIt ? 'Tema scuro' : 'Dark theme'}
        aria-label={
          isDark
            ? isIt
              ? 'Passa al tema chiaro'
              : 'Switch to light theme'
            : isIt
              ? 'Passa al tema scuro'
              : 'Switch to dark theme'
        }
        className="fixed right-4 top-4 z-20 inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-white/10 dark:hover:text-slate-200"
      >
        {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      {/* Centered Enterprise Auth Column */}
      <LoginPanel vm={vm} />
    </div>
  );
}
