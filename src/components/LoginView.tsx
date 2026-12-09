import { AlertCircle, AtSign, Eye, EyeOff, KeyRound, Loader2, Lock, Mail, Moon, Sun, User } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { type DemoPersona, useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import type { OidcStatusResponse } from '../types/collector';
import { BrandLogo } from './ui/BrandLogo';
import { useTheme } from './ui/ThemeContext';

type LoginFieldKey = 'usernameOrEmail' | 'fullName' | 'bootstrapUsername' | 'email' | 'password' | 'confirmPassword';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]+$/;

function EnterpriseBackdrop() {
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

export function LoginView() {
  const { needsBootstrap, demoLoginEnabled, bootstrapAdmin, login, demoLogin, refreshSession } = useAuth();
  const { locale } = useI18n();
  const { resolvedTheme, setTheme } = useTheme();
  const isIt = locale === 'it';
  const isDark = resolvedTheme === 'dark';

  const [mode, setMode] = useState<'login' | 'bootstrap'>('login');
  const [usernameOrEmail, setUsernameOrEmail] = useState<string>('');
  const [fullName, setFullName] = useState<string>('');
  const [bootstrapUsername, setBootstrapUsername] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [quickLoading, setQuickLoading] = useState<DemoPersona | null>(null);
  const [oidcStatus, setOidcStatus] = useState<OidcStatusResponse | null>(null);
  const [ssoLoading, setSsoLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasSubmitted, setHasSubmitted] = useState<boolean>(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<LoginFieldKey, string>>>({});

  useEffect(() => {
    let active = true;
    fetch('/api/auth/oidc/status', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setOidcStatus(data as OidcStatusResponse);
      })
      .catch(() => {});

    const onMessage = (event: MessageEvent) => {
      const payload = event.data as { type?: string; token?: string; error?: string } | null;
      if (!payload || typeof payload !== 'object') return;
      if (payload.type === 'UDC_OIDC_SUCCESS') {
        setSsoLoading(false);
        void refreshSession(typeof payload.token === 'string' ? payload.token : undefined);
      } else if (payload.type === 'UDC_OIDC_ERROR') {
        setSsoLoading(false);
        setErrorMsg(payload.error || (isIt ? 'Autenticazione SSO non riuscita.' : 'SSO authentication failed.'));
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      active = false;
      window.removeEventListener('message', onMessage);
    };
  }, [refreshSession, isIt]);

  const handleOidcPopupLogin = async () => {
    setErrorMsg(null);
    setSsoLoading(true);
    try {
      const res = await fetch('/api/auth/oidc/authorize?popup=1', { credentials: 'include' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) {
        setErrorMsg(body.error ?? (isIt ? 'Impossibile avviare il flusso SSO.' : 'Unable to start SSO flow.'));
        setSsoLoading(false);
        return;
      }
      const popup = window.open(String(body.url), 'udc_oidc_sso', 'width=540,height=680');
      if (!popup) {
        setErrorMsg(
          isIt
            ? 'Popup bloccato dal browser: consenti i popup per completare il login SSO.'
            : 'Browser blocked the popup: allow popups to complete SSO sign-in.',
        );
        setSsoLoading(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'OIDC error.');
      setSsoLoading(false);
    }
  };

  const isBootstrapMode = mode === 'bootstrap' && needsBootstrap;

  const validateFields = (values: {
    usernameOrEmail: string;
    fullName: string;
    bootstrapUsername: string;
    email: string;
    password: string;
    confirmPassword: string;
  }): Partial<Record<LoginFieldKey, string>> => {
    const errors: Partial<Record<LoginFieldKey, string>> = {};

    if (isBootstrapMode) {
      const cleanName = values.fullName.trim();
      const cleanUser = values.bootstrapUsername.trim();
      const cleanEmail = values.email.trim();

      if (!cleanName) {
        errors.fullName = isIt ? 'Inserisci il nome completo.' : 'Enter your full name.';
      } else if (cleanName.length < 2) {
        errors.fullName = isIt ? 'Il nome deve avere almeno 2 caratteri.' : 'Name must be at least 2 characters.';
      }

      if (!cleanUser) {
        errors.bootstrapUsername = isIt ? 'Inserisci uno username.' : 'Enter a username.';
      } else if (cleanUser.length < 3 || !USERNAME_PATTERN.test(cleanUser)) {
        errors.bootstrapUsername = isIt
          ? 'Usa almeno 3 caratteri (lettere, numeri, . _ -).'
          : 'Use at least 3 characters (letters, numbers, . _ -).';
      }

      if (!cleanEmail) {
        errors.email = isIt ? 'Inserisci un indirizzo email.' : 'Enter an email address.';
      } else if (!EMAIL_PATTERN.test(cleanEmail)) {
        errors.email = isIt ? 'Inserisci un indirizzo email valido.' : 'Enter a valid email address.';
      }

      if (!values.password) {
        errors.password = isIt ? 'Inserisci una password.' : 'Enter a password.';
      } else if (values.password.length < 8) {
        errors.password = isIt
          ? 'La password deve contenere almeno 8 caratteri.'
          : 'Password must be at least 8 characters.';
      }

      if (!values.confirmPassword) {
        errors.confirmPassword = isIt ? 'Conferma la password.' : 'Confirm your password.';
      } else if (values.password !== values.confirmPassword) {
        errors.confirmPassword = isIt ? 'Le password non coincidono.' : 'Passwords do not match.';
      }
    } else {
      const identifier = values.usernameOrEmail.trim();
      if (!identifier) {
        errors.usernameOrEmail = isIt ? 'Inserisci username o email aziendale.' : 'Enter your username or work email.';
      } else if (identifier.includes('@') && !EMAIL_PATTERN.test(identifier)) {
        errors.usernameOrEmail = isIt ? 'Inserisci un indirizzo email valido.' : 'Enter a valid email address.';
      } else if (!identifier.includes('@') && (identifier.length < 2 || /\s/.test(identifier))) {
        errors.usernameOrEmail = isIt
          ? 'Inserisci uno username valido senza spazi.'
          : 'Enter a valid username without spaces.';
      }

      if (!values.password) {
        errors.password = isIt ? 'Inserisci la password.' : 'Enter your password.';
      }
    }

    return errors;
  };

  const syncFieldErrorAfterSubmit = (
    field: LoginFieldKey,
    nextOverrides: Partial<{
      usernameOrEmail: string;
      fullName: string;
      bootstrapUsername: string;
      email: string;
      password: string;
      confirmPassword: string;
    }>,
  ) => {
    if (!hasSubmitted) return;
    const nextValues = {
      usernameOrEmail,
      fullName,
      bootstrapUsername,
      email,
      password,
      confirmPassword,
      ...nextOverrides,
    };
    const nextErrors = validateFields(nextValues);
    setFieldErrors((prev) => {
      const updated = { ...prev };
      if (nextErrors[field]) {
        updated[field] = nextErrors[field];
      } else {
        delete updated[field];
      }
      if (field === 'password' && isBootstrapMode) {
        if (nextErrors.confirmPassword) {
          updated.confirmPassword = nextErrors.confirmPassword;
        } else {
          delete updated.confirmPassword;
        }
      }
      return updated;
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setHasSubmitted(true);

    const validationErrors = validateFields({
      usernameOrEmail,
      fullName,
      bootstrapUsername,
      email,
      password,
      confirmPassword,
    });

    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      const focusOrder: Array<{ key: LoginFieldKey; id: string }> = isBootstrapMode
        ? [
            { key: 'fullName', id: 'auth-fullname' },
            { key: 'bootstrapUsername', id: 'auth-boot-username' },
            { key: 'email', id: 'auth-email' },
            { key: 'password', id: 'auth-password' },
            { key: 'confirmPassword', id: 'auth-confirm-password' },
          ]
        : [
            { key: 'usernameOrEmail', id: 'auth-username' },
            { key: 'password', id: 'auth-password' },
          ];
      const firstInvalid = focusOrder.find((item) => Boolean(validationErrors[item.key]));
      if (firstInvalid) {
        document.getElementById(firstInvalid.id)?.focus();
      }
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      if (isBootstrapMode) {
        const cleanEmail = email.trim();
        const derivedUsername =
          bootstrapUsername.trim() || cleanEmail.split('@')[0]?.replace(/[^a-zA-Z0-9._-]/g, '_') || 'platform_admin';
        await bootstrapAdmin({
          username: derivedUsername,
          email: cleanEmail,
          fullName: fullName.trim() || 'Platform Admin',
          password,
        });
      } else {
        await login(usernameOrEmail.trim(), password);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isIt ? 'Credenziali non valide.' : 'Invalid credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickDemo = async (persona: DemoPersona) => {
    setErrorMsg(null);
    setFieldErrors({});
    setHasSubmitted(false);
    setQuickLoading(persona);
    try {
      await demoLogin(persona);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isIt ? 'Accesso rapido non riuscito.' : 'Quick login failed.');
    } finally {
      setQuickLoading(null);
    }
  };

  const getFieldShellClass = (hasError: boolean) =>
    `group relative mt-1.5 flex h-10 items-center rounded-lg border transition-all duration-150 focus-within:ring-3 ${
      hasError
        ? 'border-red-400/90 bg-red-50/40 focus-within:border-red-500 focus-within:ring-red-500/15 dark:border-red-500/70 dark:bg-red-950/20 dark:focus-within:border-red-400 dark:focus-within:ring-red-500/20'
        : 'border-[#dde3ec] bg-white hover:border-slate-300 focus-within:border-blue-600 focus-within:ring-blue-600/12 dark:border-[#293545] dark:bg-[#0f141a] dark:hover:border-slate-600 dark:focus-within:border-blue-500 dark:focus-within:ring-blue-500/18'
    }`;

  const fieldInputClass =
    'h-full w-full bg-transparent pr-3 pl-9.5 text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500';

  const getFieldIconClass = (hasError: boolean) =>
    `pointer-events-none absolute left-3 h-4 w-4 transition-colors ${
      hasError
        ? 'text-red-500 dark:text-red-400'
        : 'text-slate-400 group-focus-within:text-blue-600 dark:text-slate-500 dark:group-focus-within:text-blue-400'
    }`;

  const renderFieldError = (id: string, message?: string) =>
    message ? (
      <p id={id} role="alert" className="mt-1.5 flex items-center gap-1.5 text-[11px] text-red-600 dark:text-red-400">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
        <span>{message}</span>
      </p>
    ) : null;

  const demoOptions: Array<{ persona: DemoPersona; label: string }> = [
    { persona: 'platform_admin', label: 'Admin' },
    { persona: 'user_admin', label: isIt ? 'Admin Utenti' : 'User Admin' },
    { persona: 'user', label: isIt ? 'Operatore' : 'Operator' },
  ];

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
      <main className="relative z-10 w-full max-w-[400px]">
        {/* Brand Lockup */}
        <div className="mb-7 flex items-center justify-center">
          <BrandLogo variant="lockup" size="lg" />
        </div>

        {/* Elevated Enterprise Card */}
        <div className="rounded-xl border border-[#dde3ec] bg-white/95 p-7 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_14px_34px_-10px_rgba(15,23,42,0.09)] backdrop-blur-sm dark:border-[#293545] dark:bg-[#161d26]/95 dark:shadow-[0_1px_2px_rgba(0,0,0,0.45),0_20px_44px_-12px_rgba(0,0,0,0.65)]">
          <h1 className="font-display text-[19px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {isBootstrapMode
              ? isIt
                ? 'Configurazione amministratore'
                : 'Administrator setup'
              : isIt
                ? 'Accedi'
                : 'Sign in'}
          </h1>

          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="mt-5 space-y-4">
            {isBootstrapMode ? (
              <>
                <div>
                  <label
                    htmlFor="auth-fullname"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    {isIt ? 'Nome completo' : 'Full name'}
                  </label>
                  <div className={getFieldShellClass(Boolean(fieldErrors.fullName))}>
                    <User className={getFieldIconClass(Boolean(fieldErrors.fullName))} />
                    <input
                      id="auth-fullname"
                      type="text"
                      autoComplete="name"
                      aria-invalid={Boolean(fieldErrors.fullName)}
                      aria-describedby={fieldErrors.fullName ? 'auth-fullname-error' : undefined}
                      placeholder={isIt ? 'Marco Rossi' : 'Alex Morgan'}
                      value={fullName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFullName(val);
                        syncFieldErrorAfterSubmit('fullName', { fullName: val });
                      }}
                      className={fieldInputClass}
                    />
                  </div>
                  {renderFieldError('auth-fullname-error', fieldErrors.fullName)}
                </div>

                <div>
                  <label
                    htmlFor="auth-boot-username"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Username
                  </label>
                  <div className={getFieldShellClass(Boolean(fieldErrors.bootstrapUsername))}>
                    <AtSign className={getFieldIconClass(Boolean(fieldErrors.bootstrapUsername))} />
                    <input
                      id="auth-boot-username"
                      type="text"
                      autoComplete="username"
                      aria-invalid={Boolean(fieldErrors.bootstrapUsername)}
                      aria-describedby={fieldErrors.bootstrapUsername ? 'auth-boot-username-error' : undefined}
                      placeholder="platform_admin"
                      value={bootstrapUsername}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBootstrapUsername(val);
                        syncFieldErrorAfterSubmit('bootstrapUsername', { bootstrapUsername: val });
                      }}
                      className={fieldInputClass}
                    />
                  </div>
                  {renderFieldError('auth-boot-username-error', fieldErrors.bootstrapUsername)}
                </div>

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Email
                  </label>
                  <div className={getFieldShellClass(Boolean(fieldErrors.email))}>
                    <Mail className={getFieldIconClass(Boolean(fieldErrors.email))} />
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
                      placeholder="admin@company.com"
                      value={email}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEmail(val);
                        syncFieldErrorAfterSubmit('email', { email: val });
                      }}
                      className={fieldInputClass}
                    />
                  </div>
                  {renderFieldError('auth-email-error', fieldErrors.email)}
                </div>
              </>
            ) : (
              <div>
                <label htmlFor="auth-username" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {isIt ? 'Username o email' : 'Username or email'}
                </label>
                <div className={getFieldShellClass(Boolean(fieldErrors.usernameOrEmail))}>
                  <User className={getFieldIconClass(Boolean(fieldErrors.usernameOrEmail))} />
                  <input
                    id="auth-username"
                    data-testid="login-username"
                    type="text"
                    autoComplete="username"
                    aria-invalid={Boolean(fieldErrors.usernameOrEmail)}
                    aria-describedby={fieldErrors.usernameOrEmail ? 'auth-username-error' : undefined}
                    placeholder={isIt ? 'nome@azienda.it' : 'name@company.com'}
                    value={usernameOrEmail}
                    onChange={(e) => {
                      const val = e.target.value;
                      setUsernameOrEmail(val);
                      syncFieldErrorAfterSubmit('usernameOrEmail', { usernameOrEmail: val });
                    }}
                    className={fieldInputClass}
                  />
                </div>
                {renderFieldError('auth-username-error', fieldErrors.usernameOrEmail)}
              </div>
            )}

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Password
              </label>
              <div className={getFieldShellClass(Boolean(fieldErrors.password))}>
                <Lock className={getFieldIconClass(Boolean(fieldErrors.password))} />
                <input
                  id="auth-password"
                  data-testid="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isBootstrapMode ? 'new-password' : 'current-password'}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'auth-password-error' : undefined}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPassword(val);
                    syncFieldErrorAfterSubmit('password', { password: val });
                  }}
                  className={`${fieldInputClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword
                      ? isIt
                        ? 'Nascondi password'
                        : 'Hide password'
                      : isIt
                        ? 'Mostra password'
                        : 'Show password'
                  }
                  aria-pressed={showPassword}
                  className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-[#1e2733] dark:hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {renderFieldError('auth-password-error', fieldErrors.password)}
            </div>

            {isBootstrapMode && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  {isIt ? 'Conferma password' : 'Confirm password'}
                </label>
                <div className={getFieldShellClass(Boolean(fieldErrors.confirmPassword))}>
                  <Lock className={getFieldIconClass(Boolean(fieldErrors.confirmPassword))} />
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    aria-invalid={Boolean(fieldErrors.confirmPassword)}
                    aria-describedby={fieldErrors.confirmPassword ? 'auth-confirm-password-error' : undefined}
                    placeholder="••••••••"
                    value={confirmPassword}
                    onChange={(e) => {
                      const val = e.target.value;
                      setConfirmPassword(val);
                      syncFieldErrorAfterSubmit('confirmPassword', { confirmPassword: val });
                    }}
                    className={`${fieldInputClass} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={
                      showConfirmPassword
                        ? isIt
                          ? 'Nascondi password'
                          : 'Hide password'
                        : isIt
                          ? 'Mostra password'
                          : 'Show password'
                    }
                    aria-pressed={showConfirmPassword}
                    className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-[#1e2733] dark:hover:text-slate-200"
                  >
                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {renderFieldError('auth-confirm-password-error', fieldErrors.confirmPassword)}
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              data-testid="login-submit"
              disabled={submitting || quickLoading !== null || ssoLoading}
              className="mt-1 inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-blue-800 disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {submitting
                  ? isIt
                    ? 'Accesso in corso...'
                    : 'Signing in...'
                  : isBootstrapMode
                    ? isIt
                      ? 'Crea account e accedi'
                      : 'Create account & sign in'
                    : isIt
                      ? 'Accedi'
                      : 'Sign in'}
              </span>
            </button>
          </form>

          {!isBootstrapMode && oidcStatus?.enabled && (
            <div className="mt-5 border-t border-[#e9eef5] pt-4 dark:border-[#1e2836]">
              <button
                type="button"
                disabled={submitting || ssoLoading}
                onClick={() => void handleOidcPopupLogin()}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-[#dde3ec] bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-60 dark:border-[#293545] dark:bg-[#1e2733] dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-[#253040]"
              >
                <KeyRound className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                <span>
                  {ssoLoading
                    ? isIt
                      ? 'Connessione SSO...'
                      : 'Connecting SSO...'
                    : `${isIt ? 'Continua con' : 'Continue with'} ${oidcStatus.displayName}`}
                </span>
              </button>
            </div>
          )}

          {needsBootstrap && (
            <div className="mt-4 border-t border-[#e9eef5] pt-4 text-center dark:border-[#1e2836]">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setFieldErrors({});
                  setHasSubmitted(false);
                  setMode(isBootstrapMode ? 'login' : 'bootstrap');
                }}
                className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
              >
                {isBootstrapMode
                  ? isIt
                    ? 'Torna al login'
                    : 'Back to sign in'
                  : isIt
                    ? 'Configura amministratore iniziale'
                    : 'Set up initial administrator'}
              </button>
            </div>
          )}
        </div>

        {/* Temporary Demo Quick-Access Strip (isolated below main card for clean future removal) */}
        {!isBootstrapMode && demoLoginEnabled && (
          <section className="mt-5" aria-label={isIt ? 'Accesso rapido demo' : 'Quick demo access'}>
            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-[#dde3ec] dark:bg-[#293545]" />
              <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {isIt ? 'Accesso demo' : 'Demo access'}
              </span>
              <div className="h-px flex-1 bg-[#dde3ec] dark:bg-[#293545]" />
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {demoOptions.map((item) => (
                <button
                  key={item.persona}
                  type="button"
                  data-testid={`login-demo-${item.persona}`}
                  disabled={submitting || quickLoading !== null}
                  onClick={() => void handleQuickDemo(item.persona)}
                  className="inline-flex h-9 items-center justify-center rounded-lg border border-[#dde3ec] bg-white/90 px-2.5 text-[11px] font-medium text-slate-600 shadow-2xs backdrop-blur-xs transition-colors hover:border-blue-400 hover:bg-white hover:text-slate-900 disabled:opacity-50 whitespace-nowrap dark:border-[#293545] dark:bg-[#161d26]/90 dark:text-slate-300 dark:hover:border-blue-500/60 dark:hover:bg-[#1e2733] dark:hover:text-slate-100"
                >
                  {quickLoading === item.persona ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : item.label}
                </button>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
