import crypto from 'crypto';
import { getConsoleDb } from './db.js';

const ENC_V1_PREFIX = 'enc:v1:';
const ENC_V2_PREFIX = 'enc:v2:';
export const MASKED_SECRET_SENTINEL = '••••••••';

let ephemeralDevRootSecret: string | null = null;

export function getRootSecretMaterial(): string {
  const configured =
    process.env.COLLECTOR_ENCRYPTION_KEY?.trim() ||
    process.env.COLLECTOR_MASTER_KEY?.trim() ||
    process.env.COLLECTOR_SESSION_SECRET?.trim();
  if (configured) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Missing encryption root key in production. Set COLLECTOR_ENCRYPTION_KEY, COLLECTOR_MASTER_KEY, or COLLECTOR_SESSION_SECRET.',
    );
  }
  if (!ephemeralDevRootSecret) {
    ephemeralDevRootSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralDevRootSecret;
}

function getLegacyV1Key(): Buffer {
  return crypto.createHash('sha256').update(`udc:aes256gcm:v1:${getRootSecretMaterial()}`, 'utf8').digest();
}

export interface LocalKeyVersionRecord {
  version: number;
  provider: string;
  salt: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
  retiredAt: string | null;
}

export function ensureActiveKeyVersion(): LocalKeyVersionRecord {
  const db = getConsoleDb();
  const row = db
    .prepare('SELECT * FROM encryption_keys WHERE active = 1 ORDER BY version DESC LIMIT 1')
    .get() as Record<string, unknown> | undefined;
  if (row) {
    return {
      version: Number(row.version),
      provider: String(row.provider ?? 'local_env'),
      salt: String(row.salt),
      active: Boolean(row.active),
      createdBy: String(row.created_by ?? 'system'),
      createdAt: String(row.created_at),
      retiredAt: row.retired_at ? String(row.retired_at) : null,
    };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO encryption_keys (version, provider, salt, active, created_by, created_at)
     VALUES (1, 'local_env', ?, 1, 'system', ?)`,
  ).run(salt, now);
  return {
    version: 1,
    provider: 'local_env',
    salt,
    active: true,
    createdBy: 'system',
    createdAt: now,
    retiredAt: null,
  };
}

export function listLocalKeyVersions(): LocalKeyVersionRecord[] {
  ensureActiveKeyVersion();
  const db = getConsoleDb();
  const rows = db.prepare('SELECT * FROM encryption_keys ORDER BY version DESC').all() as Array<
    Record<string, unknown>
  >;
  return rows.map((row) => ({
    version: Number(row.version),
    provider: String(row.provider ?? 'local_env'),
    salt: String(row.salt),
    active: Boolean(row.active),
    createdBy: String(row.created_by ?? 'system'),
    createdAt: String(row.created_at),
    retiredAt: row.retired_at ? String(row.retired_at) : null,
  }));
}

function deriveKeyForVersion(version: number): Buffer {
  const db = getConsoleDb();
  const row = db.prepare('SELECT salt FROM encryption_keys WHERE version = ?').get(version) as
    | { salt: string }
    | undefined;
  if (!row) {
    throw new Error(`Encryption key version v${version} not found in key ring`);
  }
  return crypto
    .createHash('sha256')
    .update(`udc:aes256gcm:v2:${version}:${row.salt}:${getRootSecretMaterial()}`, 'utf8')
    .digest();
}

export function isEncryptedSecret(value: string | null | undefined): boolean {
  return (
    typeof value === 'string' &&
    (value.startsWith(ENC_V1_PREFIX) || value.startsWith(ENC_V2_PREFIX))
  );
}

export function getSecretKeyVersion(stored: string | null | undefined): number {
  if (!stored) return 0;
  if (stored.startsWith(ENC_V2_PREFIX)) {
    const rest = stored.slice(ENC_V2_PREFIX.length);
    const v = Number(rest.split(':')[0]);
    return Number.isFinite(v) ? v : 0;
  }
  if (stored.startsWith(ENC_V1_PREFIX)) return 1;
  return 0;
}

export function encryptSecret(plaintext: string, explicitVersion?: number): string {
  if (!plaintext) return '';
  if (isEncryptedSecret(plaintext) && explicitVersion === undefined) return plaintext;
  const raw = isEncryptedSecret(plaintext) ? decryptSecret(plaintext) : plaintext;
  const activeKey = explicitVersion !== undefined ? { version: explicitVersion } : ensureActiveKeyVersion();
  const key = deriveKeyForVersion(activeKey.version);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_V2_PREFIX}${activeKey.version}:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecret(stored: string | null | undefined): string {
  if (!stored) return '';
  if (stored.startsWith(ENC_V2_PREFIX)) {
    const body = stored.slice(ENC_V2_PREFIX.length);
    const parts = body.split(':');
    if (parts.length !== 4) {
      throw new Error('Malformed encrypted v2 secret payload');
    }
    const [verStr, ivB64, tagB64, dataB64] = parts;
    const version = Number(verStr);
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const ciphertext = Buffer.from(dataB64, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKeyForVersion(version), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }

  if (stored.startsWith(ENC_V1_PREFIX)) {
    const body = stored.slice(ENC_V1_PREFIX.length);
    const parts = body.split(':');
    if (parts.length !== 3) {
      throw new Error('Malformed encrypted v1 secret payload');
    }
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const ciphertext = Buffer.from(dataB64, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getLegacyV1Key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }

  return stored;
}

export function maskSecretForUi(stored: string | null | undefined): string {
  if (!stored || !stored.trim()) return '';
  return MASKED_SECRET_SENTINEL;
}

export function resolveSecretUpdate(incoming: unknown, existingStored: string): string {
  if (typeof incoming !== 'string') return existingStored;
  const trimmed = incoming.trim();
  if (!trimmed) return '';
  if (trimmed === MASKED_SECRET_SENTINEL) return existingStored;
  return encryptSecret(trimmed);
}

export function signWebhookPayload(secret: string, timestamp: string, payloadJson: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${payloadJson}`, 'utf8')
    .digest('hex');
}

export function verifyWebhookSignature(
  secret: string,
  timestamp: string,
  payloadJson: string,
  providedHex: string,
): boolean {
  const expected = Buffer.from(signWebhookPayload(secret, timestamp, payloadJson), 'hex');
  let provided: Buffer;
  try {
    provided = Buffer.from(providedHex.replace(/^sha256=/i, '').trim(), 'hex');
  } catch {
    return false;
  }
  if (expected.length !== provided.length) return false;
  return crypto.timingSafeEqual(expected, provided);
}

export function computeAuditChainHash(prevHash: string, canonicalPayload: string): string {
  return crypto
    .createHash('sha256')
    .update(`${prevHash}|${canonicalPayload}`, 'utf8')
    .digest('hex');
}
