import crypto from 'crypto';
import type { Request, Response, Router } from 'express';
import { getDbHandle } from '../db/client.js';
import { DEFAULT_WORKSPACE_ID } from '../db/migrate.js';
import { resolveOidcCallbackUrl } from '../http/envelope.js';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import { oidcBroker } from '../oidc.js';
import { API_VERSION } from '../openapi.js';
import { clearSessionCookie, setSessionCookie, toPublicUser } from '../platform.js';
import { extractClientIp } from '../security.js';
import { webhookManager } from '../webhooks.js';
import type { RouteContext } from './context.js';

export function createAuthRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { authStore, tenantStore, authRateLimiter, requireConsoleAuth, auditFromCtx } = deps;

  router.get('/api/auth/bootstrap-status', async (_req, res) => {
    const [needsBootstrap, handle] = await Promise.all([authStore.needsBootstrap(), getDbHandle()]);
    res.json({
      needsBootstrap,
      demoLoginEnabled: authStore.isDemoLoginEnabled(),
      workspace: authStore.getWorkspaceInfo(),
      storageEngine: handle.driver,
      apiVersion: API_VERSION,
    });
  });

  router.post('/api/auth/bootstrap', authRateLimiter, async (req, res) => {
    if (!(await authStore.needsBootstrap())) {
      res.status(409).json({ error: 'Amministratore piattaforma gia configurato. Effettua il login.' });
      return;
    }
    const email = String(req.body?.email ?? '')
      .trim()
      .toLowerCase();
    const username = String(req.body?.username ?? '')
      .trim()
      .toLowerCase();
    const fullName = String(req.body?.fullName ?? '').trim();
    const password = String(req.body?.password ?? '');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Inserisci un indirizzo email valido.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'La password deve contenere almeno 8 caratteri.' });
      return;
    }
    const admin = await authStore.createAdminAccount(username, email, fullName || 'Admin Piattaforma', password);
    await tenantStore.ensureTenantSeeded(DEFAULT_WORKSPACE_ID);
    const { token } = await authStore.createSessionForRequest(admin.id, req);
    setSessionCookie(req, res, token);
    await authStore.recordAuditLog({
      actorId: admin.id,
      actorUsername: admin.username,
      actorRole: admin.roleCode,
      action: 'auth.bootstrap',
      resourceType: 'user',
      resourceId: admin.id,
      detail: { email: admin.email },
    });
    res.status(201).json({
      token,
      user: toPublicUser(admin),
      workspace: authStore.getWorkspaceInfo(),
    });
  });

  router.post('/api/auth/login', authRateLimiter, async (req, res) => {
    const identifier = String(req.body?.username ?? req.body?.email ?? '')
      .trim()
      .toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!identifier || !password) {
      res.status(400).json({ error: 'Inserisci username/email e password.' });
      return;
    }
    if (await authStore.needsBootstrap()) {
      res.status(409).json({
        error: 'Nessun utente registrato: usa i comandi rapidi demo oppure configura il primo Admin Piattaforma.',
      });
      return;
    }
    const user = await authStore.authenticatePassword(identifier, password);
    if (!user) {
      await authStore.recordAuditLog({
        actorId: 'anonymous',
        actorUsername: identifier.slice(0, 64),
        actorRole: 'anonymous',
        action: 'auth.login_failed',
        resourceType: 'session',
        resourceId: identifier.slice(0, 64),
        detail: { ip: extractClientIp(req) },
      });
      void webhookManager.dispatchEvent(DEFAULT_WORKSPACE_ID, 'security.auth_failed', {
        identifier: identifier.slice(0, 64),
        ip: extractClientIp(req),
      });
      res.status(401).json({ error: 'Username/email o password non validi.' });
      return;
    }
    await tenantStore.ensureTenantSeeded(DEFAULT_WORKSPACE_ID);
    const { token } = await authStore.createSessionForRequest(user.id, req);
    setSessionCookie(req, res, token);
    await authStore.recordAuditLog({
      actorId: user.id,
      actorUsername: user.username,
      actorRole: user.roleCode,
      action: 'auth.login',
      resourceType: 'session',
      resourceId: user.id,
      detail: { email: user.email },
    });
    res.json({
      token,
      user: toPublicUser(user),
      workspace: authStore.getWorkspaceInfo(),
    });
  });

  router.post('/api/auth/demo-login', authRateLimiter, async (req, res) => {
    if (!authStore.isDemoLoginEnabled()) {
      res.status(403).json({ error: 'Demo quick login is disabled in production mode.' });
      return;
    }
    const rawPersona = String(req.body?.persona ?? '');
    const persona =
      rawPersona === 'platform_admin' || rawPersona === 'super_admin'
        ? 'platform_admin'
        : rawPersona === 'user_admin'
          ? 'user_admin'
          : rawPersona === 'user'
            ? 'user'
            : null;
    if (!persona) {
      res.status(400).json({ error: "Persona non valida. Usa 'platform_admin', 'user_admin' oppure 'user'." });
      return;
    }
    const user = await authStore.ensureDemoPersonaUser(persona);
    await tenantStore.ensureTenantSeeded(DEFAULT_WORKSPACE_ID);
    const { token } = await authStore.createSessionForRequest(user.id, req);
    setSessionCookie(req, res, token);
    await authStore.recordAuditLog({
      actorId: user.id,
      actorUsername: user.username,
      actorRole: user.roleCode,
      action: 'auth.demo_login',
      resourceType: 'session',
      resourceId: user.id,
      detail: { persona },
    });
    res.json({
      token,
      user: toPublicUser(user),
      workspace: authStore.getWorkspaceInfo(),
    });
  });

  router.get('/api/auth/me', async (req, res) => {
    const session = await authStore.resolveSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Invalid or expired session' });
      return;
    }
    res.json({
      user: toPublicUser(session.user),
      workspace: authStore.getWorkspaceInfo(),
    });
  });

  router.post('/api/auth/logout', async (req, res) => {
    const session = await authStore.resolveSessionFromRequest(req);
    if (session) {
      await authStore.revokeToken(session.token);
      await authStore.recordAuditLog({
        actorId: session.user.id,
        actorUsername: session.user.username,
        actorRole: session.user.roleCode,
        action: 'auth.logout',
        resourceType: 'session',
        resourceId: session.user.id,
      });
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/api/auth/sessions', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    const scopeAll = req.query.scope === 'all' && ctx.permissions.includes('roles:manage');
    const sessions = await authStore.listActiveSessions(scopeAll ? null : ctx.user.id, ctx.sessionJti);
    res.json({ sessions, canViewAll: ctx.permissions.includes('roles:manage') });
  });

  router.post('/api/auth/sessions/revoke-others', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    const revokedCount = await authStore.revokeOtherSessions(ctx.user.id, ctx.sessionJti);
    await auditFromCtx(ctx, 'session.revoked_others', 'session', ctx.user.id, { revokedCount });
    res.json({ ok: true, revokedCount });
  });

  router.delete('/api/auth/sessions/:jti', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    const canManageAll = ctx.permissions.includes('roles:manage');
    const ok = await authStore.revokeSessionByJti(req.params.jti, ctx.user.id, canManageAll);
    if (!ok) {
      res.status(404).json({ error: 'Sessione non trovata o gia revocata.' });
      return;
    }
    await auditFromCtx(ctx, 'session.revoked', 'session', req.params.jti);
    res.json({ ok: true });
  });

  router.get('/api/auth/oidc/status', async (req, res) => {
    const cfg = await oidcBroker.getConfig(DEFAULT_WORKSPACE_ID);
    res.json({
      enabled: cfg.enabled && Boolean(cfg.issuerUrl) && Boolean(cfg.clientId),
      displayName: cfg.displayName,
      providerPreset: cfg.providerPreset,
      allowLocalFallback: cfg.allowLocalFallback,
      callbackUrl: resolveOidcCallbackUrl(req),
    });
  });

  router.get('/api/auth/oidc/authorize', async (req, res) => {
    const popupMode = String(req.query.popup ?? '1') !== '0';
    const customRedirect =
      typeof req.query.redirectUri === 'string' && /^https?:\/\//i.test(req.query.redirectUri)
        ? req.query.redirectUri
        : resolveOidcCallbackUrl(req);
    const out = await oidcBroker.buildAuthorizationUrl(DEFAULT_WORKSPACE_ID, customRedirect, popupMode);
    if (!out.ok) {
      res.status(400).json({ error: out.error });
      return;
    }
    res.json({ url: out.url, state: out.state, callbackUrl: customRedirect });
  });

  const handleOidcCallback = async (req: Request, res: Response) => {
    const code = String(req.query.code ?? '').trim();
    const state = String(req.query.state ?? '').trim();
    const errParam = String(req.query.error_description ?? req.query.error ?? '').trim();

    const renderPopupResult = (payload: Record<string, unknown>, isError: boolean) => {
      const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
      res
        .status(isError ? 401 : 200)
        .type('html')
        .send(`<!doctype html>
<html><head><meta charset="utf-8"><title>SSO Authentication</title></head>
<body style="font-family:system-ui,sans-serif;padding:24px;color:#0f172a;background:#f8fafc">
  <p>${isError ? 'Autenticazione SSO non riuscita.' : 'Autenticazione SSO completata. Chiusura finestra in corso...'}</p>
  <script>
    (function(){
      var data = ${safeJson};
      if (window.opener) {
        window.opener.postMessage(data, window.location.origin);
        window.close();
      } else if (!data.error) {
        window.location.href = '/';
      }
    })();
  </script>
</body></html>`);
    };

    if (errParam || !code || !state) {
      renderPopupResult(
        { type: 'UDC_OIDC_ERROR', error: errParam || 'Parametri code/state mancanti dal provider OIDC.' },
        true,
      );
      return;
    }

    const verified = await oidcBroker.exchangeCodeAndVerify(state, code);
    if (!verified.ok) {
      renderPopupResult({ type: 'UDC_OIDC_ERROR', error: verified.error }, true);
      return;
    }

    let user = await authStore.findUserByEmail(verified.email);
    if (!user) {
      user = await authStore.createUser({
        username: verified.username,
        email: verified.email,
        fullName: verified.fullName,
        password: crypto.randomBytes(24).toString('hex'),
        roleCode: verified.roleCode,
        active: true,
      });
    } else if (user.roleCode !== verified.roleCode) {
      const updated = await authStore.updateUser(user.id, { roleCode: verified.roleCode, fullName: verified.fullName });
      if (updated) user = updated;
    }

    const session = await authStore.createSessionForRequest(user.id, req);
    setSessionCookie(req, res, session.token);
    await authStore.recordAuditLog({
      tenantId: verified.tenantId,
      actorId: user.id,
      actorUsername: user.username,
      actorRole: user.roleCode,
      action: 'auth.oidc_login',
      resourceType: 'session',
      resourceId: session.jti,
      detail: { email: verified.email, matchedGroup: verified.matchedGroup, roleCode: verified.roleCode },
    });

    if (req.headers.accept?.includes('application/json')) {
      res.json({ ok: true, token: session.token, user: toPublicUser(user), matchedGroup: verified.matchedGroup });
      return;
    }
    renderPopupResult(
      {
        type: 'UDC_OIDC_SUCCESS',
        token: session.token,
        user: toPublicUser(user),
        matchedGroup: verified.matchedGroup,
      },
      false,
    );
  };

  router.get(['/api/auth/oidc/callback', '/api/auth/oidc/callback/'], handleOidcCallback);

  return router;
}
