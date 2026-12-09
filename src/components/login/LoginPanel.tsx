import { AlertCircle, AtSign, Eye, EyeOff, KeyRound, Loader2, Lock, Mail, User } from 'lucide-react';
import { BrandLogo } from '../ui/BrandLogo';
import type { UseLoginModel } from './useLogin';

export function LoginPanel({ vm }: { vm: UseLoginModel }) {
  const {
    needsBootstrap,
    demoLoginEnabled,
    isIt,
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
    quickLoading,
    oidcStatus,
    ssoLoading,
    errorMsg,
    setErrorMsg,
    setHasSubmitted,
    fieldErrors,
    setFieldErrors,
    handleOidcPopupLogin,
    isBootstrapMode,
    syncFieldErrorAfterSubmit,
    handleSubmit,
    handleQuickDemo,
    getFieldShellClass,
    fieldInputClass,
    getFieldIconClass,
    renderFieldError,
    demoOptions,
  } = vm;
  return (
    <>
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
    </>
  );
}
