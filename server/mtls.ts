import crypto from 'crypto';
import { getConsoleDb } from './db.js';
import { decryptSecret, encryptSecret, MASKED_SECRET_SENTINEL } from './crypto.js';

export type MtlsServiceKey = 'http_get' | 'postgres' | 'sql_query' | 'sftp';

export interface MtlsCertSummary {
  serviceKey: MtlsServiceKey;
  label: string;
  subject: string;
  issuer: string;
  validFrom: string | null;
  validTo: string | null;
  daysUntilExpiry: number | null;
  expired: boolean;
  fingerprintSha256: string;
  hasPrivateKey: boolean;
  hasCaBundle: boolean;
  enabled: boolean;
  updatedAt: string;
}

export interface MtlsRuntimeTlsOptions {
  cert: string;
  key: string;
  ca?: string;
  rejectUnauthorized: boolean;
}

export function inspectX509CertificatePair(
  certPem: string,
  keyPem?: string,
  caPem?: string,
):
  | {
      ok: true;
      subject: string;
      issuer: string;
      validFrom: string;
      validTo: string;
      daysUntilExpiry: number;
      expired: boolean;
      fingerprintSha256: string;
    }
  | { ok: false; error: string } {
  const cleanCert = certPem.trim();
  if (!cleanCert.includes('BEGIN CERTIFICATE')) {
    return { ok: false, error: 'Certificato PEM non valido (atteso blocco -----BEGIN CERTIFICATE-----).' };
  }
  let x509: crypto.X509Certificate;
  try {
    x509 = new crypto.X509Certificate(cleanCert);
  } catch (err) {
    return {
      ok: false,
      error: `Errore parsing X.509: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (keyPem && keyPem.trim() && keyPem.trim() !== MASKED_SECRET_SENTINEL) {
    try {
      const privKey = crypto.createPrivateKey(keyPem.trim());
      const derivedPub = crypto.createPublicKey(privKey);
      const certPubDer = x509.publicKey.export({ type: 'spki', format: 'der' });
      const keyPubDer = derivedPub.export({ type: 'spki', format: 'der' });
      if (!certPubDer.equals(keyPubDer)) {
        return {
          ok: false,
          error: 'La chiave privata PEM non corrisponde alla chiave pubblica del certificato X.509.',
        };
      }
    } catch (err) {
      return {
        ok: false,
        error: `Chiave privata PEM non valida: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  if (caPem && caPem.trim()) {
    try {
      new crypto.X509Certificate(caPem.trim());
    } catch (err) {
      return {
        ok: false,
        error: `CA Bundle PEM non valido: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  const validFromDate = new Date(x509.validFrom);
  const validToDate = new Date(x509.validTo);
  const daysUntilExpiry = Math.floor((validToDate.getTime() - Date.now()) / (24 * 60 * 60 * 1000));

  return {
    ok: true,
    subject: x509.subject.replace(/\n/g, ', '),
    issuer: x509.issuer.replace(/\n/g, ', '),
    validFrom: validFromDate.toISOString(),
    validTo: validToDate.toISOString(),
    daysUntilExpiry,
    expired: validToDate.getTime() < Date.now(),
    fingerprintSha256: x509.fingerprint256,
  };
}

class MtlsCertificateManager {
  public listCertificates(tenantId: string): MtlsCertSummary[] {
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM mtls_certificates WHERE tenant_id = ? ORDER BY service_key ASC')
      .all(tenantId) as Array<Record<string, unknown>>;

    return rows.map((r) => {
      const validTo = r.valid_to ? String(r.valid_to) : null;
      const daysUntilExpiry = validTo
        ? Math.floor((new Date(validTo).getTime() - Date.now()) / (24 * 60 * 60 * 1000))
        : null;
      return {
        serviceKey: String(r.service_key) as MtlsServiceKey,
        label: String(r.label ?? ''),
        subject: String(r.subject ?? ''),
        issuer: String(r.issuer ?? ''),
        validFrom: r.valid_from ? String(r.valid_from) : null,
        validTo,
        daysUntilExpiry,
        expired: daysUntilExpiry !== null ? daysUntilExpiry < 0 : false,
        fingerprintSha256: String(r.fingerprint_sha256 ?? ''),
        hasPrivateKey: Boolean(String(r.key_pem_enc ?? '').trim()),
        hasCaBundle: Boolean(String(r.ca_pem ?? '').trim()),
        enabled: Boolean(r.enabled),
        updatedAt: String(r.updated_at ?? ''),
      };
    });
  }

  public upsertCertificate(
    tenantId: string,
    input: {
      serviceKey: MtlsServiceKey;
      label?: string;
      certPem: string;
      keyPem: string;
      caPem?: string;
      enabled?: boolean;
    },
  ): { ok: true; cert: MtlsCertSummary } | { ok: false; error: string } {
    const allowed: MtlsServiceKey[] = ['http_get', 'postgres', 'sql_query', 'sftp'];
    if (!allowed.includes(input.serviceKey)) {
      return { ok: false, error: `Servizio mTLS '${input.serviceKey}' non supportato.` };
    }

    const db = getConsoleDb();
    const existing = db
      .prepare('SELECT * FROM mtls_certificates WHERE tenant_id = ? AND service_key = ?')
      .get(tenantId, input.serviceKey) as Record<string, unknown> | undefined;

    const effectiveKeyPem =
      input.keyPem.trim() === MASKED_SECRET_SENTINEL && existing?.key_pem_enc
        ? decryptSecret(String(existing.key_pem_enc))
        : input.keyPem.trim();

    if (!effectiveKeyPem) {
      return { ok: false, error: 'La chiave privata PEM è obbligatoria per configurare mTLS.' };
    }

    const check = inspectX509CertificatePair(input.certPem, effectiveKeyPem, input.caPem);
    if (!check.ok) return { ok: false, error: check.error };

    const now = new Date().toISOString();
    const keyEnc = encryptSecret(effectiveKeyPem);

    db.prepare(
      `INSERT INTO mtls_certificates
        (tenant_id, service_key, label, cert_pem, key_pem_enc, ca_pem, subject, issuer, valid_from, valid_to, fingerprint_sha256, enabled, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, service_key) DO UPDATE SET
        label = excluded.label,
        cert_pem = excluded.cert_pem,
        key_pem_enc = excluded.key_pem_enc,
        ca_pem = excluded.ca_pem,
        subject = excluded.subject,
        issuer = excluded.issuer,
        valid_from = excluded.valid_from,
        valid_to = excluded.valid_to,
        fingerprint_sha256 = excluded.fingerprint_sha256,
        enabled = excluded.enabled,
        updated_at = excluded.updated_at`,
    ).run(
      tenantId,
      input.serviceKey,
      (input.label ?? input.serviceKey.toUpperCase()).trim(),
      input.certPem.trim(),
      keyEnc,
      (input.caPem ?? '').trim(),
      check.subject,
      check.issuer,
      check.validFrom,
      check.validTo,
      check.fingerprintSha256,
      input.enabled === false ? 0 : 1,
      now,
    );

    const saved = this.listCertificates(tenantId).find((c) => c.serviceKey === input.serviceKey)!;
    return { ok: true, cert: saved };
  }

  public deleteCertificate(tenantId: string, serviceKey: MtlsServiceKey): boolean {
    const db = getConsoleDb();
    const res = db
      .prepare('DELETE FROM mtls_certificates WHERE tenant_id = ? AND service_key = ?')
      .run(tenantId, serviceKey);
    return Number(res.changes ?? 0) > 0;
  }

  public getRuntimeTlsOptions(tenantId: string, serviceKey: MtlsServiceKey): MtlsRuntimeTlsOptions | null {
    const db = getConsoleDb();
    const row = db
      .prepare('SELECT * FROM mtls_certificates WHERE tenant_id = ? AND service_key = ? AND enabled = 1')
      .get(tenantId, serviceKey) as Record<string, unknown> | undefined;
    if (!row) return null;
    const cert = String(row.cert_pem ?? '').trim();
    const key = decryptSecret(String(row.key_pem_enc ?? '')).trim();
    const ca = String(row.ca_pem ?? '').trim();
    if (!cert || !key) return null;
    return {
      cert,
      key,
      ca: ca || undefined,
      rejectUnauthorized: true,
    };
  }
}

export const mtlsManager = new MtlsCertificateManager();
