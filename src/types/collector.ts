export * from '../../shared/types/index.js';

export type ActiveSection =
  | 'dashboard'
  | 'sources'
  | 'jobs'
  | 'scheduler'
  | 'executions'
  | 'schemas'
  | 'datasets'
  | 'quarantine'
  | 'api'
  | 'connections'
  | 'users'
  | 'roles'
  | 'audit'
  | 'security_oidc'
  | 'security_kms'
  | 'security_mtls'
  | 'security_queue'
  | 'security_backups';

export type Locale = 'it' | 'en';
