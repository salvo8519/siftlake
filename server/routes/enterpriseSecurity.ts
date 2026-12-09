import type { Router } from 'express';
import { type BackupTarget, backupManager } from '../backups.js';
import { resolveOidcCallbackUrl } from '../http/envelope.js';
import { enterpriseKms } from '../kms.js';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import { type MtlsServiceKey, mtlsManager } from '../mtls.js';
import { natsQueue } from '../natsQueue.js';
import { oidcBroker } from '../oidc.js';
import type { RouteContext } from './context.js';

export function createEnterpriseSecurityRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { requireConsoleAuth, auditFromCtx } = deps;

  router.get('/api/admin/security/oidc', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per configurare SSO/OIDC.' });
      return;
    }
    res.json({
      config: await oidcBroker.getPublicConfig(ctx.tenantId),
      callbackUrl: resolveOidcCallbackUrl(req),
    });
  });

  router.put('/api/admin/security/oidc', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per salvare SSO/OIDC.' });
      return;
    }
    await oidcBroker.saveConfig(ctx.tenantId, req.body ?? {});
    await auditFromCtx(ctx, 'security.oidc_updated', 'oidc', ctx.tenantId, {
      enabled: Boolean(req.body?.enabled),
      providerPreset: req.body?.providerPreset,
      issuerUrl: req.body?.issuerUrl,
    });
    res.json({
      config: await oidcBroker.getPublicConfig(ctx.tenantId),
      callbackUrl: resolveOidcCallbackUrl(req),
    });
  });

  router.post('/api/admin/security/oidc/test', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti.' });
      return;
    }
    const issuerUrl =
      typeof req.body?.issuerUrl === 'string' && req.body.issuerUrl.trim()
        ? req.body.issuerUrl.trim()
        : (await oidcBroker.getConfig(ctx.tenantId)).issuerUrl;
    const disc = await oidcBroker.fetchDiscovery(issuerUrl);
    if (!disc.ok) {
      res.json({ ok: false, reachable: false, latencyMs: disc.latencyMs, message: disc.error });
      return;
    }
    res.json({
      ok: true,
      reachable: true,
      latencyMs: disc.latencyMs,
      message: `Discovery OIDC verificata (${disc.doc.issuer}) · JWKS: ${disc.doc.jwks_uri}`,
      discovery: disc.doc,
    });
  });

  router.get('/api/admin/security/kms', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per gestire KMS e chiavi.' });
      return;
    }
    res.json({ kms: await enterpriseKms.getPublicConfig(ctx.tenantId) });
  });

  router.put('/api/admin/security/kms', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per modificare KMS.' });
      return;
    }
    await enterpriseKms.saveConfig(ctx.tenantId, req.body ?? {});
    await auditFromCtx(ctx, 'security.kms_updated', 'kms', ctx.tenantId, {
      provider: req.body?.provider,
    });
    res.json({ kms: await enterpriseKms.getPublicConfig(ctx.tenantId) });
  });

  router.post('/api/admin/security/kms/test', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti.' });
      return;
    }
    const result = await enterpriseKms.testKmsProvider(ctx.tenantId);
    res.json({ result });
  });

  router.post('/api/admin/security/rotate-key', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per ruotare la Master Key.' });
      return;
    }
    const report = await enterpriseKms.rotateMasterKey(ctx.tenantId, ctx.user?.username ?? 'admin');
    await auditFromCtx(
      ctx,
      'security.master_key_rotated',
      'kms',
      `v${report.newVersion}`,
      report as unknown as Record<string, unknown>,
    );
    res.json({ report, kms: await enterpriseKms.getPublicConfig(ctx.tenantId) });
  });

  router.get('/api/admin/security/mtls', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti.' });
      return;
    }
    res.json({ certificates: await mtlsManager.listCertificates(ctx.tenantId) });
  });

  router.put('/api/admin/security/mtls/:serviceKey', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per caricare certificati mTLS.' });
      return;
    }
    const serviceKey = req.params.serviceKey as MtlsServiceKey;
    const saved = await mtlsManager.upsertCertificate(ctx.tenantId, {
      serviceKey,
      label: typeof req.body?.label === 'string' ? req.body.label : undefined,
      certPem: String(req.body?.certPem ?? ''),
      keyPem: String(req.body?.keyPem ?? ''),
      caPem: typeof req.body?.caPem === 'string' ? req.body.caPem : '',
      enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : true,
    });
    if (!saved.ok) {
      res.status(400).json({ error: saved.error });
      return;
    }
    await auditFromCtx(ctx, 'security.mtls_updated', 'mtls', serviceKey, {
      subject: saved.cert.subject,
      validTo: saved.cert.validTo,
      fingerprintSha256: saved.cert.fingerprintSha256,
    });
    res.json({
      certificate: saved.cert,
      certificates: await mtlsManager.listCertificates(ctx.tenantId),
    });
  });

  router.delete('/api/admin/security/mtls/:serviceKey', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti.' });
      return;
    }
    await mtlsManager.deleteCertificate(ctx.tenantId, req.params.serviceKey as MtlsServiceKey);
    await auditFromCtx(ctx, 'security.mtls_deleted', 'mtls', req.params.serviceKey);
    res.json({ ok: true, certificates: await mtlsManager.listCertificates(ctx.tenantId) });
  });

  router.get('/api/admin/queue', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const [config, metrics, jobs] = await Promise.all([
      natsQueue.getConfig(ctx.tenantId),
      natsQueue.getQueueMetrics(ctx.tenantId),
      natsQueue.listJobs(ctx.tenantId),
    ]);
    res.json({ config, metrics, jobs });
  });

  router.put('/api/admin/queue/config', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare NATS JetStream.' });
      return;
    }
    const config = await natsQueue.saveConfig(ctx.tenantId, req.body ?? {});
    await auditFromCtx(ctx, 'queue.config_updated', 'nats_jetstream', ctx.tenantId, {
      enabled: config.enabled,
      natsUrl: config.natsUrl,
      offloadThresholdMb: config.offloadThresholdMb,
    });
    res.json({ config });
  });

  router.post('/api/admin/queue/test', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per testare la coda worker.' });
      return;
    }
    const result = await natsQueue.testConnection(ctx.tenantId);
    res.json({ result });
  });

  router.post('/api/admin/queue/dispatch', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per accodare job ai worker.' });
      return;
    }
    const sourceId = String(req.body?.sourceId ?? '').trim();
    if (!sourceId) {
      res.status(400).json({ error: 'sourceId obbligatorio.' });
      return;
    }
    const payloadBytes = Math.max(0, Number(req.body?.payloadBytes ?? 0));
    const dispatched = await natsQueue.dispatchJob(ctx.tenantId, {
      sourceId,
      payloadBytes,
      payloadMeta: typeof req.body?.payloadMeta === 'object' && req.body.payloadMeta ? req.body.payloadMeta : {},
      actor: ctx.user?.username ?? 'operator',
    });
    await auditFromCtx(ctx, 'queue.job_dispatched', 'worker_job', dispatched.job.jobId, {
      sourceId,
      dispatchedViaJetStream: dispatched.dispatchedViaJetStream,
      status: dispatched.job.status,
    });
    res.status(202).json(dispatched);
  });

  router.post('/api/admin/queue/:jobId/replay', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per eseguire il replay dalla DLQ.' });
      return;
    }
    const replayed = await natsQueue.replayDlqJob(ctx.tenantId, req.params.jobId, ctx.user?.username ?? 'operator');
    if (!replayed.ok) {
      res.status(404).json({ error: replayed.error });
      return;
    }
    await auditFromCtx(ctx, 'queue.dlq_replayed', 'worker_job', req.params.jobId, {
      status: replayed.job.status,
      dispatchedViaJetStream: replayed.dispatchedViaJetStream,
    });
    res.json(replayed);
  });

  router.get('/api/admin/backups', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per consultare i backup.' });
      return;
    }
    res.json({ snapshots: await backupManager.listSnapshots(ctx.tenantId) });
  });

  router.post('/api/admin/backups/run', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per eseguire un backup cifrato.' });
      return;
    }
    const rawTarget = String(req.body?.target ?? 'full');
    const target: BackupTarget =
      rawTarget === 'postgres' || rawTarget === 'rustfs' || rawTarget === 'sqlite_console' ? rawTarget : 'full';
    const snapshot = await backupManager.createEncryptedBackup(ctx.tenantId, target, ctx.user?.username ?? 'admin');
    await auditFromCtx(ctx, 'backup.created', 'backup', snapshot.id, {
      target,
      sizeBytes: snapshot.sizeBytes,
      checksumSha256: snapshot.checksumSha256,
      keyVersion: snapshot.keyVersion,
    });
    res.status(201).json({ snapshot, snapshots: await backupManager.listSnapshots(ctx.tenantId) });
  });

  router.post('/api/admin/backups/:backupId/verify-restore', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per verificare il restore.' });
      return;
    }
    const verified = await backupManager.verifyBackupRestore(ctx.tenantId, req.params.backupId);
    if (!verified.ok) {
      res.status(422).json({ error: verified.error });
      return;
    }
    await auditFromCtx(ctx, 'backup.restore_verified', 'backup', req.params.backupId, {
      detail: verified.detail,
    });
    res.json({
      snapshot: verified.snapshot,
      detail: verified.detail,
      snapshots: await backupManager.listSnapshots(ctx.tenantId),
    });
  });

  return router;
}
