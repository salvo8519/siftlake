import type { Locale } from '../types/collector';

export function formatBytes(bytes: number | null | undefined, locale: Locale): string {
  const n = Number(bytes ?? 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const fmt = locale === 'it' ? 'it-IT' : 'en-US';
  if (n < 1024) return `${n.toLocaleString(fmt)} B`;
  const kb = n / 1024;
  if (kb < 1024) return `${kb.toLocaleString(fmt, { maximumFractionDigits: 1 })} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toLocaleString(fmt, { maximumFractionDigits: 2 })} MB`;
  const gb = mb / 1024;
  return `${gb.toLocaleString(fmt, { maximumFractionDigits: 2 })} GB`;
}

export function formatRunStatus(status: string | null | undefined, locale: Locale): string {
  const s = String(status ?? '').toUpperCase();
  if (locale === 'it') {
    if (s === 'SUCCESS') return 'Completata';
    if (s === 'PARTIAL') return 'Parziale';
    if (s === 'FAILED') return 'Fallita';
    if (s === 'SKIPPED') return 'Saltata';
    if (s === 'RUNNING') return 'In corso';
    if (s === 'NEVER') return 'Mai eseguita';
  } else {
    if (s === 'SUCCESS') return 'Completed';
    if (s === 'PARTIAL') return 'Partial';
    if (s === 'FAILED') return 'Failed';
    if (s === 'SKIPPED') return 'Skipped';
    if (s === 'RUNNING') return 'Running';
    if (s === 'NEVER') return 'Never run';
  }
  return s || '—';
}

export function formatQuarantineStatus(status: string | null | undefined, locale: Locale): string {
  const s = String(status ?? '').toUpperCase();
  if (locale === 'it') {
    if (s === 'OPEN') return 'Aperta';
    if (s === 'RESOLVED') return 'Risolta';
    if (s === 'IGNORED') return 'Ignorata';
  } else {
    if (s === 'OPEN') return 'Open';
    if (s === 'RESOLVED') return 'Resolved';
    if (s === 'IGNORED') return 'Ignored';
  }
  return s || '—';
}

export function formatTransformLabel(op: string | null | undefined, locale: Locale): string {
  const key = String(op ?? 'none').toLowerCase();
  if (locale === 'it') {
    switch (key) {
      case 'none':
        return 'Nessuna';
      case 'trim':
        return 'Rimuovi spazi';
      case 'uppercase':
        return 'Maiuscolo';
      case 'lowercase':
        return 'Minuscolo';
      case 'eu_date':
        return 'Data europea (GG/MM/AAAA)';
      case 'eu_decimal':
        return 'Numero europeo (1.234,56)';
      case 'default':
        return 'Valore predefinito';
      default:
        return key;
    }
  }
  switch (key) {
    case 'none':
      return 'None';
    case 'trim':
      return 'Trim whitespace';
    case 'uppercase':
      return 'Uppercase';
    case 'lowercase':
      return 'Lowercase';
    case 'eu_date':
      return 'EU Date (DD/MM/YYYY)';
    case 'eu_decimal':
      return 'EU Decimal (1.234,56)';
    case 'default':
      return 'Default value';
    default:
      return key;
  }
}

export function formatDuplicateStrategy(strategy: string | null | undefined, locale: Locale): string {
  const s = String(strategy ?? 'last_wins').toLowerCase();
  if (locale === 'it') {
    if (s === 'last_wins') return 'Mantieni ultimo';
    if (s === 'first_wins') return 'Mantieni primo';
    if (s === 'quarantine') return 'Invia in quarantena';
  } else {
    if (s === 'last_wins') return 'Keep latest';
    if (s === 'first_wins') return 'Keep first';
    if (s === 'quarantine') return 'Send to quarantine';
  }
  return s;
}

export function formatDriftPolicy(policy: string | null | undefined, locale: Locale): string {
  const p = String(policy ?? 'IGNORE_EXTRA').toUpperCase();
  if (locale === 'it') {
    if (p === 'STRICT') return 'Rigida (blocca colonne extra)';
    if (p === 'IGNORE_EXTRA') return 'Ignora colonne extra';
    if (p === 'FLEX') return 'Flessibile (salva colonne extra)';
  } else {
    if (p === 'STRICT') return 'Strict (block extra columns)';
    if (p === 'IGNORE_EXTRA') return 'Ignore extra columns';
    if (p === 'FLEX') return 'Flexible (preserve extra columns)';
  }
  return p;
}

export function formatDriftPolicyShort(policy: string | null | undefined, locale: Locale): string {
  const p = String(policy ?? 'IGNORE_EXTRA').toUpperCase();
  if (locale === 'it') {
    if (p === 'STRICT') return 'Rigida';
    if (p === 'IGNORE_EXTRA') return 'Ignora extra';
    if (p === 'FLEX') return 'Flessibile';
  } else {
    if (p === 'STRICT') return 'Strict';
    if (p === 'IGNORE_EXTRA') return 'Ignore extra';
    if (p === 'FLEX') return 'Flexible';
  }
  return p;
}

export function formatWebhookEvent(ev: string, locale: Locale): string {
  if (locale === 'it') {
    switch (ev) {
      case 'pipeline.failed':
        return 'Pipeline fallita';
      case 'pipeline.partial':
        return 'Pipeline completata con anomalie';
      case 'pipeline.completed':
        return 'Pipeline completata';
      case 'quarantine.threshold':
        return 'Soglia quarantena superata';
      case 'security.auth_failed':
        return 'Tentativo accesso non autorizzato';
      default:
        return ev;
    }
  }
  switch (ev) {
    case 'pipeline.failed':
      return 'Pipeline failed';
    case 'pipeline.partial':
      return 'Pipeline completed with anomalies';
    case 'pipeline.completed':
      return 'Pipeline completed';
    case 'quarantine.threshold':
      return 'Quarantine threshold exceeded';
    case 'security.auth_failed':
      return 'Unauthorized access attempt';
    default:
      return ev;
  }
}

export function formatEngineComponent(component: string | null | undefined, locale: Locale): string {
  const c = String(component ?? '').toLowerCase();
  if (locale === 'it') {
    if (c === 'go-collector') return 'Raccoglitore';
    if (c === 'rust-engine') return 'Motore Dati';
    if (c === 'console') return 'Console';
    if (c === 'scheduler') return 'Scheduler';
  } else {
    if (c === 'go-collector') return 'Collector';
    if (c === 'rust-engine') return 'Data Engine';
    if (c === 'console') return 'Console';
    if (c === 'scheduler') return 'Scheduler';
  }
  return component || '—';
}

export function formatAuditAction(action: string, locale: Locale): string {
  const mapIt: Record<string, string> = {
    'auth.login': 'Accesso eseguito',
    'auth.demo_login': 'Accesso rapido',
    'auth.login_failed': 'Tentativo di accesso fallito',
    'auth.oidc_login': 'Accesso SSO (OIDC)',
    'auth.logout': 'Disconnessione eseguita',
    'auth.bootstrap': 'Configurazione iniziale amministratore',
    'auth.session.revoke': 'Sessione revocata',
    'auth.sessions.revoke_others': 'Altre sessioni revocate',
    'session.revoked': 'Sessione revocata',
    'session.revoked_others': 'Altre sessioni revocate',
    'source.create': 'Sorgente creata',
    'source.created': 'Sorgente creata',
    'source.update': 'Sorgente aggiornata',
    'source.updated': 'Sorgente aggiornata',
    'source.delete': 'Sorgente eliminata',
    'source.deleted': 'Sorgente eliminata',
    'source.run': 'Pipeline sorgente eseguita',
    'source.run_all': 'Esecuzione globale pipeline',
    'source.bulk_run': 'Esecuzione multipla sorgenti',
    'source.bulk_enable': 'Sorgenti attivate in blocco',
    'source.bulk_disable': 'Sorgenti disattivate in blocco',
    'source.bulk_delete': 'Sorgenti eliminate in blocco',
    'source.mapping.update': 'Mapping colonne aggiornato',
    'source.mapping_updated': 'Mapping colonne aggiornato',
    'source.payload.update': 'File sorgente aggiornato',
    'source.payload_updated': 'File sorgente aggiornato',
    'source.lock.toggle': 'Stato blocco sorgente modificato',
    'source.lock_toggled': 'Stato blocco sorgente modificato',
    'pipeline.triggered': 'Pipeline eseguita',
    'pipeline.scheduled_run': 'Esecuzione pianificata pipeline',
    'pipeline.webhook_push': 'Ingestione ricevuta via webhook',
    'job.create': 'Job creato',
    'job.created': 'Job creato',
    'job.update': 'Job aggiornato',
    'job.updated': 'Job aggiornato',
    'job.delete': 'Job eliminato',
    'job.deleted': 'Job eliminato',
    'job.run': 'Job eseguito',
    'job.triggered': 'Job eseguito',
    'job.scheduled_run': 'Esecuzione pianificata job',
    'scheduler.toggle': 'Motore Scheduler aggiornato',
    'scheduler.toggled': 'Motore Scheduler aggiornato',
    'schema.create': 'Schema dataset creato',
    'schema.created': 'Schema dataset creato',
    'schema.update': 'Schema dataset aggiornato',
    'schema.updated': 'Schema dataset aggiornato',
    'schema.delete': 'Schema dataset eliminato',
    'schema.deleted': 'Schema dataset eliminato',
    'schema.backfill': 'Backfill schema eseguito',
    'schema.backfill_executed': 'Backfill schema eseguito',
    'quarantine.remediate': 'Record in quarantena rettificato',
    'quarantine.reprocessed': 'Record in quarantena rettificato',
    'quarantine.ignore': 'Anomalia quarantena ignorata',
    'quarantine.ignored': 'Anomalia quarantena ignorata',
    'quarantine.bulk_ignore': 'Anomalie quarantena ignorate in blocco',
    'quarantine.bulk_ignored': 'Anomalie quarantena ignorate in blocco',
    'connections.update': 'Connessioni aggiornate',
    'connections.updated': 'Connessioni aggiornate',
    'connections.reset': 'Connessioni ripristinate',
    'webhook.create': 'Webhook creato',
    'webhook.created': 'Webhook creato',
    'webhook.update': 'Webhook aggiornato',
    'webhook.updated': 'Webhook aggiornato',
    'webhook.delete': 'Webhook eliminato',
    'webhook.deleted': 'Webhook eliminato',
    'webhook.tested': 'Test webhook eseguito',
    'apikey.create': 'Chiave API generata',
    'apikey.created': 'Chiave API generata',
    'apikey.revoke': 'Chiave API revocata',
    'apikey.revoked': 'Chiave API revocata',
    'apikey.rotated': 'Chiave API ruotata',
    'apikey.rate_limit.update': 'Limiti chiave API aggiornati',
    'apikey.rate_limit_updated': 'Limiti chiave API aggiornati',
    'user.create': 'Utente creato',
    'user.created': 'Utente creato',
    'user.update': 'Utente aggiornato',
    'user.updated': 'Utente aggiornato',
    'user.delete': 'Utente eliminato',
    'user.deleted': 'Utente eliminato',
    'role.create': 'Ruolo creato',
    'role.created': 'Ruolo creato',
    'role.update': 'Ruolo aggiornato',
    'role.updated': 'Ruolo aggiornato',
    'role.delete': 'Ruolo eliminato',
    'role.deleted': 'Ruolo eliminato',
    'security.oidc.update': 'Configurazione SSO aggiornata',
    'security.oidc_updated': 'Configurazione SSO aggiornata',
    'security.kms.update': 'Configurazione chiavi aggiornata',
    'security.kms_updated': 'Configurazione chiavi aggiornata',
    'security.kms.rotate': 'Rotazione chiavi eseguita',
    'security.master_key_rotated': 'Rotazione chiave master eseguita',
    'security.mtls.create': 'Certificato mTLS caricato',
    'security.mtls_updated': 'Certificato mTLS aggiornato',
    'security.mtls.delete': 'Certificato mTLS rimosso',
    'security.mtls_deleted': 'Certificato mTLS rimosso',
    'security.queue.update': 'Configurazione coda aggiornata',
    'queue.config_updated': 'Configurazione coda aggiornata',
    'queue.job_dispatched': 'Job accodato su NATS',
    'queue.dlq_replayed': 'Job DLQ rieseguito',
    'security.backup.create': 'Backup cifrato creato',
    'backup.created': 'Backup cifrato creato',
    'security.backup.verify': 'Ripristino backup verificato',
    'backup.restore_verified': 'Ripristino backup verificato',
  };

  const mapEn: Record<string, string> = {
    'auth.login': 'User signed in',
    'auth.demo_login': 'Quick sign-in',
    'auth.login_failed': 'Failed sign-in attempt',
    'auth.oidc_login': 'SSO (OIDC) sign-in',
    'auth.logout': 'User signed out',
    'auth.bootstrap': 'Initial admin setup',
    'auth.session.revoke': 'Session revoked',
    'auth.sessions.revoke_others': 'Other sessions revoked',
    'session.revoked': 'Session revoked',
    'session.revoked_others': 'Other sessions revoked',
    'source.create': 'Source created',
    'source.created': 'Source created',
    'source.update': 'Source updated',
    'source.updated': 'Source updated',
    'source.delete': 'Source deleted',
    'source.deleted': 'Source deleted',
    'source.run': 'Source pipeline executed',
    'source.run_all': 'All pipelines executed',
    'source.bulk_run': 'Bulk source execution',
    'source.bulk_enable': 'Sources bulk enabled',
    'source.bulk_disable': 'Sources bulk disabled',
    'source.bulk_delete': 'Sources bulk deleted',
    'source.mapping.update': 'Column mapping updated',
    'source.mapping_updated': 'Column mapping updated',
    'source.payload.update': 'Source file updated',
    'source.payload_updated': 'Source file updated',
    'source.lock.toggle': 'Source lock state changed',
    'source.lock_toggled': 'Source lock state changed',
    'pipeline.triggered': 'Pipeline executed',
    'pipeline.scheduled_run': 'Scheduled pipeline run',
    'pipeline.webhook_push': 'Inbound webhook ingested',
    'job.create': 'Job created',
    'job.created': 'Job created',
    'job.update': 'Job updated',
    'job.updated': 'Job updated',
    'job.delete': 'Job deleted',
    'job.deleted': 'Job deleted',
    'job.run': 'Job executed',
    'job.triggered': 'Job executed',
    'job.scheduled_run': 'Scheduled job run',
    'scheduler.toggle': 'Scheduler engine toggled',
    'scheduler.toggled': 'Scheduler engine toggled',
    'schema.create': 'Dataset schema created',
    'schema.created': 'Dataset schema created',
    'schema.update': 'Dataset schema updated',
    'schema.updated': 'Dataset schema updated',
    'schema.delete': 'Dataset schema deleted',
    'schema.deleted': 'Dataset schema deleted',
    'schema.backfill': 'Schema backfill executed',
    'schema.backfill_executed': 'Schema backfill executed',
    'quarantine.remediate': 'Quarantine record remediated',
    'quarantine.reprocessed': 'Quarantine record remediated',
    'quarantine.ignore': 'Quarantine anomaly ignored',
    'quarantine.ignored': 'Quarantine anomaly ignored',
    'quarantine.bulk_ignore': 'Quarantine anomalies bulk ignored',
    'quarantine.bulk_ignored': 'Quarantine anomalies bulk ignored',
    'connections.update': 'Connections updated',
    'connections.updated': 'Connections updated',
    'connections.reset': 'Connections reset',
    'webhook.create': 'Webhook created',
    'webhook.created': 'Webhook created',
    'webhook.update': 'Webhook updated',
    'webhook.updated': 'Webhook updated',
    'webhook.delete': 'Webhook deleted',
    'webhook.deleted': 'Webhook deleted',
    'webhook.tested': 'Webhook test delivered',
    'apikey.create': 'API key generated',
    'apikey.created': 'API key generated',
    'apikey.revoke': 'API key revoked',
    'apikey.revoked': 'API key revoked',
    'apikey.rotated': 'API key rotated',
    'apikey.rate_limit.update': 'API key limits updated',
    'apikey.rate_limit_updated': 'API key limits updated',
    'user.create': 'User created',
    'user.created': 'User created',
    'user.update': 'User updated',
    'user.updated': 'User updated',
    'user.delete': 'User deleted',
    'user.deleted': 'User deleted',
    'role.create': 'Role created',
    'role.created': 'Role created',
    'role.update': 'Role updated',
    'role.updated': 'Role updated',
    'role.delete': 'Role deleted',
    'role.deleted': 'Role deleted',
    'security.oidc.update': 'SSO configuration updated',
    'security.oidc_updated': 'SSO configuration updated',
    'security.kms.update': 'Key manager updated',
    'security.kms_updated': 'Key manager updated',
    'security.kms.rotate': 'Encryption keys rotated',
    'security.master_key_rotated': 'Master key rotated',
    'security.mtls.create': 'mTLS certificate uploaded',
    'security.mtls_updated': 'mTLS certificate updated',
    'security.mtls.delete': 'mTLS certificate deleted',
    'security.mtls_deleted': 'mTLS certificate deleted',
    'security.queue.update': 'Queue configuration updated',
    'queue.config_updated': 'Queue configuration updated',
    'queue.job_dispatched': 'Job dispatched to NATS',
    'queue.dlq_replayed': 'DLQ job replayed',
    'security.backup.create': 'Encrypted backup created',
    'backup.created': 'Encrypted backup created',
    'security.backup.verify': 'Backup restore verified',
    'backup.restore_verified': 'Backup restore verified',
  };

  const dict = locale === 'it' ? mapIt : mapEn;
  if (dict[action]) return dict[action];
  return action.replace(/[._]/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatRecordPreviewSummary(obj: Record<string, unknown> | undefined | null): string {
  if (!obj || typeof obj !== 'object') return '—';
  const entries = Object.entries(obj);
  if (entries.length === 0) return '—';
  return (
    entries
      .slice(0, 4)
      .map(([k, v]) => `${k}: ${v === null || v === undefined || v === '' ? '—' : String(v)}`)
      .join(' · ') + (entries.length > 4 ? ` (+${entries.length - 4})` : '')
  );
}

export function formatPermissionLabel(code: string, locale: Locale): string {
  const it: Record<string, string> = {
    'roles:manage': 'Gestione ruoli e permessi',
    'users:manage': 'Gestione utenti',
    'apikeys:manage': 'Gestione chiavi API',
    'connections:manage': 'Gestione connessioni e sorgenti',
    'pipeline:run': 'Esecuzione pipeline e rettifiche',
    'results:read': 'Consultazione dataset e risultati',
    'runs:read': 'Consultazione storico esecuzioni',
    'quarantine:read': 'Consultazione anomalie in quarantena',
  };
  const en: Record<string, string> = {
    'roles:manage': 'Manage roles & permissions',
    'users:manage': 'Manage users',
    'apikeys:manage': 'Manage API keys',
    'connections:manage': 'Manage connections & sources',
    'pipeline:run': 'Run pipelines & remediations',
    'results:read': 'Read datasets & results',
    'runs:read': 'Read execution history',
    'quarantine:read': 'Read quarantine anomalies',
  };
  const map = locale === 'it' ? it : en;
  return map[code] ?? code;
}

export function formatRoleLabel(roleCode: string, locale: Locale): string {
  const it: Record<string, string> = {
    platform_admin: 'Admin Piattaforma',
    user_admin: 'Admin Utenti',
    operator: 'Operatore',
    viewer: 'Sola Lettura',
  };
  const en: Record<string, string> = {
    platform_admin: 'Platform Admin',
    user_admin: 'User Admin',
    operator: 'Operator',
    viewer: 'Viewer',
  };
  const map = locale === 'it' ? it : en;
  return map[roleCode] ?? roleCode;
}
