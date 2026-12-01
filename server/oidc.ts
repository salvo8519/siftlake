import crypto from 'crypto';
import { getConsoleDb } from './db.js';
import { decryptSecret, maskSecretForUi, resolveSecretUpdate } from './crypto.js';

export type OidcProviderPreset = 'keycloak' | 'entra_id' | 'generic_oidc';

export interface OidcConfig {
  enabled: boolean;
  providerPreset: OidcProviderPreset;
  displayName: string;
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  groupClaim: string;
  roleMapping: Record<string, string>; // e.g. { "udc-admins": "platform_admin", "udc-operators": "operator" }
  allowLocalFallback: boolean;
}

export interface OidcDiscoveryDoc {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  userinfo_endpoint?: string;
}

interface PendingOidcState {
  tenantId: string;
  codeVerifier: string;
  nonce: string;
  redirectUri: string;
  popupMode: boolean;
  createdAt: number;
}

export function defaultOidcConfig(): OidcConfig {
  return {
    enabled: false,
    providerPreset: 'keycloak',
    displayName: 'SSO Aziendale (Keycloak / Entra ID)',
    issuerUrl: process.env.OIDC_ISSUER_URL?.trim() || '',
    clientId: process.env.OIDC_CLIENT_ID?.trim() || '',
    clientSecret: '',
    scopes: 'openid profile email groups',
    groupClaim: 'groups',
    roleMapping: {
      'udc-admins': 'platform_admin',
      'udc-user-admins': 'user_admin',
      'udc-operators': 'operator',
      'udc-viewers': 'viewer',
    },
    allowLocalFallback: true,
  };
}

function base64UrlDecode(segment: string): Buffer {
  return Buffer.from(segment, 'base64url');
}

export function generatePkceChallenge(verifier: string): string {
  return crypto.createHash('sha256').update(verifier, 'ascii').digest('base64url');
}

export function mapOidcGroupsToRole(
  claims: Record<string, unknown>,
  groupClaim: string,
  roleMapping: Record<string, string>,
): { matched: boolean; roleCode: string | null; matchedGroup: string | null } {
  const rawClaim = claims[groupClaim] ?? claims.roles ?? claims.groups ?? [];
  const groups: string[] = Array.isArray(rawClaim)
    ? rawClaim.map((g) => String(g).trim())
    : typeof rawClaim === 'string'
      ? rawClaim.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean)
      : [];

  // Highest privilege order if user belongs to multiple mapped groups
  const priority = ['platform_admin', 'user_admin', 'operator', 'viewer'];
  const candidates: Array<{ role: string; group: string }> = [];

  for (const grp of groups) {
    const normalizedGrp = grp.replace(/^\//, '');
    const mapped = roleMapping[grp] ?? roleMapping[normalizedGrp];
    if (mapped) {
      candidates.push({ role: mapped, group: grp });
    }
  }

  if (candidates.length === 0) {
    return { matched: false, roleCode: null, matchedGroup: null };
  }

  candidates.sort((a, b) => {
    const ia = priority.indexOf(a.role);
    const ib = priority.indexOf(b.role);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  return { matched: true, roleCode: candidates[0].role, matchedGroup: candidates[0].group };
}

/**
 * Cryptographic JWKS verification of an OIDC ID token (RS256 / ES256) using Node built-in crypto.
 */
export function verifyJwtWithJwks(
  idToken: string,
  jwks: { keys?: Array<Record<string, unknown>> },
  expected: { issuer: string; audience: string; nonce?: string },
): { ok: true; claims: Record<string, unknown> } | { ok: false; error: string } {
  const parts = idToken.split('.');
  if (parts.length !== 3) return { ok: false, error: 'ID token JWT malformato.' };

  let header: { alg?: string; kid?: string };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8'));
    claims = JSON.parse(base64UrlDecode(parts[1]).toString('utf8'));
  } catch {
    return { ok: false, error: 'Impossibile decodificare header o payload JWT.' };
  }

  const alg = header.alg || '';
  if (alg !== 'RS256' && alg !== 'ES256') {
    return { ok: false, error: `Algoritmo JWT '${alg}' non supportato (ammessi RS256, ES256).` };
  }

  const keys = Array.isArray(jwks.keys) ? jwks.keys : [];
  const jwk =
    (header.kid ? keys.find((k) => k.kid === header.kid) : undefined) ??
    keys.find((k) => (alg === 'RS256' ? k.kty === 'RSA' : k.kty === 'EC'));

  if (!jwk) {
    return { ok: false, error: `Chiave pubblica JWKS non trovata (kid=${header.kid ?? 'n/a'}).` };
  }

  try {
    const pubKey = crypto.createPublicKey({ key: jwk as unknown as crypto.JsonWebKey, format: 'jwk' });
    const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'ascii');
    const signature = base64UrlDecode(parts[2]);
    const validSig =
      alg === 'RS256'
        ? crypto.verify('RSA-SHA256', signingInput, pubKey, signature)
        : crypto.verify('SHA256', signingInput, { key: pubKey, dsaEncoding: 'ieee-p1363' }, signature);
    if (!validSig) {
      return { ok: false, error: 'Firma crittografica JWKS dell ID token non valida.' };
    }
  } catch (err) {
    return { ok: false, error: `Errore verifica firma JWKS: ${err instanceof Error ? err.message : String(err)}` };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof claims.exp === 'number' && claims.exp < nowSec - 30) {
    return { ok: false, error: 'ID token OIDC scaduto.' };
  }
  const normalizedExpectedIss = expected.issuer.replace(/\/+$/, '');
  const normalizedClaimIss = String(claims.iss ?? '').replace(/\/+$/, '');
  if (normalizedClaimIss !== normalizedExpectedIss) {
    return { ok: false, error: `Issuer mismatch: atteso '${normalizedExpectedIss}', ricevuto '${normalizedClaimIss}'.` };
  }
  const aud = claims.aud;
  const audOk = Array.isArray(aud) ? aud.includes(expected.audience) : aud === expected.audience;
  if (!audOk) {
    return { ok: false, error: `Audience mismatch sull ID token (atteso '${expected.audience}').` };
  }
  if (expected.nonce && claims.nonce !== expected.nonce) {
    return { ok: false, error: 'Nonce OIDC non corrispondente (possibile replay attack).' };
  }

  return { ok: true, claims };
}

class EnterpriseOidcBroker {
  private pendingStates = new Map<string, PendingOidcState>();
  private discoveryCache = new Map<string, { doc: OidcDiscoveryDoc; fetchedAt: number }>();

  public getConfig(tenantId: string): OidcConfig {
    const db = getConsoleDb();
    const row = db
      .prepare('SELECT oidc_json FROM enterprise_security_config WHERE tenant_id = ?')
      .get(tenantId) as { oidc_json: string } | undefined;
    const base = defaultOidcConfig();
    if (!row || !row.oidc_json) return base;
    try {
      const parsed = JSON.parse(row.oidc_json) as Partial<OidcConfig>;
      return {
        ...base,
        ...parsed,
        clientSecret: decryptSecret(parsed.clientSecret ?? ''),
        roleMapping:
          parsed.roleMapping && typeof parsed.roleMapping === 'object' ? parsed.roleMapping : base.roleMapping,
      };
    } catch {
      return base;
    }
  }

  public getPublicConfig(tenantId: string): OidcConfig {
    const cfg = this.getConfig(tenantId);
    return {
      ...cfg,
      clientSecret: maskSecretForUi(cfg.clientSecret),
    };
  }

  public saveConfig(tenantId: string, incoming: Partial<OidcConfig>): OidcConfig {
    const db = getConsoleDb();
    const row = db
      .prepare('SELECT oidc_json, kms_json, queue_json FROM enterprise_security_config WHERE tenant_id = ?')
      .get(tenantId) as { oidc_json: string; kms_json: string; queue_json: string } | undefined;
    const prevRaw = row?.oidc_json ? (JSON.parse(row.oidc_json) as Partial<OidcConfig>) : {};
    const base = defaultOidcConfig();

    const preset: OidcProviderPreset =
      incoming.providerPreset === 'entra_id' || incoming.providerPreset === 'generic_oidc'
        ? incoming.providerPreset
        : 'keycloak';

    const stored: OidcConfig = {
      enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : Boolean(prevRaw.enabled),
      providerPreset: preset,
      displayName: String(incoming.displayName ?? prevRaw.displayName ?? base.displayName).trim() || base.displayName,
      issuerUrl: String(incoming.issuerUrl ?? prevRaw.issuerUrl ?? base.issuerUrl).trim().replace(/\/+$/, ''),
      clientId: String(incoming.clientId ?? prevRaw.clientId ?? base.clientId).trim(),
      clientSecret: resolveSecretUpdate(incoming.clientSecret, prevRaw.clientSecret ?? ''),
      scopes: String(incoming.scopes ?? prevRaw.scopes ?? base.scopes).trim() || 'openid profile email groups',
      groupClaim: String(incoming.groupClaim ?? prevRaw.groupClaim ?? base.groupClaim).trim() || 'groups',
      roleMapping:
        incoming.roleMapping && typeof incoming.roleMapping === 'object'
          ? incoming.roleMapping
          : (prevRaw.roleMapping ?? base.roleMapping),
      allowLocalFallback:
        typeof incoming.allowLocalFallback === 'boolean'
          ? incoming.allowLocalFallback
          : (prevRaw.allowLocalFallback ?? true),
    };

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO enterprise_security_config (tenant_id, oidc_json, kms_json, queue_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id) DO UPDATE SET oidc_json = excluded.oidc_json, updated_at = excluded.updated_at`,
    ).run(tenantId, JSON.stringify(stored), row?.kms_json ?? '{}', row?.queue_json ?? '{}', now);

    this.discoveryCache.delete(stored.issuerUrl);
    return this.getConfig(tenantId);
  }

  public async fetchDiscovery(issuerUrl: string): Promise<{ ok: true; doc: OidcDiscoveryDoc; latencyMs: number } | { ok: false; error: string; latencyMs: number }> {
    const start = Date.now();
    const cleaned = issuerUrl.trim().replace(/\/+$/, '');
    if (!cleaned || !/^https?:\/\//i.test(cleaned)) {
      return { ok: false, error: 'Issuer URL OIDC non valido (richiesto http:// o https://).', latencyMs: 0 };
    }
    const cached = this.discoveryCache.get(cleaned);
    if (cached && Date.now() - cached.fetchedAt < 300_000) {
      return { ok: true, doc: cached.doc, latencyMs: Date.now() - start };
    }
    const wellKnown = `${cleaned}/.well-known/openid-configuration`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(wellKnown, { signal: controller.signal });
      if (!res.ok) {
        return { ok: false, error: `Discovery OIDC fallita (HTTP ${res.status} su ${wellKnown}).`, latencyMs: Date.now() - start };
      }
      const doc = (await res.json()) as OidcDiscoveryDoc;
      if (!doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) {
        return { ok: false, error: 'Documento .well-known/openid-configuration incompleto.', latencyMs: Date.now() - start };
      }
      this.discoveryCache.set(cleaned, { doc, fetchedAt: Date.now() });
      return { ok: true, doc, latencyMs: Date.now() - start };
    } catch (err) {
      return {
        ok: false,
        error: `Provider OIDC irraggiungibile (${err instanceof Error ? err.message : String(err)}).`,
        latencyMs: Date.now() - start,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  public async buildAuthorizationUrl(
    tenantId: string,
    redirectUri: string,
    popupMode = true,
  ): Promise<{ ok: true; url: string; state: string } | { ok: false; error: string }> {
    const cfg = this.getConfig(tenantId);
    if (!cfg.enabled) {
      return { ok: false, error: 'SSO OIDC non abilitato per questo workspace.' };
    }
    if (!cfg.issuerUrl || !cfg.clientId) {
      return { ok: false, error: 'Configurazione OIDC incompleta (Issuer URL e Client ID obbligatori).' };
    }
    const disc = await this.fetchDiscovery(cfg.issuerUrl);
    if (!disc.ok) return { ok: false, error: disc.error };

    // Clean expired states (>10 min)
    const now = Date.now();
    for (const [k, v] of this.pendingStates.entries()) {
      if (now - v.createdAt > 10 * 60_000) this.pendingStates.delete(k);
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const nonce = crypto.randomBytes(24).toString('base64url');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = generatePkceChallenge(codeVerifier);

    this.pendingStates.set(state, {
      tenantId,
      codeVerifier,
      nonce,
      redirectUri,
      popupMode,
      createdAt: now,
    });

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: cfg.clientId,
      redirect_uri: redirectUri,
      scope: cfg.scopes,
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

    return {
      ok: true,
      url: `${disc.doc.authorization_endpoint}?${params.toString()}`,
      state,
    };
  }

  public async exchangeCodeAndVerify(
    state: string,
    code: string,
  ): Promise<
    | {
        ok: true;
        tenantId: string;
        popupMode: boolean;
        email: string;
        fullName: string;
        username: string;
        roleCode: string;
        matchedGroup: string;
        claims: Record<string, unknown>;
      }
    | { ok: false; error: string }
  > {
    const pending = this.pendingStates.get(state);
    if (!pending) {
      return { ok: false, error: 'State OIDC non valido o scaduto (possibile CSRF o timeout sessione).' };
    }
    this.pendingStates.delete(state);
    if (Date.now() - pending.createdAt > 10 * 60_000) {
      return { ok: false, error: 'Sessione di autenticazione OIDC scaduta.' };
    }

    const cfg = this.getConfig(pending.tenantId);
    const disc = await this.fetchDiscovery(cfg.issuerUrl);
    if (!disc.ok) return { ok: false, error: disc.error };

    const tokenForm = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: pending.redirectUri,
      client_id: cfg.clientId,
      code_verifier: pending.codeVerifier,
    });
    if (cfg.clientSecret) {
      tokenForm.set('client_secret', cfg.clientSecret);
    }

    const tokRes = await fetch(disc.doc.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenForm,
    });
    if (!tokRes.ok) {
      const txt = await tokRes.text();
      return { ok: false, error: `Token exchange OIDC fallito (HTTP ${tokRes.status}): ${txt.slice(0, 180)}` };
    }

    const tokJson = (await tokRes.json()) as { id_token?: string; access_token?: string };
    if (!tokJson.id_token) {
      return { ok: false, error: 'Il provider OIDC non ha restituito un id_token.' };
    }

    const jwksRes = await fetch(disc.doc.jwks_uri);
    if (!jwksRes.ok) {
      return { ok: false, error: `Impossibile recuperare JWKS da ${disc.doc.jwks_uri} (HTTP ${jwksRes.status}).` };
    }
    const jwks = (await jwksRes.json()) as { keys?: Array<Record<string, unknown>> };

    const verified = verifyJwtWithJwks(tokJson.id_token, jwks, {
      issuer: disc.doc.issuer || cfg.issuerUrl,
      audience: cfg.clientId,
      nonce: pending.nonce,
    });
    if (!verified.ok) return { ok: false, error: verified.error };

    const claims = verified.claims;
    const mappedRole = mapOidcGroupsToRole(claims, cfg.groupClaim, cfg.roleMapping);
    if (!mappedRole.matched || !mappedRole.roleCode || !mappedRole.matchedGroup) {
      return {
        ok: false,
        error: `Accesso negato (fail-closed): nessun gruppo nel claim '${cfg.groupClaim}' corrisponde ai ruoli RBAC configurati.`,
      };
    }

    const email = String(claims.email ?? claims.preferred_username ?? claims.upn ?? '').trim().toLowerCase();
    if (!email) {
      return { ok: false, error: 'Claim email/preferred_username assente nell ID token OIDC.' };
    }
    const fullName = String(claims.name ?? email.split('@')[0]).trim();
    const username = String(claims.preferred_username ?? email.split('@')[0])
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '_')
      .slice(0, 48);

    return {
      ok: true,
      tenantId: pending.tenantId,
      popupMode: pending.popupMode,
      email,
      fullName,
      username,
      roleCode: mappedRole.roleCode,
      matchedGroup: mappedRole.matchedGroup,
      claims,
    };
  }
}

export const oidcBroker = new EnterpriseOidcBroker();
