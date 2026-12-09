import { AlertCircle } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { type DemoPersona, useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type { OidcStatusResponse } from '../../types/collector';
import { useTheme } from '../ui/ThemeContext';
import { EMAIL_PATTERN, type LoginFieldKey, USERNAME_PATTERN } from './shared';

export function useLogin() {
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

  return {
    needsBootstrap,
    demoLoginEnabled,
    bootstrapAdmin,
    login,
    demoLogin,
    refreshSession,
    locale,
    resolvedTheme,
    setTheme,
    isIt,
    isDark,
    mode,
    setMode,
    usernameOrEmail,
    setUsernameOrEmail,
    fullName,
    setFullName,
    bootstrapUsername,
    setBootstrapUsername,
    email,
    setEmail,
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    showPassword,
    setShowPassword,
    showConfirmPassword,
    setShowConfirmPassword,
    submitting,
    setSubmitting,
    quickLoading,
    setQuickLoading,
    oidcStatus,
    setOidcStatus,
    ssoLoading,
    setSsoLoading,
    errorMsg,
    setErrorMsg,
    hasSubmitted,
    setHasSubmitted,
    fieldErrors,
    setFieldErrors,
    handleOidcPopupLogin,
    isBootstrapMode,
    validateFields,
    syncFieldErrorAfterSubmit,
    handleSubmit,
    handleQuickDemo,
    getFieldShellClass,
    fieldInputClass,
    getFieldIconClass,
    renderFieldError,
    demoOptions,
  };
}

export type UseLoginModel = ReturnType<typeof useLogin>;
