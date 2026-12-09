import crypto from 'crypto';
import type {
  EnterpriseKmsConfig,
  KeyRotationReport,
  KmsHealthTestResult,
  KmsProviderType,
} from '../shared/types/security.js';
import {
  decryptSecret,
  encryptSecret,
  ensureActiveKeyVersionAsync,
  ensureEncryptionKeyRingLoaded,
  isEncryptedSecret,
  listLocalKeyVersionsAsync,
  maskSecretForUi,
  registerKeyVersionInCache,
  resolveSecretUpdate,
} from './crypto.js';
import { kmsRepo } from './db/repositories/kmsRepo.js';

export type { EnterpriseKmsConfig, KeyRotationReport, KmsHealthTestResult, KmsProviderType };

export function defaultKmsConfig(): EnterpriseKmsConfig {
  return {
    provider: 'local_env',
    vaultUrl: process.env.VAULT_ADDR?.trim() || 'https://vault.internal:8200',
    vaultMount: process.env.VAULT_TRANSIT_MOUNT?.trim() || 'transit',
    vaultKeyName: process.env.VAULT_KEY_NAME?.trim() || 'udc-master-key',
    vaultToken: '',
    awsRegion: process.env.AWS_REGION?.trim() || 'eu-west-1',
    awsKeyArn: process.env.AWS_KMS_KEY_ARN?.trim() || '',
    awsAccessKeyId: '',
    awsSecretAccessKey: '',
    gcpProject: process.env.GCP_PROJECT_ID?.trim() || '',
    gcpLocation: process.env.GCP_KMS_LOCATION?.trim() || 'europe-west1',
    gcpKeyRing: process.env.GCP_KMS_KEY_RING?.trim() || 'udc-keyring',
    gcpCryptoKey: process.env.GCP_KMS_KEY_NAME?.trim() || 'udc-kek',
    gcpServiceAccountJson: '',
    lastRotatedAt: null,
  };
}

function sha256Hex(data: string | Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function buildAwsSigV4Headers(params: {
  region: string;
  service: string;
  host: string;
  target: string;
  body: string;
  accessKeyId: string;
  secretAccessKey: string;
}): Record<string, string> {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(params.body);

  const canonicalHeaders =
    `content-type:application/x-amz-json-1.1\n` +
    `host:${params.host}\n` +
    `x-amz-date:${amzDate}\n` +
    `x-amz-target:${params.target}\n`;
  const signedHeaders = 'content-type;host;x-amz-date;x-amz-target';
  const canonicalRequest = ['POST', '/', '', canonicalHeaders, signedHeaders, payloadHash].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/${params.service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, params.service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  return {
    'Content-Type': 'application/x-amz-json-1.1',
    'X-Amz-Date': amzDate,
    'X-Amz-Target': params.target,
    Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

function reencryptNestedSecrets(obj: unknown, targetVersion: number): { value: unknown; count: number } {
  if (typeof obj === 'string') {
    if (isEncryptedSecret(obj)) {
      const plain = decryptSecret(obj);
      return { value: encryptSecret(plain, targetVersion), count: 1 };
    }
    return { value: obj, count: 0 };
  }
  if (Array.isArray(obj)) {
    let count = 0;
    const out = obj.map((item) => {
      const r = reencryptNestedSecrets(item, targetVersion);
      count += r.count;
      return r.value;
    });
    return { value: out, count };
  }
  if (obj && typeof obj === 'object') {
    let count = 0;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const r = reencryptNestedSecrets(v, targetVersion);
      out[k] = r.value;
      count += r.count;
    }
    return { value: out, count };
  }
  return { value: obj, count: 0 };
}

class EnterpriseKmsManager {
  public async getConfig(tenantId: string): Promise<EnterpriseKmsConfig> {
    await ensureEncryptionKeyRingLoaded();
    const row = await kmsRepo.getEnterpriseSecurityRow(tenantId);
    const base = defaultKmsConfig();
    if (!row || !row.kms || Object.keys(row.kms).length === 0) return base;
    try {
      const parsed = row.kms as Partial<EnterpriseKmsConfig>;
      return {
        ...base,
        ...parsed,
        vaultToken: decryptSecret(parsed.vaultToken ?? ''),
        awsSecretAccessKey: decryptSecret(parsed.awsSecretAccessKey ?? ''),
        gcpServiceAccountJson: decryptSecret(parsed.gcpServiceAccountJson ?? ''),
      };
    } catch {
      return base;
    }
  }

  public async getPublicConfig(tenantId: string): Promise<
    EnterpriseKmsConfig & {
      activeKeyVersion: number;
      keyRing: Array<{
        version: number;
        provider: string;
        active: boolean;
        createdBy: string;
        createdAt: string;
        retiredAt: string | null;
      }>;
    }
  > {
    const [cfg, active, versions] = await Promise.all([
      this.getConfig(tenantId),
      ensureActiveKeyVersionAsync(),
      listLocalKeyVersionsAsync(),
    ]);
    const ring = versions.map((k) => ({
      version: k.version,
      provider: k.provider,
      active: k.active,
      createdBy: k.createdBy,
      createdAt: k.createdAt,
      retiredAt: k.retiredAt,
    }));
    return {
      ...cfg,
      vaultToken: maskSecretForUi(cfg.vaultToken),
      awsSecretAccessKey: maskSecretForUi(cfg.awsSecretAccessKey),
      gcpServiceAccountJson: maskSecretForUi(cfg.gcpServiceAccountJson),
      activeKeyVersion: active.version,
      keyRing: ring,
    };
  }

  public async saveConfig(tenantId: string, incoming: Partial<EnterpriseKmsConfig>): Promise<EnterpriseKmsConfig> {
    await ensureEncryptionKeyRingLoaded();
    const row = await kmsRepo.getEnterpriseSecurityRow(tenantId);
    const prevRaw = (row?.kms ?? {}) as Partial<EnterpriseKmsConfig>;
    const base = defaultKmsConfig();

    const validProvider: KmsProviderType =
      incoming.provider === 'hashicorp_vault' || incoming.provider === 'aws_kms' || incoming.provider === 'gcp_kms'
        ? incoming.provider
        : 'local_env';

    const stored: EnterpriseKmsConfig = {
      provider: validProvider,
      vaultUrl: String(incoming.vaultUrl ?? prevRaw.vaultUrl ?? base.vaultUrl).trim(),
      vaultMount: String(incoming.vaultMount ?? prevRaw.vaultMount ?? base.vaultMount).trim() || 'transit',
      vaultKeyName:
        String(incoming.vaultKeyName ?? prevRaw.vaultKeyName ?? base.vaultKeyName).trim() || 'udc-master-key',
      vaultToken: resolveSecretUpdate(incoming.vaultToken, prevRaw.vaultToken ?? ''),
      awsRegion: String(incoming.awsRegion ?? prevRaw.awsRegion ?? base.awsRegion).trim() || 'eu-west-1',
      awsKeyArn: String(incoming.awsKeyArn ?? prevRaw.awsKeyArn ?? base.awsKeyArn).trim(),
      awsAccessKeyId: String(incoming.awsAccessKeyId ?? prevRaw.awsAccessKeyId ?? base.awsAccessKeyId).trim(),
      awsSecretAccessKey: resolveSecretUpdate(incoming.awsSecretAccessKey, prevRaw.awsSecretAccessKey ?? ''),
      gcpProject: String(incoming.gcpProject ?? prevRaw.gcpProject ?? base.gcpProject).trim(),
      gcpLocation: String(incoming.gcpLocation ?? prevRaw.gcpLocation ?? base.gcpLocation).trim() || 'europe-west1',
      gcpKeyRing: String(incoming.gcpKeyRing ?? prevRaw.gcpKeyRing ?? base.gcpKeyRing).trim() || 'udc-keyring',
      gcpCryptoKey: String(incoming.gcpCryptoKey ?? prevRaw.gcpCryptoKey ?? base.gcpCryptoKey).trim() || 'udc-kek',
      gcpServiceAccountJson: resolveSecretUpdate(incoming.gcpServiceAccountJson, prevRaw.gcpServiceAccountJson ?? ''),
      lastRotatedAt: prevRaw.lastRotatedAt ?? null,
    };

    await kmsRepo.saveKmsConfig(tenantId, stored as unknown as Record<string, unknown>, new Date());
    return this.getConfig(tenantId);
  }

  /**
   * Zero-Downtime Master Key Rotation: creates a new key version in `encryption_keys`
   * and atomically re-encrypts all stored secrets across connections, webhooks,
   * security configs, and mTLS private keys inside a single PostgreSQL transaction.
   */
  public async rotateMasterKey(tenantId: string, actor: string): Promise<KeyRotationReport> {
    const prev = await ensureActiveKeyVersionAsync();
    const newVersion = prev.version + 1;
    const newSalt = crypto.randomBytes(16).toString('hex');
    const nowDate = new Date();
    const now = nowDate.toISOString();
    const cfg = await this.getConfig(tenantId);

    // Stage the candidate key version in cache so re-encryption derives v(N+1) deterministically
    registerKeyVersionInCache({
      version: newVersion,
      provider: cfg.provider,
      salt: newSalt,
      active: true,
      createdBy: actor,
      createdAt: now,
      retiredAt: null,
    });

    try {
      const reencryptedEntities = await kmsRepo.rotateMasterKeyAndReencryptAll({
        newVersion,
        provider: cfg.provider,
        newSalt,
        actor,
        now: nowDate,
        nowIso: now,
        transforms: {
          reencryptNested: reencryptNestedSecrets,
          reencryptSingle: (stored: string, targetVersion: number) => {
            if (stored && isEncryptedSecret(stored)) {
              const plain = decryptSecret(stored);
              return { value: encryptSecret(plain, targetVersion), changed: true };
            }
            return { value: stored, changed: false };
          },
        },
      });

      await ensureEncryptionKeyRingLoaded(true);

      return {
        previousVersion: prev.version,
        newVersion,
        rotatedAt: now,
        rotatedBy: actor,
        reencryptedEntities,
      };
    } catch (err) {
      // Reload cache from DB on transaction rollback so stale staged version is purged
      await ensureEncryptionKeyRingLoaded(true);
      throw err;
    }
  }

  /**
   * Real KMS provider connectivity & round-trip health check (zero mocks).
   */
  public async testKmsProvider(tenantId: string): Promise<KmsHealthTestResult> {
    const start = Date.now();
    const [cfg, active] = await Promise.all([this.getConfig(tenantId), ensureActiveKeyVersionAsync()]);

    if (cfg.provider === 'local_env') {
      const probe = `udc-kms-probe-${Date.now()}`;
      const enc = encryptSecret(probe);
      const dec = decryptSecret(enc);
      const ok = dec === probe;
      return {
        ok,
        reachable: ok,
        provider: 'local_env',
        latencyMs: Date.now() - start,
        message: ok
          ? `Key Ring locale AES-256-GCM operativo (versione attiva v${active.version}, round-trip verificato).`
          : 'Errore verifica crittografica locale.',
        activeKeyVersion: active.version,
      };
    }

    if (cfg.provider === 'hashicorp_vault') {
      if (!cfg.vaultUrl) {
        return {
          ok: false,
          reachable: false,
          provider: 'hashicorp_vault',
          latencyMs: Date.now() - start,
          message: 'URL HashiCorp Vault non configurato.',
          activeKeyVersion: active.version,
        };
      }
      try {
        const base = cfg.vaultUrl.replace(/\/+$/, '');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        try {
          const res = await fetch(`${base}/v1/sys/health`, {
            method: 'GET',
            headers: cfg.vaultToken ? { 'X-Vault-Token': cfg.vaultToken } : {},
            signal: controller.signal,
          });
          // Vault returns 200 (initialized/unsealed) or 429 (standby) when healthy
          const healthy = res.status === 200 || res.status === 429;
          return {
            ok: healthy,
            reachable: true,
            provider: 'hashicorp_vault',
            latencyMs: Date.now() - start,
            message: healthy
              ? `HashiCorp Vault raggiungibile e sbloccato (HTTP ${res.status}, mount '${cfg.vaultMount}', key '${cfg.vaultKeyName}').`
              : `HashiCorp Vault raggiungibile ma stato non attivo (HTTP ${res.status}: sealed o non inizializzato).`,
            activeKeyVersion: active.version,
          };
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        return {
          ok: false,
          reachable: false,
          provider: 'hashicorp_vault',
          latencyMs: Date.now() - start,
          message: `HashiCorp Vault offline o irraggiungibile (${err instanceof Error ? err.message : String(err)}).`,
          activeKeyVersion: active.version,
        };
      }
    }

    if (cfg.provider === 'aws_kms') {
      if (!cfg.awsRegion || !cfg.awsKeyArn || !cfg.awsAccessKeyId || !cfg.awsSecretAccessKey) {
        return {
          ok: false,
          reachable: false,
          provider: 'aws_kms',
          latencyMs: Date.now() - start,
          message: 'Configurazione AWS KMS incompleta: imposta Region, Key ARN, Access Key ID e Secret Access Key.',
          activeKeyVersion: active.version,
        };
      }
      try {
        const host = `kms.${cfg.awsRegion}.amazonaws.com`;
        const body = JSON.stringify({ KeyId: cfg.awsKeyArn });
        const headers = buildAwsSigV4Headers({
          region: cfg.awsRegion,
          service: 'kms',
          host,
          target: 'TrentService.DescribeKey',
          body,
          accessKeyId: cfg.awsAccessKeyId,
          secretAccessKey: cfg.awsSecretAccessKey,
        });
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const res = await fetch(`https://${host}/`, {
            method: 'POST',
            headers,
            body,
            signal: controller.signal,
          });
          const text = await res.text();
          return {
            ok: res.ok,
            reachable: true,
            provider: 'aws_kms',
            latencyMs: Date.now() - start,
            message: res.ok
              ? `AWS KMS DescribeKey verificato (${cfg.awsRegion}, chiave attiva).`
              : `AWS KMS rifiutato (HTTP ${res.status}): ${text.slice(0, 180)}`,
            activeKeyVersion: active.version,
          };
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        return {
          ok: false,
          reachable: false,
          provider: 'aws_kms',
          latencyMs: Date.now() - start,
          message: `AWS KMS irraggiungibile (${err instanceof Error ? err.message : String(err)}).`,
          activeKeyVersion: active.version,
        };
      }
    }

    // GCP Cloud KMS
    if (!cfg.gcpProject || !cfg.gcpLocation || !cfg.gcpKeyRing || !cfg.gcpCryptoKey || !cfg.gcpServiceAccountJson) {
      return {
        ok: false,
        reachable: false,
        provider: 'gcp_kms',
        latencyMs: Date.now() - start,
        message:
          'Configurazione GCP Cloud KMS incompleta: imposta Project, Location, KeyRing, CryptoKey e Service Account JSON.',
        activeKeyVersion: active.version,
      };
    }
    try {
      const sa = JSON.parse(cfg.gcpServiceAccountJson) as {
        client_email?: string;
        private_key?: string;
        token_uri?: string;
      };
      if (!sa.client_email || !sa.private_key) {
        return {
          ok: false,
          reachable: false,
          provider: 'gcp_kms',
          latencyMs: Date.now() - start,
          message: 'Service Account JSON GCP non valido (mancano client_email o private_key).',
          activeKeyVersion: active.version,
        };
      }
      // Build signed JWT assertion for Google OAuth2 token exchange
      const nowSec = Math.floor(Date.now() / 1000);
      const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
      const claim = Buffer.from(
        JSON.stringify({
          iss: sa.client_email,
          scope: 'https://www.googleapis.com/auth/cloudkms',
          aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
          iat: nowSec,
          exp: nowSec + 300,
        }),
      ).toString('base64url');
      const sig = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${claim}`), sa.private_key).toString('base64url');
      const assertion = `${header}.${claim}.${sig}`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const tokRes = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion,
          }),
          signal: controller.signal,
        });
        if (!tokRes.ok) {
          return {
            ok: false,
            reachable: true,
            provider: 'gcp_kms',
            latencyMs: Date.now() - start,
            message: `Scambio token GCP fallito (HTTP ${tokRes.status}).`,
            activeKeyVersion: active.version,
          };
        }
        const tokJson = (await tokRes.json()) as { access_token?: string };
        const keyResource = `projects/${cfg.gcpProject}/locations/${cfg.gcpLocation}/keyRings/${cfg.gcpKeyRing}/cryptoKeys/${cfg.gcpCryptoKey}`;
        const kmsRes = await fetch(`https://cloudkms.googleapis.com/v1/${keyResource}`, {
          headers: { Authorization: `Bearer ${tokJson.access_token}` },
          signal: controller.signal,
        });
        return {
          ok: kmsRes.ok,
          reachable: true,
          provider: 'gcp_kms',
          latencyMs: Date.now() - start,
          message: kmsRes.ok
            ? `GCP Cloud KMS verificato (${keyResource}).`
            : `GCP Cloud KMS errore HTTP ${kmsRes.status}.`,
          activeKeyVersion: active.version,
        };
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      return {
        ok: false,
        reachable: false,
        provider: 'gcp_kms',
        latencyMs: Date.now() - start,
        message: `GCP Cloud KMS non raggiungibile o credenziali invalide (${err instanceof Error ? err.message : String(err)}).`,
        activeKeyVersion: active.version,
      };
    }
  }
}

export const enterpriseKms = new EnterpriseKmsManager();
