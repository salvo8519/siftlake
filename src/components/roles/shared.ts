import type { PermissionCode, RoleRecord } from '../../types/collector';

export type PermissionGroupId = 'admin' | 'ops' | 'read';
export type RolesViewMode = 'matrix' | 'list';

export interface PermissionMeta {
  code: PermissionCode;
  group: PermissionGroupId;
  labelIt: string;
  labelEn: string;
  shortIt: string;
  shortEn: string;
  descIt: string;
  descEn: string;
}

export const PERMISSION_GROUPS: Array<{ id: PermissionGroupId; labelIt: string; labelEn: string }> = [
  { id: 'admin', labelIt: 'Amministrazione & Accessi', labelEn: 'Administration & Access' },
  { id: 'ops', labelIt: 'Operazioni & Pipeline', labelEn: 'Operations & Pipelines' },
  { id: 'read', labelIt: 'Consultazione & Monitoraggio', labelEn: 'Read & Monitoring' },
];

export const ALL_PERMISSIONS: PermissionMeta[] = [
  {
    code: 'roles:manage',
    group: 'admin',
    labelIt: 'Gestione Ruoli e Permessi',
    labelEn: 'Manage Roles & Permissions',
    shortIt: 'Ruoli',
    shortEn: 'Roles',
    descIt: 'Crea, modifica ed elimina ruoli e permessi della piattaforma.',
    descEn: 'Create, edit, and delete platform roles and permissions.',
  },
  {
    code: 'users:manage',
    group: 'admin',
    labelIt: 'Gestione Utenti',
    labelEn: 'Manage Users',
    shortIt: 'Utenti',
    shortEn: 'Users',
    descIt: 'Aggiunge, modifica, disattiva o elimina account utente.',
    descEn: 'Add, edit, disable, or delete user accounts.',
  },
  {
    code: 'apikeys:manage',
    group: 'admin',
    labelIt: 'Gestione Chiavi API',
    labelEn: 'Manage API Keys',
    shortIt: 'Chiavi API',
    shortEn: 'API Keys',
    descIt: 'Genera, configura e revoca chiavi di accesso API.',
    descEn: 'Generate, configure, and revoke API access keys.',
  },
  {
    code: 'connections:manage',
    group: 'ops',
    labelIt: 'Sorgenti & Connessioni',
    labelEn: 'Sources & Connections',
    shortIt: 'Connessioni',
    shortEn: 'Connections',
    descIt: 'Gestisce sorgenti dati, job di acquisizione e impostazioni di connessione.',
    descEn: 'Configure data sources, ingestion jobs, and connection settings.',
  },
  {
    code: 'pipeline:run',
    group: 'ops',
    labelIt: 'Esecuzione Pipeline & Quarantena',
    labelEn: 'Run Pipelines & Quarantine',
    shortIt: 'Pipeline',
    shortEn: 'Pipelines',
    descIt: 'Avvia acquisizioni, carica file e corregge i record in quarantena.',
    descEn: 'Run pipelines, upload files, and remediate quarantined records.',
  },
  {
    code: 'results:read',
    group: 'read',
    labelIt: 'Lettura Dataset & Risultati',
    labelEn: 'Read Datasets & Results',
    shortIt: 'Dataset',
    shortEn: 'Datasets',
    descIt: 'Consulta tutti i dataset pubblicati e i risultati acquisiti via console o API.',
    descEn: 'Query all published datasets and collected records via console or API.',
  },
  {
    code: 'runs:read',
    group: 'read',
    labelIt: 'Storico Esecuzioni & Archivio S3',
    labelEn: 'Execution History & S3 Archive',
    shortIt: 'Esecuzioni',
    shortEn: 'Runs',
    descIt: 'Consulta lo storico delle esecuzioni, i log di sistema e gli archivi grezzi S3.',
    descEn: 'Inspect execution history, engine logs, and archived raw S3 files.',
  },
  {
    code: 'quarantine:read',
    group: 'read',
    labelIt: 'Lettura Quarantena',
    labelEn: 'Read Quarantine',
    shortIt: 'Quarantena',
    shortEn: 'Quarantine',
    descIt: 'Visualizza i record scartati in quarantena e i relativi errori di validazione.',
    descEn: 'Inspect quarantined records and their validation errors.',
  },
];

export interface RoleFormState {
  name: string;
  code: string;
  description: string;
  permissions: PermissionCode[];
}

export const EMPTY_ROLE_FORM: RoleFormState = {
  name: '',
  code: '',
  description: '',
  permissions: ['results:read', 'runs:read', 'quarantine:read'],
};

export function isLockedSystemPermission(role: RoleRecord, perm: PermissionCode): boolean {
  return role.code === 'platform_admin' && (perm === 'roles:manage' || perm === 'users:manage');
}
