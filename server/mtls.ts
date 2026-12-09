import crypto from 'crypto';
import type { MtlsCertSummary, MtlsServiceKey } from '../shared/types/security.js';
import { decryptSecret, encryptSecret, MASKED_SECRET_SENTINEL } from './crypto.js';
import { type MtlsCertificateDbRow, mtlsRepo } from './db/repositories/mtlsRepo.js';
import { toDateOrNull, toIso, toIsoOrNull } from './db/repositories/utils.js';

export type { MtlsCertSummary, MtlsServiceKey };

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

function mapCertSummary(r: MtlsCertificateDbRow): MtlsCertSummary {
  const validTo = toIsoOrNull(r.validTo);
  const daysUntilExpiry = validTo
    ? Math.floor((new Date(validTo).getTime() - Date.now()) / (24 * 60 * 60 * 1000))
    : null;
  return {
    serviceKey: r.serviceKey as MtlsServiceKey,
    label: r.label ?? '',
    subject: r.subject ?? '',
    issuer: r.issuer ?? '',
    validFrom: toIsoOrNull(r.validFrom),
    validTo,
    daysUntilExpiry,
    expired: daysUntilExpiry !== null ? daysUntilExpiry < 0 : false,
    fingerprintSha256: r.fingerprintSha256 ?? '',
    hasPrivateKey: Boolean((r.keyPemEnc ?? '').trim()),
    hasCaBundle: Boolean((r.caPem ?? '').trim()),
    enabled: Boolean(r.enabled),
    updatedAt: toIso(r.updatedAt),
  };
}

class MtlsCertificateManager {
  public async listCertificates(tenantId: string): Promise<MtlsCertSummary[]> {
    const rows = await mtlsRepo.list(tenantId);
    return rows.map(mapCertSummary);
  }

  public async upsertCertificate(
    tenantId: string,
    input: {
      serviceKey: MtlsServiceKey;
      label?: string;
      certPem: string;
      keyPem: string;
      caPem?: string;
      enabled?: boolean;
    },
  ): Promise<{ ok: true; cert: MtlsCertSummary } | { ok: false; error: string }> {
    const allowed: MtlsServiceKey[] = ['http_get', 'postgres', 'sql_query', 'sftp'];
    if (!allowed.includes(input.serviceKey)) {
      return { ok: false, error: `Servizio mTLS '${input.serviceKey}' non supportato.` };
    }

    const existing = await mtlsRepo.getByServiceKey(tenantId, input.serviceKey);

    const effectiveKeyPem =
      input.keyPem.trim() === MASKED_SECRET_SENTINEL && existing?.keyPemEnc
        ? decryptSecret(existing.keyPemEnc)
        : input.keyPem.trim();

    if (!effectiveKeyPem) {
      return { ok: false, error: 'La chiave privata PEM è obbligatoria per configurare mTLS.' };
    }

    const check = inspectX509CertificatePair(input.certPem, effectiveKeyPem, input.caPem);
    if (!check.ok) return { ok: false, error: check.error };

    const keyEnc = encryptSecret(effectiveKeyPem);
    const saved = await mtlsRepo.upsert(tenantId, {
      serviceKey: input.serviceKey,
      label: (input.label ?? input.serviceKey.toUpperCase()).trim(),
      certPem: input.certPem.trim(),
      keyPemEnc: keyEnc,
      caPem: (input.caPem ?? '').trim(),
      subject: check.subject,
      issuer: check.issuer,
      validFrom: toDateOrNull(check.validFrom),
      validTo: toDateOrNull(check.validTo),
      fingerprintSha256: check.fingerprintSha256,
      enabled: input.enabled !== false,
      updatedAt: new Date(),
    });

    return { ok: true, cert: mapCertSummary(saved) };
  }

  public async deleteCertificate(tenantId: string, serviceKey: MtlsServiceKey): Promise<boolean> {
    return mtlsRepo.delete(tenantId, serviceKey);
  }

  public async getRuntimeTlsOptions(
    tenantId: string,
    serviceKey: MtlsServiceKey,
  ): Promise<MtlsRuntimeTlsOptions | null> {
    const row = await mtlsRepo.getEnabledByServiceKey(tenantId, serviceKey);
    if (!row) return null;
    const cert = (row.certPem ?? '').trim();
    const key = decryptSecret(row.keyPemEnc ?? '').trim();
    const ca = (row.caPem ?? '').trim();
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
