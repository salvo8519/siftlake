import type { Router } from 'express';
import { DEFAULT_WORKSPACE_ID } from '../db/migrate.js';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import {
  ALL_PERMISSIONS,
  API_KEY_TIER_PRESETS,
  type ApiKeyRateLimitTier,
  type ApiKeyScope,
  DEFAULT_API_KEY_TIER,
  isValidRateLimitTier,
  MAX_API_KEY_DAILY_QUOTA,
  MAX_API_KEY_RATE_LIMIT,
  MIN_API_KEY_DAILY_QUOTA,
  MIN_API_KEY_RATE_LIMIT,
  type PermissionCode,
  toPublicApiKey,
  toPublicUser,
} from '../platform.js';
import type { RouteContext } from './context.js';

export function createAdminRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { authStore, requireConsoleAuth, auditFromCtx } = deps;

  router.get('/api/admin/roles', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('roles:manage') && !ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per consultare i ruoli.' });
      return;
    }
    res.json({
      roles: await authStore.listRoles(),
      availablePermissions: ALL_PERMISSIONS,
    });
  });

  router.post('/api/admin/roles', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Solo Admin Piattaforma puo creare nuovi ruoli.' });
      return;
    }
    const name = String(req.body?.name ?? '').trim();
    const code = String(req.body?.code ?? '')
      .trim()
      .toLowerCase();
    const description = String(req.body?.description ?? '').trim();
    const rawPerms = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
    const permissions = rawPerms.filter((p: unknown): p is PermissionCode =>
      ALL_PERMISSIONS.includes(p as PermissionCode),
    );
    if (!name || !code || !/^[a-z][a-z0-9_]{1,32}$/.test(code)) {
      res.status(400).json({ error: 'Nome e codice ruolo validi (es. data_analyst) sono obbligatori.' });
      return;
    }
    if (permissions.length === 0) {
      res.status(400).json({ error: 'Seleziona almeno un permesso per il ruolo.' });
      return;
    }
    try {
      const created = await authStore.createRole({ code, name, description, permissions });
      await auditFromCtx(ctx, 'role.created', 'role', created.id, {
        code: created.code,
        permissions: created.permissions,
      });
      res.status(201).json({ role: created });
    } catch {
      res.status(409).json({ error: 'Esiste gia un ruolo con questo codice.' });
    }
  });

  router.put('/api/admin/roles/:roleId', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Solo Admin Piattaforma puo modificare i ruoli.' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : undefined;
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : undefined;
    const permissions = Array.isArray(req.body?.permissions)
      ? req.body.permissions.filter((p: unknown): p is PermissionCode => ALL_PERMISSIONS.includes(p as PermissionCode))
      : undefined;
    const updated = await authStore.updateRole(req.params.roleId, { name, description, permissions });
    if (!updated) {
      res.status(404).json({ error: 'Ruolo non trovato.' });
      return;
    }
    await auditFromCtx(ctx, 'role.updated', 'role', updated.id, {
      code: updated.code,
      permissions: updated.permissions,
    });
    res.json({ role: updated });
  });

  router.delete('/api/admin/roles/:roleId', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Solo Admin Piattaforma puo eliminare i ruoli.' });
      return;
    }
    const result = await authStore.deleteRole(req.params.roleId);
    if (!result.ok) {
      res.status(result.status).json({ error: result.reason });
      return;
    }
    await auditFromCtx(ctx, 'role.deleted', 'role', req.params.roleId);
    res.json({ ok: true });
  });

  router.get('/api/admin/users', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('users:manage') && !ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per visualizzare gli utenti.' });
      return;
    }
    const users = await authStore.listUsers();
    res.json({ users: users.map(toPublicUser) });
  });

  router.post('/api/admin/users', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Serve il ruolo Admin Piattaforma o Admin Utenti per creare utenti.' });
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
    const roleCode = String(req.body?.roleCode ?? 'operator')
      .trim()
      .toLowerCase();
    const active = req.body?.active !== false;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !fullName || password.length < 8) {
      res.status(400).json({ error: 'Email valida, nome completo e password (min 8 caratteri) sono obbligatori.' });
      return;
    }
    const roleObj = await authStore.getRoleByCode(roleCode);
    if (!roleObj) {
      res.status(400).json({ error: `Ruolo '${roleCode}' non trovato.` });
      return;
    }
    const canAssignPlatformRole = ctx.permissions.includes('roles:manage');
    if (roleObj.permissions.includes('roles:manage') && !canAssignPlatformRole) {
      res.status(403).json({ error: 'Solo Admin Piattaforma puo assegnare ruoli con gestione piattaforma.' });
      return;
    }
    try {
      const user = await authStore.createUser({ username, email, fullName, password, roleCode, active });
      await auditFromCtx(ctx, 'user.created', 'user', user.id, { username: user.username, roleCode: user.roleCode });
      res.status(201).json({ user: toPublicUser(user) });
    } catch {
      res.status(409).json({ error: 'Esiste gia un utente registrato con questa email.' });
    }
  });

  router.put('/api/admin/users/:userId', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Serve il ruolo Admin Piattaforma o Admin Utenti per modificare utenti.' });
      return;
    }
    const target = await authStore.findUserById(req.params.userId);
    if (!target) {
      res.status(404).json({ error: 'Utente non trovato.' });
      return;
    }
    const isPlatformAdmin = ctx.permissions.includes('roles:manage');
    if (target.permissions.includes('roles:manage') && !isPlatformAdmin) {
      res.status(403).json({ error: 'Solo Admin Piattaforma puo modificare un account Admin Piattaforma.' });
      return;
    }
    const nextRoleCode = typeof req.body?.roleCode === 'string' ? req.body.roleCode.trim().toLowerCase() : undefined;
    if (nextRoleCode) {
      const nextRole = await authStore.getRoleByCode(nextRoleCode);
      if (!nextRole) {
        res.status(400).json({ error: `Ruolo '${nextRoleCode}' non valido.` });
        return;
      }
      if (nextRole.permissions.includes('roles:manage') && !isPlatformAdmin) {
        res.status(403).json({ error: 'Solo Admin Piattaforma puo promuovere un utente a Admin Piattaforma.' });
        return;
      }
    }
    const nextPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    if (nextPassword && nextPassword.length < 8) {
      res.status(400).json({ error: 'La nuova password deve contenere almeno 8 caratteri.' });
      return;
    }
    if (target.id === ctx.user.id && req.body?.active === false) {
      res.status(400).json({ error: 'Non puoi disattivare il tuo stesso account.' });
      return;
    }
    try {
      const updated = await authStore.updateUser(target.id, {
        username: typeof req.body?.username === 'string' ? req.body.username : undefined,
        email: typeof req.body?.email === 'string' ? req.body.email : undefined,
        fullName: typeof req.body?.fullName === 'string' ? req.body.fullName : undefined,
        roleCode: nextRoleCode,
        active: typeof req.body?.active === 'boolean' ? req.body.active : undefined,
        password: nextPassword || undefined,
      });
      await auditFromCtx(ctx, 'user.updated', 'user', target.id, {
        roleCode: updated?.roleCode,
        active: updated?.active,
      });
      res.json({ user: updated ? toPublicUser(updated) : null });
    } catch {
      res.status(409).json({ error: 'Email gia in uso da un altro utente.' });
    }
  });

  router.delete('/api/admin/users/:userId', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Serve il ruolo Admin Piattaforma o Admin Utenti per eliminare utenti.' });
      return;
    }
    const target = await authStore.findUserById(req.params.userId);
    if (!target) {
      res.status(404).json({ error: 'Utente non trovato.' });
      return;
    }
    if (target.id === ctx.user.id) {
      res.status(400).json({ error: 'Non puoi eliminare il tuo stesso account.' });
      return;
    }
    if (target.permissions.includes('roles:manage') && !ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Solo Admin Piattaforma puo eliminare un account Admin Piattaforma.' });
      return;
    }
    await authStore.deleteUser(target.id);
    await auditFromCtx(ctx, 'user.deleted', 'user', target.id, {
      username: target.username,
      email: target.email,
    });
    res.json({ ok: true });
  });

  router.get('/api/admin/api-keys', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const keys = (await authStore.listApiKeysForWorkspace()).map(toPublicApiKey);
    res.json({ tenantId: DEFAULT_WORKSPACE_ID, apiKeys: keys });
  });

  router.post('/api/admin/api-keys', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('apikeys:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per generare nuove API Key.' });
      return;
    }
    const name = String(req.body?.name ?? '').trim();
    if (!name || name.length > 64) {
      res.status(400).json({ error: 'Nome API Key obbligatorio (max 64 caratteri).' });
      return;
    }
    const validScopes: ApiKeyScope[] = ['results:read', 'runs:read', 'quarantine:read', 'pipeline:trigger'];
    const rawScopes = Array.isArray(req.body?.scopes) ? req.body.scopes : ['results:read', 'runs:read'];
    const scopes = rawScopes.filter((s: unknown): s is ApiKeyScope => validScopes.includes(s as ApiKeyScope));
    const rawDays = req.body?.expiresInDays;
    const expiresInDays =
      rawDays !== null &&
      rawDays !== undefined &&
      rawDays !== '' &&
      Number.isFinite(Number(rawDays)) &&
      Number(rawDays) > 0
        ? Math.floor(Number(rawDays))
        : null;

    const rawTier = req.body?.rateLimitTier;
    let rateLimitTier: ApiKeyRateLimitTier = DEFAULT_API_KEY_TIER;
    if (rawTier !== undefined && rawTier !== null && rawTier !== '') {
      if (!isValidRateLimitTier(rawTier)) {
        res.status(400).json({ error: "Tier non valido. Usa 'starter', 'pro' oppure 'enterprise'." });
        return;
      }
      rateLimitTier = rawTier;
    }

    const tierPreset = API_KEY_TIER_PRESETS[rateLimitTier];
    const rawRpm = req.body?.rateLimitPerMin;
    let rateLimitPerMin: number = tierPreset.rateLimitPerMin;
    if (rawRpm !== undefined && rawRpm !== null && rawRpm !== '') {
      const parsed = Number(rawRpm);
      if (!Number.isInteger(parsed) || parsed < MIN_API_KEY_RATE_LIMIT || parsed > MAX_API_KEY_RATE_LIMIT) {
        res.status(400).json({
          error: `Rate limit non valido: inserisci un intero tra ${MIN_API_KEY_RATE_LIMIT} e ${MAX_API_KEY_RATE_LIMIT} req/min.`,
        });
        return;
      }
      rateLimitPerMin = parsed;
    }

    const rawDaily = req.body?.dailyQuota;
    let dailyQuota: number = tierPreset.dailyQuota;
    if (rawDaily !== undefined && rawDaily !== null && rawDaily !== '') {
      const parsedDaily = Number(rawDaily);
      if (
        !Number.isInteger(parsedDaily) ||
        parsedDaily < MIN_API_KEY_DAILY_QUOTA ||
        parsedDaily > MAX_API_KEY_DAILY_QUOTA
      ) {
        res.status(400).json({
          error: `Quota giornaliera non valida: inserisci un intero tra ${MIN_API_KEY_DAILY_QUOTA} e ${MAX_API_KEY_DAILY_QUOTA}.`,
        });
        return;
      }
      dailyQuota = parsedDaily;
    }

    const { record, rawKey } = await authStore.createApiKey(
      name,
      scopes,
      ctx.user.email,
      expiresInDays,
      rateLimitPerMin,
      rateLimitTier,
      dailyQuota,
    );
    await auditFromCtx(ctx, 'apikey.created', 'api_key', record.id, {
      name: record.name,
      scopes: record.scopes,
      expiresAt: record.expiresAt,
      rateLimitTier: record.rateLimitTier,
      rateLimitPerMin: record.rateLimitPerMin,
      dailyQuota: record.dailyQuota,
    });
    res.status(201).json({
      apiKey: toPublicApiKey(record),
      plaintextKey: rawKey,
    });
  });

  router.patch('/api/admin/api-keys/:keyId', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('apikeys:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per configurare il rate limit delle API Key.' });
      return;
    }

    const patchOpts: {
      rateLimitTier?: ApiKeyRateLimitTier;
      rateLimitPerMin?: number;
      dailyQuota?: number;
    } = {};

    if (req.body?.rateLimitTier !== undefined) {
      if (!isValidRateLimitTier(req.body.rateLimitTier)) {
        res.status(400).json({ error: "Tier non valido. Usa 'starter', 'pro' oppure 'enterprise'." });
        return;
      }
      patchOpts.rateLimitTier = req.body.rateLimitTier;
    }

    if (req.body?.rateLimitPerMin !== undefined) {
      const parsed = Number(req.body.rateLimitPerMin);
      if (!Number.isInteger(parsed) || parsed < MIN_API_KEY_RATE_LIMIT || parsed > MAX_API_KEY_RATE_LIMIT) {
        res.status(400).json({
          error: `Rate limit non valido: inserisci un intero tra ${MIN_API_KEY_RATE_LIMIT} e ${MAX_API_KEY_RATE_LIMIT} req/min.`,
        });
        return;
      }
      patchOpts.rateLimitPerMin = parsed;
    }

    if (req.body?.dailyQuota !== undefined) {
      const parsedDaily = Number(req.body.dailyQuota);
      if (
        !Number.isInteger(parsedDaily) ||
        parsedDaily < MIN_API_KEY_DAILY_QUOTA ||
        parsedDaily > MAX_API_KEY_DAILY_QUOTA
      ) {
        res.status(400).json({
          error: `Quota giornaliera non valida: inserisci un intero tra ${MIN_API_KEY_DAILY_QUOTA} e ${MAX_API_KEY_DAILY_QUOTA}.`,
        });
        return;
      }
      patchOpts.dailyQuota = parsedDaily;
    }

    if (
      patchOpts.rateLimitTier === undefined &&
      patchOpts.rateLimitPerMin === undefined &&
      patchOpts.dailyQuota === undefined
    ) {
      res.status(400).json({ error: 'Specifica almeno rateLimitTier, rateLimitPerMin o dailyQuota.' });
      return;
    }

    const updated = await authStore.updateApiKeyRateLimit(req.params.keyId, patchOpts);
    if (!updated) {
      res.status(404).json({ error: 'API Key attiva non trovata.' });
      return;
    }

    await auditFromCtx(ctx, 'apikey.rate_limit_updated', 'api_key', updated.id, {
      name: updated.name,
      rateLimitTier: updated.rateLimitTier,
      rateLimitPerMin: updated.rateLimitPerMin,
      dailyQuota: updated.dailyQuota,
    });
    res.json({ apiKey: toPublicApiKey(updated) });
  });

  router.post('/api/admin/api-keys/:keyId/rotate', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('apikeys:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per ruotare le API Key.' });
      return;
    }
    const rotated = await authStore.rotateApiKey(req.params.keyId, ctx.user.email);
    if (!rotated) {
      res.status(404).json({ error: 'API Key attiva non trovata.' });
      return;
    }
    await auditFromCtx(ctx, 'apikey.rotated', 'api_key', rotated.record.id, {
      replacedKeyId: rotated.oldKeyId,
      name: rotated.record.name,
    });
    res.status(201).json({
      oldKeyId: rotated.oldKeyId,
      apiKey: toPublicApiKey(rotated.record),
      plaintextKey: rotated.rawKey,
    });
  });

  router.delete('/api/admin/api-keys/:keyId', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('apikeys:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per revocare API Key.' });
      return;
    }
    const ok = await authStore.revokeApiKey(req.params.keyId);
    if (!ok) {
      res.status(404).json({ error: 'API Key non trovata.' });
      return;
    }
    await auditFromCtx(ctx, 'apikey.revoked', 'api_key', req.params.keyId);
    res.json({ ok: true });
  });

  return router;
}
