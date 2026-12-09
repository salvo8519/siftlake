import { z } from 'zod';

/**
 * Single entry point for environment configuration.
 *
 * Every server module reads settings through these accessors instead of
 * `process.env` (enforced by the Biome `noProcessEnv` rule). Values are read
 * when the accessor is called, not frozen at import time, so tests and the
 * AI Studio preview that change variables at runtime keep working.
 * `validateConfig()` runs once at startup and stops the process with a list of
 * every invalid variable, instead of failing later on the first request.
 */

type Env = NodeJS.ProcessEnv;

/** Trimmed value, or undefined when unset or blank. */
function str(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

function flag(env: Env, name: string): boolean | undefined {
  const value = str(env, name)?.toLowerCase();
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return undefined;
}

function num(env: Env, name: string, fallback: number): number {
  const value = str(env, name);
  return value === undefined ? fallback : Number(value);
}

export const DEFAULT_PGLITE_DATA_DIR = './data/pglite';
export const DEFAULT_BACKUP_DIR = './data/backups';
const MIN_SESSION_SECRET_LENGTH = 16;

export function isProduction(env: Env = process.env): boolean {
  return env.NODE_ENV === 'production';
}

export const serverConfig = {
  /** Listening port. The dev server (AI Studio preview) always uses 3000. */
  port(env: Env = process.env): number {
    if (!isProduction(env)) return 3000;
    return num(env, 'CONSOLE_PORT', num(env, 'PORT', 3000));
  },
  hmrDisabled(env: Env = process.env): boolean {
    return str(env, 'DISABLE_HMR') === 'true';
  },
  /** Public base URL used for OIDC callbacks; undefined when not an http(s) URL. */
  appUrl(env: Env = process.env): string | undefined {
    const value = str(env, 'APP_URL');
    return value && /^https?:\/\//i.test(value) ? value.replace(/\/+$/, '') : undefined;
  },
  logLevel(env: Env = process.env): string {
    return str(env, 'LOG_LEVEL') ?? (isProduction(env) ? 'info' : 'debug');
  },
};

export const databaseConfig = {
  /** PostgreSQL URL, or '' to use embedded PGlite. DATABASE_URL wins even when empty. */
  url(env: Env = process.env): string {
    const candidate = (env.DATABASE_URL ?? env.COLLECTOR_POSTGRES_DSN ?? '').trim();
    return candidate.startsWith('postgres://') || candidate.startsWith('postgresql://') ? candidate : '';
  },
  pgliteDataDir(env: Env = process.env): string {
    return (env.PGLITE_DATA_DIR ?? DEFAULT_PGLITE_DATA_DIR).trim();
  },
  poolMax(env: Env = process.env): number {
    return Math.max(2, Math.min(100, Number(env.PG_POOL_MAX) || 20));
  },
  /** undefined means "use the driver default" (on for PGlite, off for PostgreSQL). */
  migrateOnStart(env: Env = process.env): boolean | undefined {
    return flag(env, 'MIGRATE_ON_START');
  },
  seedDemoTables(env: Env = process.env): boolean | undefined {
    return flag(env, 'SEED_DEMO_TABLES');
  },
};

export const securityConfig = {
  /** Root key material for AES-256-GCM; the first of the three variables that is set. */
  encryptionRootKey(env: Env = process.env): string | undefined {
    return (
      str(env, 'COLLECTOR_ENCRYPTION_KEY') ?? str(env, 'COLLECTOR_MASTER_KEY') ?? str(env, 'COLLECTOR_SESSION_SECRET')
    );
  },
  /** Session signing secret, only when long enough to be safe. */
  sessionSecret(env: Env = process.env): string | undefined {
    const value = str(env, 'COLLECTOR_SESSION_SECRET');
    return value && value.length >= MIN_SESSION_SECRET_LENGTH ? value : undefined;
  },
  bootstrapAdminEmail(env: Env = process.env): string {
    return (str(env, 'COLLECTOR_ADMIN_EMAIL') ?? '').toLowerCase();
  },
  bootstrapAdminPassword(env: Env = process.env): string {
    return str(env, 'COLLECTOR_ADMIN_PASSWORD') ?? '';
  },
  /** Demo personas are always available outside production, and opt-in in production. */
  demoLoginEnabled(env: Env = process.env): boolean {
    return !isProduction(env) || str(env, 'COLLECTOR_DEMO_LOGIN') === 'true';
  },
  metricsPublic(env: Env = process.env): boolean {
    return str(env, 'COLLECTOR_METRICS_PUBLIC') === 'true';
  },
};

export const storageConfig = {
  backupDir(env: Env = process.env): string {
    return str(env, 'COLLECTOR_BACKUP_DIR') ?? DEFAULT_BACKUP_DIR;
  },
};

export const natsConfig = {
  enabled(env: Env = process.env): boolean {
    return str(env, 'NATS_URL') !== undefined;
  },
  url(env: Env = process.env): string {
    return str(env, 'NATS_URL') ?? 'nats://nats:4222';
  },
  offloadThresholdMb(env: Env = process.env): number {
    return num(env, 'UDC_OFFLOAD_THRESHOLD_MB', 50);
  },
};

export const kmsConfig = {
  vaultUrl: (env: Env = process.env) => str(env, 'VAULT_ADDR') ?? 'https://vault.internal:8200',
  vaultMount: (env: Env = process.env) => str(env, 'VAULT_TRANSIT_MOUNT') ?? 'transit',
  vaultKeyName: (env: Env = process.env) => str(env, 'VAULT_KEY_NAME') ?? 'udc-master-key',
  awsRegion: (env: Env = process.env) => str(env, 'AWS_REGION') ?? 'eu-west-1',
  awsKeyArn: (env: Env = process.env) => str(env, 'AWS_KMS_KEY_ARN') ?? '',
  gcpProject: (env: Env = process.env) => str(env, 'GCP_PROJECT_ID') ?? '',
  gcpLocation: (env: Env = process.env) => str(env, 'GCP_KMS_LOCATION') ?? 'europe-west1',
  gcpKeyRing: (env: Env = process.env) => str(env, 'GCP_KMS_KEY_RING') ?? 'udc-keyring',
  gcpCryptoKey: (env: Env = process.env) => str(env, 'GCP_KMS_KEY_NAME') ?? 'udc-kek',
};

export const oidcConfig = {
  issuerUrl: (env: Env = process.env) => str(env, 'OIDC_ISSUER_URL') ?? '',
  clientId: (env: Env = process.env) => str(env, 'OIDC_CLIENT_ID') ?? '',
};

/** Defaults for a new tenant's connection settings (editable later in the console). */
export const connectionDefaults = {
  postgres: (env: Env = process.env) => ({
    host: str(env, 'POSTGRES_HOST') ?? 'localhost',
    port: num(env, 'POSTGRES_PORT', 5432),
    database: str(env, 'POSTGRES_DB') ?? 'collector_db',
    username: str(env, 'POSTGRES_USER') ?? 'collector',
  }),
  rustfs: (env: Env = process.env) => ({
    endpoint: str(env, 'RUSTFS_ENDPOINT') ?? 'http://localhost:9000',
    region: str(env, 'RUSTFS_REGION') ?? 'us-east-1',
    accessKey: str(env, 'RUSTFS_ACCESS_KEY') ?? '',
  }),
  sftp: (env: Env = process.env) => ({
    host: str(env, 'SFTP_HOST') ?? 'localhost',
    port: num(env, 'SFTP_PORT', 2222),
    username: str(env, 'SFTP_USER') ?? 'collector_sftp',
  }),
  infraHttpEndpoint: (env: Env = process.env) =>
    str(env, 'INFRA_HTTP_ENDPOINT') ?? 'http://localhost:8088/api/v1/works',
  observability: (env: Env = process.env) => ({
    env: str(env, 'COLLECTOR_ENV') ?? 'local',
    lokiUrl: str(env, 'LOKI_PUSH_URL') ?? 'http://loki:3100/loki/api/v1/push',
  }),
};

const optionalPort = z.coerce.number().int().min(1).max(65535).optional();
const optionalPositive = z.coerce.number().positive().optional();
const optionalUrl = z.string().url().optional();

/** Format rules for the variables that change behaviour when they are wrong. */
const envSchema = z.object({
  CONSOLE_PORT: optionalPort,
  PORT: optionalPort,
  POSTGRES_PORT: optionalPort,
  SFTP_PORT: optionalPort,
  PG_POOL_MAX: z.coerce.number().int().min(1).optional(),
  UDC_OFFLOAD_THRESHOLD_MB: optionalPositive,
  DATABASE_URL: z
    .string()
    .regex(
      /^postgres(ql)?:\/\//,
      'must start with postgres:// or postgresql:// (leave it empty to use embedded PGlite)',
    )
    .optional(),
  APP_URL: z
    .string()
    .regex(/^https?:\/\//i, 'must start with http:// or https://')
    .optional(),
  OIDC_ISSUER_URL: optionalUrl,
  LOKI_PUSH_URL: optionalUrl,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
});

/**
 * Checks the environment once at startup. Returns the list of problems
 * (empty when valid); blank variables count as unset.
 */
export function collectConfigErrors(env: Env = process.env): string[] {
  const present: Record<string, string> = {};
  for (const key of Object.keys(envSchema.shape)) {
    const value = str(env, key);
    if (value !== undefined) present[key] = value;
  }
  const errors: string[] = [];
  const parsed = envSchema.safeParse(present);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push(`${issue.path.join('.')}: ${issue.message}`);
    }
  }
  if (isProduction(env) && !securityConfig.encryptionRootKey(env)) {
    errors.push(
      'COLLECTOR_ENCRYPTION_KEY: required in production (or COLLECTOR_MASTER_KEY / COLLECTOR_SESSION_SECRET)',
    );
  }
  return errors;
}

/** Throws one error listing every invalid variable. */
export function validateConfig(env: Env = process.env): void {
  const errors = collectConfigErrors(env);
  if (errors.length > 0) {
    throw new Error(`Invalid configuration:\n  - ${errors.join('\n  - ')}`);
  }
}
