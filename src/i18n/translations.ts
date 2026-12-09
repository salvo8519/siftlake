import type { Locale } from '../types/collector';

export interface TranslationDictionary {
  brand: string;
  common: {
    refresh: string;
    cancel: string;
    confirm: string;
    save: string;
    saving: string;
    delete: string;
    edit: string;
    actions: string;
    search: string;
    all: string;
    loading: string;
    noData: string;
    active: string;
    paused: string;
    disabled: string;
    close: string;
    exportCsv: string;
    exportJson: string;
  };
  nav: {
    operationsGroup: string;
    governanceGroup: string;
    securityGroup: string;
    dashboard: string;
    sources: string;
    jobs: string;
    scheduler: string;
    executions: string;
    schemas: string;
    datasets: string;
    quarantine: string;
    connections: string;
    api: string;
    users: string;
    roles: string;
    audit: string;
    security_oidc: string;
    security_kms: string;
    security_mtls: string;
    security_queue: string;
    security_backups: string;
  };
  titles: {
    dashboard: string;
    sources: string;
    jobs: string;
    scheduler: string;
    executions: string;
    schemas: string;
    datasets: string;
    quarantine: string;
    connections: string;
    api: string;
    users: string;
    roles: string;
    audit: string;
    security_oidc: string;
    security_kms: string;
    security_mtls: string;
    security_queue: string;
    security_backups: string;
  };
  shell: {
    languageLabel: string;
    openMenuAria: string;
    closeMenuAria: string;
    signOut: string;
    runAllCta: string;
    runningCta: string;
    densityLabel: string;
    densityCompact: string;
    densityComfortable: string;
    commandTrigger: string;
  };
  commandPalette: {
    placeholder: string;
    groupNavigation: string;
    groupActions: string;
    groupSources: string;
    actionRunAll: string;
    actionToggleDensity: string;
    actionToggleScheduler: string;
    emptyResults: string;
    hintNavigate: string;
    hintSelect: string;
    hintClose: string;
  };
  scheduler: {
    label: string;
    active: string;
    paused: string;
    nextRun: string;
    noScheduled: string;
    pauseBtn: string;
    resumeBtn: string;
    colNextRun: string;
    runningNow: string;
  };
  bulk: {
    selectedCount: string;
    clearSelection: string;
    runSelected: string;
    pauseSelected: string;
    resumeSelected: string;
    deleteSelected: string;
    deleteConfirmTitle: string;
    deleteConfirmDesc: string;
    ignoreSelected: string;
    ignoreConfirmTitle: string;
    ignoreConfirmDesc: string;
  };
  dashboard: {
    heading: string;
    subtitle: string;
    kpiActiveSources: string;
    kpiSuccessRate: string;
    kpiDatasetRows: string;
    kpiOpenQuarantine: string;
    kpiRustfsObjects: string;
    chartTitle: string;
    chartEmpty: string;
    sourcesHealthTitle: string;
    recentRunsTitle: string;
    recentAuditTitle: string;
    colSource: string;
    colConnector: string;
    colSchedule: string;
    colLastStatus: string;
    colQuarantine: string;
    runNow: string;
    openSources: string;
    openQuarantine: string;
  };
  sources: {
    heading: string;
    subtitle: string;
    newSourceBtn: string;
    runAllBtn: string;
    tabSources: string;
    tabRuns: string;
    tabRustfs: string;
    tabLogs: string;
    searchPlaceholder: string;
    colSource: string;
    colConnector: string;
    colTarget: string;
    colSchedule: string;
    colStatus: string;
    colLastRun: string;
    actionRun: string;
    actionEdit: string;
    actionMapping: string;
    actionPayload: string;
    actionToggleLock: string;
    actionReleaseLock: string;
    actionPause: string;
    actionResume: string;
    actionDelete: string;
    drawerCreateTitle: string;
    drawerCreateSubtitle: string;
    drawerEditTitle: string;
    drawerEditSubtitle: string;
    drawerPayloadTitle: string;
    drawerPayloadSubtitle: string;
    fieldId: string;
    fieldName: string;
    fieldDesc: string;
    fieldConnector: string;
    fieldFormat: string;
    fieldTarget: string;
    fieldSchedule: string;
    fieldEndpoint: string;
    fieldBatchSize: string;
    fieldEnabled: string;
    fieldInitialPayload: string;
    filenameLabel: string;
    uploadFileBtn: string;
    savePayloadBtn: string;
    deleteConfirmTitle: string;
    deleteConfirmDesc: string;
    lockedBadge: string;
    lastExecTitle: string;
    colRunId: string;
    colRows: string;
    colSha: string;
    colFinished: string;
  };
  datasets: {
    heading: string;
    subtitle: string;
    tabRealEstate: string;
    tabInfrastructure: string;
    searchPlaceholder: string;
    filterMunicipality: string;
    filterCategory: string;
    colCode: string;
    colMunicipality: string;
    colZone: string;
    colType: string;
    colArea: string;
    colPrice: string;
    colQuoteDate: string;
    colContractor: string;
    colCategory: string;
    colProgress: string;
    colBudget: string;
    colReportedAt: string;
    colRun: string;
    emptyTable: string;
  };
  quarantine: {
    heading: string;
    subtitle: string;
    filterAll: string;
    filterOpen: string;
    filterResolved: string;
    filterIgnored: string;
    searchPlaceholder: string;
    colId: string;
    colSource: string;
    colError: string;
    colStatus: string;
    colCreated: string;
    actionRemediate: string;
    actionIgnore: string;
    drawerTitle: string;
    drawerSubtitle: string;
    jsonEditorLabel: string;
    noteLabel: string;
    notePlaceholder: string;
    reprocessBtn: string;
    reprocessingBtn: string;
    ignoreConfirmTitle: string;
    ignoreConfirmDesc: string;
    ignoreReasonLabel: string;
    ignoreReasonPlaceholder: string;
    emptyList: string;
  };
  audit: {
    heading: string;
    subtitle: string;
    searchPlaceholder: string;
    actionFilterAll: string;
    noPermission: string;
    colTime: string;
    colActor: string;
    colRole: string;
    colAction: string;
    colResource: string;
    colDetail: string;
    emptyList: string;
    inspectDetail: string;
    drawerTitle: string;
    verifyChainBtn: string;
    verifyingChainBtn: string;
    chainValidLabel: string;
    chainBrokenLabel: string;
    hashLabel: string;
  };
  sessions: {
    triggerLabel: string;
    drawerTitle: string;
    drawerSubtitle: string;
    revokeOthersBtn: string;
    scopeMine: string;
    scopeAll: string;
    colUser: string;
    colIp: string;
    colLastSeen: string;
    colStatus: string;
    currentLabel: string;
    revokeAction: string;
    emptyList: string;
  };
  webhooks: {
    tabLabel: string;
    heading: string;
    subtitle: string;
    newBtn: string;
    colName: string;
    colUrl: string;
    colEvents: string;
    colSecret: string;
    colStatus: string;
    signedLabel: string;
    unsignedLabel: string;
    actionTest: string;
    actionEdit: string;
    actionToggle: string;
    actionDelete: string;
    deliveriesTitle: string;
    colEvent: string;
    colHttp: string;
    colLatency: string;
    colDeliveredAt: string;
    drawerCreateTitle: string;
    drawerEditTitle: string;
    drawerSubtitle: string;
    fieldName: string;
    fieldUrl: string;
    fieldSecret: string;
    fieldSecretHint: string;
    fieldEvents: string;
    fieldEnabled: string;
    deleteConfirmTitle: string;
    deleteConfirmDesc: string;
    emptyWebhooks: string;
    emptyDeliveries: string;
    sloTitle: string;
    promLabel: string;
    copyPromBtn: string;
    openPromBtn: string;
  };
  connections: {
    heading: string;
    subtitle: string;
    saveBtn: string;
    savingBtn: string;
    testAllBtn: string;
    testingBtn: string;
    resetBtn: string;
    resetConfirmTitle: string;
    resetConfirmDesc: string;
    viewerReadOnly: string;
    yamlTitle: string;
    yamlNote: string;
    updatedAt: string;
    copyYaml: string;
    copied: string;
    downloadYaml: string;
    diagnosticsTitle: string;
    testHint: string;
    testBtnPrefix: string;
    loading: string;
  };
  usersView: {
    heading: string;
    subtitle: string;
    newUserBtn: string;
    searchPlaceholder: string;
    roleFilterAll: string;
    noPermission: string;
    colUser: string;
    colUsername: string;
    colRole: string;
    colStatus: string;
    colCreated: string;
    colActions: string;
    activeLabel: string;
    disabledLabel: string;
    editBtn: string;
    deleteBtn: string;
    deleteConfirmTitle: string;
    deleteConfirmDesc: string;
    drawerCreateTitle: string;
    drawerCreateSubtitle: string;
    drawerEditTitle: string;
    drawerEditSubtitle: string;
    fullNameLabel: string;
    usernameLabel: string;
    emailLabel: string;
    roleLabel: string;
    passwordLabel: string;
    passwordOptionalHint: string;
    activeCheckbox: string;
    cancelBtn: string;
    saveBtn: string;
    creatingBtn: string;
    emptyList: string;
    loading: string;
  };
  rolesView: {
    heading: string;
    subtitle: string;
    newRoleBtn: string;
    searchPlaceholder: string;
    noPermission: string;
    readOnlyHint: string;
    colRole: string;
    colCode: string;
    colPermissions: string;
    colUsers: string;
    colType: string;
    colActions: string;
    systemLabel: string;
    customLabel: string;
    editBtn: string;
    deleteBtn: string;
    deleteConfirmTitle: string;
    deleteConfirmDesc: string;
    drawerCreateTitle: string;
    drawerCreateSubtitle: string;
    drawerEditTitle: string;
    drawerEditSubtitle: string;
    nameLabel: string;
    codeLabel: string;
    descriptionLabel: string;
    permissionsLabel: string;
    cancelBtn: string;
    saveBtn: string;
    savingBtn: string;
    emptyList: string;
    loading: string;
  };
  apiView: {
    heading: string;
    subtitle: string;
    tabScalar: string;
    tabPlayground: string;
    tabApiKeys: string;
    newApiKeyBtn: string;
    openapiJsonBtn: string;
    openScalarNewBtn: string;
    contractVersionLabel: string;
    envelopeSpecLabel: string;
    endpointLabel: string;
    authModeLabel: string;
    useSessionAuth: string;
    useApiKeyAuth: string;
    apiKeyPlaceholder: string;
    sendRequestBtn: string;
    sendingBtn: string;
    queryParamsTitle: string;
    curlTitle: string;
    copyCurl: string;
    copiedCurl: string;
    responseEnvelopeTitle: string;
    noResponseYet: string;
    headersSummary: string;
    triggerSourceLabel: string;
    pageLabel: string;
    pageSizeLabel: string;
    searchLabel: string;
    statusFilterLabel: string;
    sourceFilterLabel: string;
    municipalityLabel: string;
    categoryLabel: string;
    keyNameLabel: string;
    keyScopesLabel: string;
    mintKeyBtn: string;
    plaintextBannerTitle: string;
    plaintextBannerHint: string;
    copyKeyBtn: string;
    copiedKeyBtn: string;
    revokeBtn: string;
    revokeConfirmTitle: string;
    revokeConfirmDesc: string;
    revokedLabel: string;
    activeLabel: string;
    emptyKeys: string;
  };
  jobsView: {
    heading: string;
    subtitle: string;
    newJobBtn: string;
    searchPlaceholder: string;
    allModes: string;
    modeLatest: string;
    modeIncremental: string;
    modeAggregate: string;
    colJob: string;
    colSource: string;
    colCronNext: string;
    colMode: string;
    colRegexFormats: string;
    colStatus: string;
    colLastRun: string;
    actionRun: string;
    actionEdit: string;
    actionPause: string;
    actionResume: string;
    actionDelete: string;
    drawerCreateTitle: string;
    drawerEditTitle: string;
    drawerSubtitle: string;
    fieldName: string;
    fieldDesc: string;
    fieldSource: string;
    fieldCron: string;
    fieldMode: string;
    fieldBasePath: string;
    fieldRecursive: string;
    fieldIncludeRegex: string;
    fieldExcludeRegex: string;
    fieldFormats: string;
    fieldDelimiter: string;
    fieldExcelSheet: string;
    fieldSkipRows: string;
    fieldUnpackArchives: string;
    fieldRetryMax: string;
    fieldTimeout: string;
    fieldEnabled: string;
    testRegexBtn: string;
    testingRegexBtn: string;
    previewSummary: string;
    deleteConfirmTitle: string;
    deleteConfirmDesc: string;
  };
  schemasView: {
    heading: string;
    subtitle: string;
    newSchemaBtn: string;
    searchPlaceholder: string;
    colSchema: string;
    colVersion: string;
    colPrimaryKey: string;
    colFields: string;
    colDrift: string;
    colQualityGate: string;
    colRecords: string;
    actionEdit: string;
    actionDelete: string;
    drawerCreateTitle: string;
    drawerEditTitle: string;
    drawerSubtitle: string;
    inferTitle: string;
    inferHint: string;
    inferBtn: string;
    inferringBtn: string;
    fieldId: string;
    fieldName: string;
    fieldDesc: string;
    fieldDriftPolicy: string;
    sectionFields: string;
    addFieldBtn: string;
    sectionPrimaryKey: string;
    sectionQualityGate: string;
    fieldMaxQuarantinePct: string;
    fieldMinRows: string;
    fieldDuplicateStrategy: string;
    sectionCrossRules: string;
    addRuleBtn: string;
    deleteConfirmTitle: string;
    deleteConfirmDesc: string;
    systemBadge: string;
    customBadge: string;
  };
  mappingDrawer: {
    title: string;
    subtitle: string;
    autoMatchBtn: string;
    detectedColsLabel: string;
    noDetectedCols: string;
    colTargetField: string;
    colSourceColumn: string;
    colTransform: string;
    colDefaultValue: string;
    saveMappingBtn: string;
    noSchemaWarning: string;
  };
}

export const TRANSLATIONS: Record<Locale, TranslationDictionary> = {
  it: {
    brand: 'SiftLake',
    common: {
      refresh: 'Aggiorna',
      cancel: 'Annulla',
      confirm: 'Conferma',
      save: 'Salva',
      saving: 'Salvataggio...',
      delete: 'Elimina',
      edit: 'Modifica',
      actions: 'Azioni',
      search: 'Cerca...',
      all: 'Tutti',
      loading: 'Caricamento...',
      noData: 'Nessun dato disponibile.',
      active: 'ATTIVA',
      paused: 'IN PAUSA',
      disabled: 'DISATTIVO',
      close: 'Chiudi',
      exportCsv: 'Esporta CSV',
      exportJson: 'Esporta JSON',
    },
    nav: {
      operationsGroup: 'Operazioni',
      governanceGroup: 'Governance',
      securityGroup: 'Sicurezza',
      dashboard: 'Dashboard',
      sources: 'Sorgenti',
      jobs: 'Job',
      scheduler: 'Scheduler',
      executions: 'Esecuzioni',
      schemas: 'Schemi',
      datasets: 'Dataset',
      quarantine: 'Quarantena',
      connections: 'Connessioni',
      api: 'API',
      users: 'Utenti',
      roles: 'Ruoli',
      audit: 'Audit Log',
      security_oidc: 'SSO / OIDC',
      security_kms: 'Chiavi & KMS',
      security_mtls: 'Certificati mTLS',
      security_queue: 'Coda Asincrona',
      security_backups: 'Backup & Ripristino',
    },
    titles: {
      dashboard: 'Dashboard Operativa',
      sources: 'Sorgenti',
      jobs: 'Job di Estrazione',
      scheduler: 'Scheduler Cron',
      executions: 'Monitor Esecuzioni',
      schemas: 'Schemi',
      datasets: 'Dataset',
      quarantine: 'Quarantena & Rettifica',
      connections: 'Connessioni',
      api: 'API Management',
      users: 'Gestione Utenti',
      roles: 'Ruoli',
      audit: 'Audit Log',
      security_oidc: 'SSO / OIDC',
      security_kms: 'Chiavi & KMS',
      security_mtls: 'Certificati mTLS',
      security_queue: 'Coda Asincrona',
      security_backups: 'Backup & Ripristino',
    },
    shell: {
      languageLabel: 'Lingua',
      openMenuAria: 'Apri menu',
      closeMenuAria: 'Chiudi menu',
      signOut: 'Esci',
      runAllCta: 'Esegui Pipeline',
      runningCta: 'Esecuzione...',
      densityLabel: 'Densità tabella',
      densityCompact: 'Compatta',
      densityComfortable: 'Comoda',
      commandTrigger: 'Cerca comandi...',
    },
    commandPalette: {
      placeholder: 'Cerca sezione, comando rapido o sorgente...',
      groupNavigation: 'Navigazione',
      groupActions: 'Azioni Rapide',
      groupSources: 'Sorgenti Configurate',
      actionRunAll: 'Avvia tutte le pipeline attive',
      actionToggleDensity: 'Cambia densità tabelle (Compatta / Comoda)',
      actionToggleScheduler: 'Attiva / Sospendi Cron Scheduler',
      emptyResults: 'Nessun comando o sorgente trovata.',
      hintNavigate: 'Naviga',
      hintSelect: 'Esegui',
      hintClose: 'Chiudi',
    },
    scheduler: {
      label: 'Cron Scheduler',
      active: 'ATTIVO',
      paused: 'IN PAUSA',
      nextRun: 'Prossima esecuzione',
      noScheduled: 'Nessuna sorgente pianificata',
      pauseBtn: 'Metti in pausa',
      resumeBtn: 'Riattiva',
      colNextRun: 'Prossimo Run',
      runningNow: 'IN ESECUZIONE',
    },
    bulk: {
      selectedCount: 'selezionati',
      clearSelection: 'Deseleziona',
      runSelected: 'Esegui',
      pauseSelected: 'Sospendi',
      resumeSelected: 'Riattiva',
      deleteSelected: 'Elimina',
      deleteConfirmTitle: 'Eliminare le sorgenti selezionate?',
      deleteConfirmDesc:
        'Tutte le sorgenti selezionate e i relativi payload locali saranno eliminati. Lo storico run resta conservato.',
      ignoreSelected: 'Ignora selezionate',
      ignoreConfirmTitle: 'Ignorare le anomalie selezionate?',
      ignoreConfirmDesc: 'Tutti i record aperti selezionati saranno marcati come ignorati e rimossi dalla coda aperta.',
    },
    dashboard: {
      heading: 'Dashboard Operativa',
      subtitle: 'Stato delle sorgenti configurate, qualità dei dati e avanzamento delle esecuzioni.',
      kpiActiveSources: 'Sorgenti Attive',
      kpiSuccessRate: 'Tasso Successo Run',
      kpiDatasetRows: 'Record Acquisiti',
      kpiOpenQuarantine: 'Anomalie Aperte',
      kpiRustfsObjects: 'Archivio File S3',
      chartTitle: 'Andamento Ultime Esecuzioni',
      chartEmpty: 'Avvia almeno una sorgente per visualizzare il trend delle esecuzioni.',
      sourcesHealthTitle: 'Stato Sorgenti',
      recentRunsTitle: 'Esecuzioni Recenti',
      recentAuditTitle: 'Attività Recenti',
      colSource: 'Sorgente',
      colConnector: 'Connettore',
      colSchedule: 'Schedulazione',
      colLastStatus: 'Ultimo Esito',
      colQuarantine: 'Quarantena',
      runNow: 'Esegui ora',
      openSources: 'Gestisci sorgenti',
      openQuarantine: 'Apri quarantena',
    },
    sources: {
      heading: 'Sorgenti',
      subtitle: 'Catalogo delle fonti dati, connettori, mapping colonne e file caricati.',
      newSourceBtn: 'Nuova Sorgente',
      runAllBtn: 'Esegui Tutte',
      tabSources: 'Sorgenti',
      tabRuns: 'Storico Esecuzioni',
      tabRustfs: 'Archivio S3',
      tabLogs: 'Log Motore',
      searchPlaceholder: 'Cerca ID, nome o endpoint...',
      colSource: 'Sorgente',
      colConnector: 'Connettore',
      colTarget: 'Destinazione',
      colSchedule: 'Frequenza',
      colStatus: 'Stato',
      colLastRun: 'Ultima Esecuzione',
      actionRun: 'Esegui pipeline',
      actionEdit: 'Modifica configurazione',
      actionMapping: 'Mapping colonne e trasformazioni',
      actionPayload: 'Carica / gestisci file',
      actionToggleLock: 'Blocca sorgente',
      actionReleaseLock: 'Rilascia blocco',
      actionPause: 'Metti in pausa',
      actionResume: 'Riattiva sorgente',
      actionDelete: 'Elimina sorgente',
      drawerCreateTitle: 'Nuova Sorgente',
      drawerCreateSubtitle: 'Configura una nuova fonte dati nella piattaforma.',
      drawerEditTitle: 'Modifica Sorgente',
      drawerEditSubtitle: 'Aggiorna parametri di acquisizione, schedulazione e stato.',
      drawerPayloadTitle: 'File Sorgente',
      drawerPayloadSubtitle: 'Carica o modifica il file utilizzato nella prossima esecuzione.',
      fieldId: 'ID sorgente (es. ordini_sftp)',
      fieldName: 'Nome sorgente',
      fieldDesc: 'Descrizione',
      fieldConnector: 'Connettore',
      fieldFormat: 'Formato',
      fieldTarget: 'Dataset destinazione',
      fieldSchedule: 'Schedulazione Cron',
      fieldEndpoint: 'Percorso / Endpoint',
      fieldBatchSize: 'Dimensione batch',
      fieldEnabled: 'Sorgente abilitata',
      fieldInitialPayload: 'Contenuto iniziale (opzionale, altrimenti generato automaticamente)',
      filenameLabel: 'Nome file',
      uploadFileBtn: 'Importa file',
      savePayloadBtn: 'Salva file',
      deleteConfirmTitle: 'Eliminare sorgente?',
      deleteConfirmDesc:
        'La sorgente e i relativi file locali verranno rimossi. Lo storico delle esecuzioni resta conservato.',
      lockedBadge: 'BLOCCATA',
      lastExecTitle: 'Esito Ultima Esecuzione',
      colRunId: 'ID Esecuzione',
      colRows: 'Righe (Lette / Valide / Quar.)',
      colSha: 'SHA-256',
      colFinished: 'Completato',
    },
    datasets: {
      heading: 'Dataset',
      subtitle: 'Consultazione, ordinamento ed esportazione dei record validati.',
      tabRealEstate: 'Dataset',
      tabInfrastructure: 'Dataset',
      searchPlaceholder: 'Cerca chiave o valore nei record...',
      filterMunicipality: 'Tutti i comuni',
      filterCategory: 'Tutte le categorie',
      colCode: 'Codice',
      colMunicipality: 'Comune',
      colZone: 'Zona',
      colType: 'Tipologia',
      colArea: 'Superficie (mq)',
      colPrice: 'Prezzo (EUR)',
      colQuoteDate: 'Data Rilev.',
      colContractor: 'Impresa',
      colCategory: 'Categoria',
      colProgress: 'Avanzamento',
      colBudget: 'Importo (EUR)',
      colReportedAt: 'Data Report',
      colRun: 'Esecuzione',
      emptyTable: 'Nessun record presente. Avvia una sorgente per popolare il dataset.',
    },
    quarantine: {
      heading: 'Quarantena & Rettifica',
      subtitle: 'Righe scartate in validazione con rettifica puntuale e riprocessamento.',
      filterAll: 'Tutte',
      filterOpen: 'Aperte',
      filterResolved: 'Risolte',
      filterIgnored: 'Ignorate',
      searchPlaceholder: 'Cerca errore, sorgente o contenuto...',
      colId: 'ID',
      colSource: 'Sorgente / Riga',
      colError: 'Anomalia',
      colStatus: 'Stato',
      colCreated: 'Rilevata il',
      actionRemediate: 'Rettifica e riprocessa',
      actionIgnore: 'Ignora anomalia',
      drawerTitle: 'Rettifica Record in Quarantena',
      drawerSubtitle: 'Correggi i campi non validi e riprocessa direttamente nel dataset di destinazione.',
      jsonEditorLabel: 'Contenuto JSON avanzato',
      noteLabel: 'Nota di rettifica',
      notePlaceholder: 'Es. Corretto formato importo dal file sorgente',
      reprocessBtn: 'Valida e Riprocessa',
      reprocessingBtn: 'Validazione...',
      ignoreConfirmTitle: 'Ignorare anomalia?',
      ignoreConfirmDesc: 'La riga verrà marcata come ignorata e rimossa dalla coda operativa aperta.',
      ignoreReasonLabel: 'Motivazione archiviazione',
      ignoreReasonPlaceholder: 'Es. Record duplicato già acquisito',
      emptyList: 'Nessuna anomalia trovata per i filtri selezionati.',
    },
    audit: {
      heading: 'Audit Log',
      subtitle: 'Registro cronologico immutabile delle operazioni amministrative e di pipeline.',
      searchPlaceholder: 'Cerca utente, azione o risorsa...',
      actionFilterAll: 'Tutte le azioni',
      noPermission: 'Serve il ruolo Admin Piattaforma o Admin Utenti per consultare il registro di audit.',
      colTime: 'Data / Ora',
      colActor: 'Utente',
      colRole: 'Ruolo',
      colAction: 'Azione',
      colResource: 'Risorsa',
      colDetail: 'Dettagli',
      emptyList: 'Nessun evento registrato.',
      inspectDetail: 'Visualizza dettagli',
      drawerTitle: 'Dettaglio Evento Audit',
      verifyChainBtn: 'Verifica Catena Hash',
      verifyingChainBtn: 'Verifica...',
      chainValidLabel: 'Catena integra verificata',
      chainBrokenLabel: 'Anomalia integrità su record',
      hashLabel: 'Hash SHA-256',
    },
    sessions: {
      triggerLabel: 'Sessioni Attive',
      drawerTitle: 'Sessioni Attive',
      drawerSubtitle: 'Controlla i dispositivi autenticati e revoca istantaneamente sessioni non riconosciute.',
      revokeOthersBtn: 'Revoca altre sessioni',
      scopeMine: 'Le mie sessioni',
      scopeAll: 'Tutte (Admin)',
      colUser: 'Utente',
      colIp: 'IP / Client',
      colLastSeen: 'Ultima attività',
      colStatus: 'Stato',
      currentLabel: 'CORRENTE',
      revokeAction: 'Revoca sessione',
      emptyList: 'Nessuna sessione attiva registrata.',
    },
    webhooks: {
      tabLabel: 'Alert & Webhook',
      heading: 'Notifiche Webhook & Stato Servizio',
      subtitle: 'Notifiche firmate in uscita su eventi di pipeline, quarantena e sicurezza.',
      newBtn: 'Nuovo Webhook',
      colName: 'Nome',
      colUrl: 'Endpoint URL',
      colEvents: 'Eventi',
      colSecret: 'Firma',
      colStatus: 'Stato',
      signedLabel: 'Firmata',
      unsignedLabel: 'Nessuna',
      actionTest: 'Invia test',
      actionEdit: 'Modifica',
      actionToggle: 'Attiva / Sospendi',
      actionDelete: 'Elimina',
      deliveriesTitle: 'Storico Consegne Webhook',
      colEvent: 'Evento',
      colHttp: 'Esito / HTTP',
      colLatency: 'Latenza',
      colDeliveredAt: 'Data',
      drawerCreateTitle: 'Nuovo Webhook Alert',
      drawerEditTitle: 'Modifica Webhook',
      drawerSubtitle: 'Configura URL di destinazione, eventi sottoscritti e chiave segreta di firma.',
      fieldName: 'Nome destinazione (es. Canale Slack Operazioni)',
      fieldUrl: 'Endpoint HTTPS / HTTP',
      fieldSecret: 'Chiave segreta di firma (opzionale)',
      fieldSecretHint: 'Lascia vuoto per mantenere il segreto attuale cifrato.',
      fieldEvents: 'Eventi sottoscritti',
      fieldEnabled: 'Webhook attivo',
      deleteConfirmTitle: 'Eliminare webhook?',
      deleteConfirmDesc: 'Le notifiche verso questo endpoint verranno interrotte immediatamente.',
      emptyWebhooks: 'Nessun webhook configurato.',
      emptyDeliveries: 'Nessuna consegna registrata.',
      sloTitle: 'Metriche Operative & Sicurezza',
      promLabel: 'Endpoint Prometheus',
      copyPromBtn: 'Copia /metrics',
      openPromBtn: 'Apri /metrics',
    },
    connections: {
      heading: 'Connessioni',
      subtitle: 'Configurazione dei connettori sorgente, database, archivio S3 e notifiche.',
      saveBtn: 'Salva',
      savingBtn: 'Salvataggio...',
      testAllBtn: 'Testa tutte',
      testingBtn: 'Verifica...',
      resetBtn: 'Ripristina',
      resetConfirmTitle: 'Ripristinare configurazione predefinita?',
      resetConfirmDesc: 'Tutti i parametri di connessione torneranno ai valori predefiniti di sistema.',
      viewerReadOnly: 'Permessi in sola lettura: salvataggio disabilitato.',
      yamlTitle: 'Anteprima sources.yaml',
      yamlNote: 'I segreti utilizzano placeholder ${VAR}.',
      updatedAt: 'Aggiornato',
      copyYaml: 'Copia YAML',
      copied: 'Copiato',
      downloadYaml: 'Scarica YAML',
      diagnosticsTitle: 'Esito Diagnostica',
      testHint: 'Verifica endpoint, credenziali e parametri di connessione.',
      testBtnPrefix: 'Testa',
      loading: 'Caricamento connessioni...',
    },
    usersView: {
      heading: 'Gestione Utenti',
      subtitle: 'Account aziendali, ruoli e stato di attivazione.',
      newUserBtn: 'Nuovo Utente',
      searchPlaceholder: 'Cerca nome, username o email...',
      roleFilterAll: 'Tutti i ruoli',
      noPermission: 'Permessi insufficienti per gestire gli utenti.',
      colUser: 'Utente',
      colUsername: 'Username',
      colRole: 'Ruolo',
      colStatus: 'Stato',
      colCreated: 'Creato il',
      colActions: 'Azioni',
      activeLabel: 'ATTIVO',
      disabledLabel: 'DISATTIVO',
      editBtn: 'Modifica utente',
      deleteBtn: 'Elimina utente',
      deleteConfirmTitle: 'Eliminare account utente?',
      deleteConfirmDesc: "L'account verrà eliminato definitivamente e non potrà più accedere alla console.",
      drawerCreateTitle: 'Nuovo Utente',
      drawerCreateSubtitle: 'Crea un nuovo account con ruolo assegnato.',
      drawerEditTitle: 'Modifica Utente',
      drawerEditSubtitle: 'Aggiorna profilo, ruolo, stato o password.',
      fullNameLabel: 'Nome completo',
      usernameLabel: 'Username',
      emailLabel: 'Email aziendale',
      roleLabel: 'Ruolo assegnato',
      passwordLabel: 'Password (minimo 8 caratteri)',
      passwordOptionalHint: 'Nuova password (opzionale)',
      activeCheckbox: 'Account attivo',
      cancelBtn: 'Annulla',
      saveBtn: 'Salva Utente',
      creatingBtn: 'Salvataggio...',
      emptyList: 'Nessun utente trovato.',
      loading: 'Caricamento utenti...',
    },
    rolesView: {
      heading: 'Ruoli',
      subtitle: 'Matrice ruoli e permessi della piattaforma.',
      newRoleBtn: 'Nuovo Ruolo',
      searchPlaceholder: 'Cerca ruolo o descrizione...',
      noPermission: 'Permessi insufficienti per consultare i ruoli.',
      readOnlyHint: 'Sola lettura: solo Admin Piattaforma può modificare i ruoli.',
      colRole: 'Ruolo',
      colCode: 'Codice',
      colPermissions: 'Permessi',
      colUsers: 'Utenti',
      colType: 'Tipo',
      colActions: 'Azioni',
      systemLabel: 'SISTEMA',
      customLabel: 'PERSONALIZZATO',
      editBtn: 'Modifica ruolo',
      deleteBtn: 'Elimina ruolo',
      deleteConfirmTitle: 'Eliminare ruolo?',
      deleteConfirmDesc: 'Il ruolo personalizzato verrà rimosso definitivamente.',
      drawerCreateTitle: 'Nuovo Ruolo',
      drawerCreateSubtitle: 'Definisci codice e permessi autorizzati.',
      drawerEditTitle: 'Modifica Ruolo',
      drawerEditSubtitle: 'Aggiorna nome, descrizione e permessi.',
      nameLabel: 'Nome ruolo',
      codeLabel: 'Codice tecnico',
      descriptionLabel: 'Descrizione',
      permissionsLabel: 'Permessi autorizzati',
      cancelBtn: 'Annulla',
      saveBtn: 'Salva Ruolo',
      savingBtn: 'Salvataggio...',
      emptyList: 'Nessun ruolo trovato.',
      loading: 'Caricamento ruoli...',
    },
    apiView: {
      heading: 'API Management',
      subtitle: 'Gestione chiavi API, permessi, rotazione e accesso diretto alla documentazione OpenAPI.',
      tabScalar: 'API Docs',
      tabPlayground: 'Query Playground',
      tabApiKeys: 'API Keys',
      newApiKeyBtn: 'Nuova API Key',
      openapiJsonBtn: 'OpenAPI JSON',
      openScalarNewBtn: 'API Docs',
      contractVersionLabel: 'Versione',
      envelopeSpecLabel: 'Envelope',
      endpointLabel: 'Endpoint /api/v1',
      authModeLabel: 'Autenticazione',
      useSessionAuth: 'Sessione Console',
      useApiKeyAuth: 'Chiave X-API-Key',
      apiKeyPlaceholder: 'udc_live_...',
      sendRequestBtn: 'Esegui',
      sendingBtn: 'Invio...',
      queryParamsTitle: 'Parametri',
      curlTitle: 'cURL',
      copyCurl: 'Copia cURL',
      copiedCurl: 'Copiato',
      responseEnvelopeTitle: 'Risposta Envelope JSON',
      noResponseYet: 'Seleziona un endpoint ed esegui una richiesta.',
      headersSummary: 'Header',
      triggerSourceLabel: 'Sorgente',
      pageLabel: 'Pagina',
      pageSizeLabel: 'Elementi/pagina',
      searchLabel: 'Ricerca',
      statusFilterLabel: 'Stato run',
      sourceFilterLabel: 'Source ID',
      municipalityLabel: 'Comune',
      categoryLabel: 'Categoria',
      keyNameLabel: 'Nome integrazione',
      keyScopesLabel: 'Scope autorizzati',
      mintKeyBtn: 'Genera API Key',
      plaintextBannerTitle: 'API Key generata — salvala ora (non verrà più mostrata)',
      plaintextBannerHint: "Usa questa chiave nell'header X-API-Key.",
      copyKeyBtn: 'Copia chiave',
      copiedKeyBtn: 'Copiata',
      revokeBtn: 'Revoca chiave',
      revokeConfirmTitle: 'Revocare API Key?',
      revokeConfirmDesc: 'Le integrazioni che utilizzano questa chiave riceveranno errore 401 immediatamente.',
      revokedLabel: 'REVOCATA',
      activeLabel: 'ATTIVA',
      emptyKeys: 'Nessuna API Key generata.',
    },
    jobsView: {
      heading: 'Job di Estrazione',
      subtitle: 'Regole di estrazione, filtri sui file, opzioni di lettura e gestione dei tentativi.',
      newJobBtn: 'Nuovo Job',
      searchPlaceholder: 'Cerca nome job, sorgente o filtro...',
      allModes: 'Tutte le modalità',
      modeLatest: 'Ultimo file',
      modeIncremental: 'Incrementale (solo nuovi)',
      modeAggregate: 'Aggrega multi-file',
      colJob: 'Job',
      colSource: 'Sorgente',
      colCronNext: 'Frequenza / Prossimo Run',
      colMode: 'Modalità',
      colRegexFormats: 'Formati & Filtri',
      colStatus: 'Stato',
      colLastRun: 'Ultimo Esito',
      actionRun: 'Esegui job ora',
      actionEdit: 'Modifica job',
      actionPause: 'Metti in pausa',
      actionResume: 'Riattiva job',
      actionDelete: 'Elimina job',
      drawerCreateTitle: 'Nuovo Job Pianificato',
      drawerEditTitle: 'Modifica Job Pianificato',
      drawerSubtitle: 'Collega una sorgente, imposta la frequenza e definisci i filtri sui file.',
      fieldName: 'Nome Job',
      fieldDesc: 'Descrizione',
      fieldSource: 'Sorgente collegata',
      fieldCron: 'Espressione Cron',
      fieldMode: 'Strategia estrazione / aggregazione',
      fieldBasePath: 'Cartella / Path base (opzionale)',
      fieldRecursive: 'Scansione ricorsiva sottocartelle',
      fieldIncludeRegex: 'Filtro inclusione file (Regex)',
      fieldExcludeRegex: 'Filtro esclusione (opzionale)',
      fieldFormats: 'Formati file consentiti',
      fieldDelimiter: 'Delimitatore CSV / TXT',
      fieldExcelSheet: 'Foglio Excel (opzionale)',
      fieldSkipRows: 'Righe da saltare',
      fieldUnpackArchives: 'Estrai archivi .zip',
      fieldRetryMax: 'Max tentativi',
      fieldTimeout: 'Timeout (s)',
      fieldEnabled: 'Job attivo nello scheduler',
      testRegexBtn: 'Testa Filtro Live',
      testingRegexBtn: 'Verifica...',
      previewSummary: 'File scansionati / inclusi / esclusi',
      deleteConfirmTitle: 'Eliminare job pianificato?',
      deleteConfirmDesc: 'Il job verrà rimosso dallo scheduler. La sorgente e lo storico esecuzioni restano intatti.',
    },
    schemasView: {
      heading: 'Schemi',
      subtitle:
        'Definisci la struttura dei dataset, rileva automaticamente colonne da file di esempio e imposta le regole di qualità.',
      newSchemaBtn: 'Nuovo Schema',
      searchPlaceholder: 'Cerca ID dataset, nome o campo...',
      colSchema: 'Dataset / Schema',
      colVersion: 'Versione',
      colPrimaryKey: 'Chiave Primaria',
      colFields: 'Campi',
      colDrift: 'Colonne Extra',
      colQualityGate: 'Controllo Qualità',
      colRecords: 'Record',
      actionEdit: 'Modifica schema',
      actionDelete: 'Elimina schema',
      drawerCreateTitle: 'Nuovo Schema Dataset',
      drawerEditTitle: 'Modifica Schema Dataset',
      drawerSubtitle: 'Configura campi, regole incrociate, gestione colonne extra e soglie di qualità.',
      inferTitle: 'Auto-Rileva Schema da File di Esempio',
      inferHint:
        'Carica un CSV, Excel, JSON, JSONL, XML, TXT, PDF o ZIP per proporre automaticamente campi, tipi e chiave primaria.',
      inferBtn: 'Auto-Rileva da File',
      inferringBtn: 'Analisi file...',
      fieldId: 'ID Dataset (es. fatture_fornitori)',
      fieldName: 'Nome leggibile',
      fieldDesc: 'Descrizione',
      fieldDriftPolicy: 'Gestione colonne extra',
      sectionFields: 'Campi & Regole di Validazione',
      addFieldBtn: 'Aggiungi Campo',
      sectionPrimaryKey: 'Chiave Primaria (Aggiornamento / Deduplica)',
      sectionQualityGate: 'Soglie di Qualità',
      fieldMaxQuarantinePct: 'Max % Quarantena',
      fieldMinRows: 'Righe Minime',
      fieldDuplicateStrategy: 'Gestione Duplicati',
      sectionCrossRules: 'Regole tra Campi (es. data_fine >= data_inizio)',
      addRuleBtn: 'Aggiungi Regola',
      deleteConfirmTitle: 'Eliminare schema dataset?',
      deleteConfirmDesc: 'Lo schema e i record associati verranno rimossi se nessuna sorgente lo utilizza.',
      systemBadge: 'SISTEMA',
      customBadge: 'PERSONALIZZATO',
    },
    mappingDrawer: {
      title: 'Mapping Colonne & Trasformazioni',
      subtitle: 'Associa le colonne del file sorgente ai campi del contratto target con normalizzazione automatica.',
      autoMatchBtn: 'Auto-Abbina Colonne',
      detectedColsLabel: 'Colonne rilevate nel file attivo:',
      noDetectedCols: 'Nessun file di staging attivo trovato: inserisci manualmente il nome colonna sorgente.',
      colTargetField: 'Campo Target (Schema)',
      colSourceColumn: 'Colonna Sorgente',
      colTransform: 'Trasformazione',
      colDefaultValue: 'Valore Default',
      saveMappingBtn: 'Salva Mapping',
      noSchemaWarning: 'Schema target non trovato nello Schema Registry.',
    },
  },
  en: {
    brand: 'SiftLake',
    common: {
      refresh: 'Refresh',
      cancel: 'Cancel',
      confirm: 'Confirm',
      save: 'Save',
      saving: 'Saving...',
      delete: 'Delete',
      edit: 'Edit',
      actions: 'Actions',
      search: 'Search...',
      all: 'All',
      loading: 'Loading...',
      noData: 'No data available.',
      active: 'ACTIVE',
      paused: 'PAUSED',
      disabled: 'DISABLED',
      close: 'Close',
      exportCsv: 'Export CSV',
      exportJson: 'Export JSON',
    },
    nav: {
      operationsGroup: 'Operations',
      governanceGroup: 'Governance',
      securityGroup: 'Security',
      dashboard: 'Dashboard',
      sources: 'Sources',
      jobs: 'Jobs',
      scheduler: 'Scheduler',
      executions: 'Executions',
      schemas: 'Schemas',
      datasets: 'Datasets',
      quarantine: 'Quarantine',
      connections: 'Connections',
      api: 'API',
      users: 'Users',
      roles: 'Roles',
      audit: 'Audit Log',
      security_oidc: 'SSO / OIDC',
      security_kms: 'Keys & KMS',
      security_mtls: 'mTLS Certificates',
      security_queue: 'Async Queue',
      security_backups: 'Backups & Restore',
    },
    titles: {
      dashboard: 'Operations Dashboard',
      sources: 'Sources',
      jobs: 'Extraction Jobs',
      scheduler: 'Cron Scheduler',
      executions: 'Execution Monitor',
      schemas: 'Schemas',
      datasets: 'Datasets',
      quarantine: 'Quarantine & Remediation',
      connections: 'Connections',
      api: 'API Management',
      users: 'User Management',
      roles: 'Roles',
      audit: 'Audit Log',
      security_oidc: 'SSO / OIDC',
      security_kms: 'Keys & KMS',
      security_mtls: 'mTLS Certificates',
      security_queue: 'Async Queue',
      security_backups: 'Backups & Restore',
    },
    shell: {
      languageLabel: 'Language',
      openMenuAria: 'Open menu',
      closeMenuAria: 'Close menu',
      signOut: 'Sign out',
      runAllCta: 'Run Pipelines',
      runningCta: 'Running...',
      densityLabel: 'Table density',
      densityCompact: 'Compact',
      densityComfortable: 'Comfortable',
      commandTrigger: 'Search commands...',
    },
    commandPalette: {
      placeholder: 'Search sections, quick actions, or sources...',
      groupNavigation: 'Navigation',
      groupActions: 'Quick Actions',
      groupSources: 'Configured Sources',
      actionRunAll: 'Run all active pipelines',
      actionToggleDensity: 'Toggle table density (Compact / Comfortable)',
      actionToggleScheduler: 'Toggle Cron Scheduler ON / OFF',
      emptyResults: 'No matching commands or sources.',
      hintNavigate: 'Navigate',
      hintSelect: 'Run',
      hintClose: 'Close',
    },
    scheduler: {
      label: 'Cron Scheduler',
      active: 'ACTIVE',
      paused: 'PAUSED',
      nextRun: 'Next run',
      noScheduled: 'No scheduled sources',
      pauseBtn: 'Pause',
      resumeBtn: 'Resume',
      colNextRun: 'Next Run',
      runningNow: 'RUNNING',
    },
    bulk: {
      selectedCount: 'selected',
      clearSelection: 'Clear',
      runSelected: 'Run',
      pauseSelected: 'Pause',
      resumeSelected: 'Resume',
      deleteSelected: 'Delete',
      deleteConfirmTitle: 'Delete selected sources?',
      deleteConfirmDesc:
        'All selected sources and their local staged payloads will be deleted. Historical runs are retained.',
      ignoreSelected: 'Ignore selected',
      ignoreConfirmTitle: 'Ignore selected anomalies?',
      ignoreConfirmDesc: 'All selected open records will be marked IGNORED and removed from the active queue.',
    },
    dashboard: {
      heading: 'Operations Dashboard',
      subtitle: 'Configured source health, data quality metrics, and execution ledger.',
      kpiActiveSources: 'Active Sources',
      kpiSuccessRate: 'Run Success Rate',
      kpiDatasetRows: 'Ingested Records',
      kpiOpenQuarantine: 'Open Quarantine',
      kpiRustfsObjects: 'Raw S3 Objects',
      chartTitle: 'Recent Execution Trend',
      chartEmpty: 'Run at least one source to populate execution metrics.',
      sourcesHealthTitle: 'Source Health',
      recentRunsTitle: 'Recent Runs',
      recentAuditTitle: 'Recent Activity',
      colSource: 'Source',
      colConnector: 'Connector',
      colSchedule: 'Schedule',
      colLastStatus: 'Last Status',
      colQuarantine: 'Quarantine',
      runNow: 'Run now',
      openSources: 'Manage sources',
      openQuarantine: 'Open quarantine',
    },
    sources: {
      heading: 'Sources',
      subtitle: 'Catalog of data sources, connectors, column mappings, and test payloads.',
      newSourceBtn: 'New Source',
      runAllBtn: 'Run All',
      tabSources: 'Sources',
      tabRuns: 'Run Ledger',
      tabRustfs: 'S3 Archive',
      tabLogs: 'Engine Logs',
      searchPlaceholder: 'Search ID, name, or endpoint...',
      colSource: 'Source',
      colConnector: 'Connector',
      colTarget: 'Target Table',
      colSchedule: 'Cron',
      colStatus: 'Status',
      colLastRun: 'Last Run',
      actionRun: 'Run pipeline',
      actionEdit: 'Edit configuration',
      actionMapping: 'Column mapping & transforms',
      actionPayload: 'Manage payload / file',
      actionToggleLock: 'Lock source',
      actionReleaseLock: 'Release lock',
      actionPause: 'Pause source',
      actionResume: 'Resume source',
      actionDelete: 'Delete source',
      drawerCreateTitle: 'New Source',
      drawerCreateSubtitle: 'Configure a new data source on the platform.',
      drawerEditTitle: 'Edit Source',
      drawerEditSubtitle: 'Update ingestion settings, schedule, and status.',
      drawerPayloadTitle: 'Source File',
      drawerPayloadSubtitle: 'Edit or import the file used on the next run.',
      fieldId: 'Source ID (e.g. orders_sftp)',
      fieldName: 'Source name',
      fieldDesc: 'Description',
      fieldConnector: 'Connector',
      fieldFormat: 'Format',
      fieldTarget: 'Target table',
      fieldSchedule: 'Cron schedule',
      fieldEndpoint: 'Path / Endpoint',
      fieldBatchSize: 'Batch size',
      fieldEnabled: 'Source enabled',
      fieldInitialPayload: 'Initial payload (optional, auto-generated if empty)',
      filenameLabel: 'Filename',
      uploadFileBtn: 'Import file',
      savePayloadBtn: 'Save Payload',
      deleteConfirmTitle: 'Delete source?',
      deleteConfirmDesc: 'This source and its local payload files will be removed. Historical runs are retained.',
      lockedBadge: 'LOCK',
      lastExecTitle: 'Latest Execution Trace',
      colRunId: 'Run ID',
      colRows: 'Rows (Read / Valid / Quar.)',
      colSha: 'SHA-256',
      colFinished: 'Finished',
    },
    datasets: {
      heading: 'Datasets',
      subtitle: 'Browse, filter, sort, and export validated records.',
      tabRealEstate: 'Real Estate Assets',
      tabInfrastructure: 'Infrastructure Works',
      searchPlaceholder: 'Search code, municipality, contractor...',
      filterMunicipality: 'All municipalities',
      filterCategory: 'All categories',
      colCode: 'Code',
      colMunicipality: 'Municipality',
      colZone: 'Zone',
      colType: 'Property Type',
      colArea: 'Area (sqm)',
      colPrice: 'Price (EUR)',
      colQuoteDate: 'Quote Date',
      colContractor: 'Contractor',
      colCategory: 'Category',
      colProgress: 'Progress',
      colBudget: 'Budget (EUR)',
      colReportedAt: 'Reported At',
      colRun: 'Run',
      emptyTable: 'No records yet. Run a source to populate this dataset.',
    },
    quarantine: {
      heading: 'Quarantine & Remediation',
      subtitle: 'Inspect rejected records, edit invalid values, and reprocess directly.',
      filterAll: 'All',
      filterOpen: 'Open',
      filterResolved: 'Resolved',
      filterIgnored: 'Ignored',
      searchPlaceholder: 'Search error code, source, or content...',
      colId: 'ID',
      colSource: 'Source / Row',
      colError: 'Validation Error',
      colStatus: 'Status',
      colCreated: 'Detected At',
      actionRemediate: 'Edit & reprocess',
      actionIgnore: 'Ignore row',
      drawerTitle: 'Remediate Quarantined Record',
      drawerSubtitle: 'Fix the JSON record and re-validate directly into the target table.',
      jsonEditorLabel: 'JSON record payload',
      noteLabel: 'Remediation note',
      notePlaceholder: 'e.g. Fixed negative area from source feed',
      reprocessBtn: 'Validate & Reprocess',
      reprocessingBtn: 'Validating...',
      ignoreConfirmTitle: 'Ignore quarantined row?',
      ignoreConfirmDesc: 'The row will be marked as IGNORED and removed from the open queue.',
      ignoreReasonLabel: 'Reason',
      ignoreReasonPlaceholder: 'e.g. Duplicate test entry',
      emptyList: 'No quarantined rows match the selected filter.',
    },
    audit: {
      heading: 'Audit Log',
      subtitle: 'Immutable chronological trail of security and pipeline operations.',
      searchPlaceholder: 'Search actor, action, or resource...',
      actionFilterAll: 'All actions',
      noPermission: 'Platform Admin or User Admin role is required to view the audit log.',
      colTime: 'Timestamp',
      colActor: 'Actor',
      colRole: 'Role',
      colAction: 'Action',
      colResource: 'Resource',
      colDetail: 'Detail',
      emptyList: 'No audit events recorded.',
      inspectDetail: 'Inspect payload',
      drawerTitle: 'Audit Event Detail',
      verifyChainBtn: 'Verify Hash Chain',
      verifyingChainBtn: 'Verifying...',
      chainValidLabel: 'SHA-256 chain intact',
      chainBrokenLabel: 'Integrity break at record',
      hashLabel: 'SHA-256 Hash',
    },
    sessions: {
      triggerLabel: 'Active Sessions',
      drawerTitle: 'Active Sessions',
      drawerSubtitle: 'Review authenticated devices and immediately revoke unrecognized sessions.',
      revokeOthersBtn: 'Revoke other sessions',
      scopeMine: 'My sessions',
      scopeAll: 'All sessions (Admin)',
      colUser: 'User',
      colIp: 'IP / Client',
      colLastSeen: 'Last active',
      colStatus: 'Status',
      currentLabel: 'CURRENT',
      revokeAction: 'Revoke session',
      emptyList: 'No active sessions recorded.',
    },
    webhooks: {
      tabLabel: 'Alerts & Webhooks',
      heading: 'Outbound Alert Webhooks & SLO',
      subtitle: 'Signed outbound notifications for pipeline, quarantine, and security events.',
      newBtn: 'New Webhook',
      colName: 'Name',
      colUrl: 'Target URL',
      colEvents: 'Events',
      colSecret: 'HMAC Signing',
      colStatus: 'Status',
      signedLabel: 'HMAC-SHA256',
      unsignedLabel: 'None',
      actionTest: 'Send test delivery',
      actionEdit: 'Edit webhook',
      actionToggle: 'Enable / Pause',
      actionDelete: 'Delete webhook',
      deliveriesTitle: 'Webhook Delivery Ledger',
      colEvent: 'Event',
      colHttp: 'Outcome / HTTP',
      colLatency: 'Latency',
      colDeliveredAt: 'Timestamp',
      drawerCreateTitle: 'New Alert Webhook',
      drawerEditTitle: 'Edit Webhook',
      drawerSubtitle: 'Configure target URL, subscribed events, and encrypted-at-rest HMAC signing secret.',
      fieldName: 'Destination name (e.g. Ops Slack / PagerDuty)',
      fieldUrl: 'HTTPS / HTTP Endpoint',
      fieldSecret: 'HMAC-SHA256 signing secret (optional)',
      fieldSecretHint: 'Leave blank to preserve the existing encrypted secret.',
      fieldEvents: 'Subscribed events',
      fieldEnabled: 'Webhook enabled',
      deleteConfirmTitle: 'Delete webhook?',
      deleteConfirmDesc: 'Outbound alert notifications to this endpoint will stop immediately.',
      emptyWebhooks: 'No alert webhooks configured.',
      emptyDeliveries: 'No webhook deliveries recorded yet.',
      sloTitle: 'Prometheus Metrics & Security Runtime',
      promLabel: 'Prometheus Endpoint',
      copyPromBtn: 'Copy /metrics',
      openPromBtn: 'Open /metrics',
    },
    connections: {
      heading: 'Connections',
      subtitle: 'Configure source connectors, database, S3 archive, and notifications.',
      saveBtn: 'Save',
      savingBtn: 'Saving...',
      testAllBtn: 'Test all',
      testingBtn: 'Testing...',
      resetBtn: 'Reset',
      resetConfirmTitle: 'Reset default configuration?',
      resetConfirmDesc: 'All connection settings will revert to platform defaults.',
      viewerReadOnly: 'Read-only permissions: saving is disabled.',
      yamlTitle: 'Generated sources.yaml',
      yamlNote: 'Secrets use ${VAR} placeholders.',
      updatedAt: 'Updated',
      copyYaml: 'Copy YAML',
      copied: 'Copied',
      downloadYaml: 'Download YAML',
      diagnosticsTitle: 'Diagnostics Results',
      testHint: 'Validate endpoint syntax, credentials, and connector settings.',
      testBtnPrefix: 'Test',
      loading: 'Loading connections...',
    },
    usersView: {
      heading: 'User Management',
      subtitle: 'Workspace accounts, roles, and account status.',
      newUserBtn: 'New User',
      searchPlaceholder: 'Search name, username, or email...',
      roleFilterAll: 'All roles',
      noPermission: 'Insufficient permissions to manage users.',
      colUser: 'User',
      colUsername: 'Username',
      colRole: 'Role',
      colStatus: 'Status',
      colCreated: 'Created',
      colActions: 'Actions',
      activeLabel: 'ACTIVE',
      disabledLabel: 'DISABLED',
      editBtn: 'Edit user',
      deleteBtn: 'Delete user',
      deleteConfirmTitle: 'Delete user account?',
      deleteConfirmDesc: 'This user will be permanently deleted and lose console access.',
      drawerCreateTitle: 'New User',
      drawerCreateSubtitle: 'Create an account with role assignment.',
      drawerEditTitle: 'Edit User',
      drawerEditSubtitle: 'Update profile, role, status, or reset password.',
      fullNameLabel: 'Full name',
      usernameLabel: 'Username',
      emailLabel: 'Work email',
      roleLabel: 'Assigned role',
      passwordLabel: 'Password (min 8 characters)',
      passwordOptionalHint: 'New password (optional)',
      activeCheckbox: 'Account active',
      cancelBtn: 'Cancel',
      saveBtn: 'Save User',
      creatingBtn: 'Saving...',
      emptyList: 'No users found.',
      loading: 'Loading users...',
    },
    rolesView: {
      heading: 'Roles',
      subtitle: 'Platform roles and permissions matrix.',
      newRoleBtn: 'New Role',
      searchPlaceholder: 'Search role or description...',
      noPermission: 'Insufficient permissions to view roles.',
      readOnlyHint: 'Read-only view: only Platform Admin can modify roles.',
      colRole: 'Role',
      colCode: 'Code',
      colPermissions: 'Permissions',
      colUsers: 'Users',
      colType: 'Type',
      colActions: 'Actions',
      systemLabel: 'SYSTEM',
      customLabel: 'CUSTOM',
      editBtn: 'Edit role',
      deleteBtn: 'Delete role',
      deleteConfirmTitle: 'Delete role?',
      deleteConfirmDesc: 'This custom role will be permanently removed.',
      drawerCreateTitle: 'New Role',
      drawerCreateSubtitle: 'Define role code and authorized permissions.',
      drawerEditTitle: 'Edit Role',
      drawerEditSubtitle: 'Update role name, description, and permissions.',
      nameLabel: 'Role name',
      codeLabel: 'Technical code',
      descriptionLabel: 'Description',
      permissionsLabel: 'Authorized permissions',
      cancelBtn: 'Cancel',
      saveBtn: 'Save Role',
      savingBtn: 'Saving...',
      emptyList: 'No roles found.',
      loading: 'Loading roles...',
    },
    apiView: {
      heading: 'API Management',
      subtitle: 'Manage API keys, permissions, rotation, and direct OpenAPI documentation links.',
      tabScalar: 'API Docs',
      tabPlayground: 'Query Playground',
      tabApiKeys: 'API Keys',
      newApiKeyBtn: 'New API Key',
      openapiJsonBtn: 'OpenAPI JSON',
      openScalarNewBtn: 'API Docs',
      contractVersionLabel: 'Version',
      envelopeSpecLabel: 'Envelope',
      endpointLabel: 'Endpoint /api/v1',
      authModeLabel: 'Authentication',
      useSessionAuth: 'Console Session',
      useApiKeyAuth: 'X-API-Key Header',
      apiKeyPlaceholder: 'udc_live_...',
      sendRequestBtn: 'Execute',
      sendingBtn: 'Querying...',
      queryParamsTitle: 'Parameters',
      curlTitle: 'cURL',
      copyCurl: 'Copy cURL',
      copiedCurl: 'Copied',
      responseEnvelopeTitle: 'JSON Envelope Response',
      noResponseYet: 'Select an endpoint and execute a request.',
      headersSummary: 'Headers',
      triggerSourceLabel: 'Source',
      pageLabel: 'Page',
      pageSizeLabel: 'Page size',
      searchLabel: 'Search',
      statusFilterLabel: 'Run status',
      sourceFilterLabel: 'Source ID',
      municipalityLabel: 'Municipality',
      categoryLabel: 'Category',
      keyNameLabel: 'Integration name',
      keyScopesLabel: 'Authorized scopes',
      mintKeyBtn: 'Create API Key',
      plaintextBannerTitle: 'API Key created — copy it now (plaintext will not be shown again)',
      plaintextBannerHint: 'Send this key in the X-API-Key header.',
      copyKeyBtn: 'Copy key',
      copiedKeyBtn: 'Copied',
      revokeBtn: 'Revoke key',
      revokeConfirmTitle: 'Revoke API Key?',
      revokeConfirmDesc: 'Integrations using this key will immediately receive HTTP 401.',
      revokedLabel: 'REVOKED',
      activeLabel: 'ACTIVE',
      emptyKeys: 'No API keys created yet.',
    },
    jobsView: {
      heading: 'Extraction Jobs',
      subtitle: 'Define collection rules, folder/file Regex filters, parser options, and retry policies.',
      newJobBtn: 'New Job',
      searchPlaceholder: 'Search job name, source, or regex...',
      allModes: 'All modes',
      modeLatest: 'Latest file',
      modeIncremental: 'Incremental (SHA-256)',
      modeAggregate: 'Aggregate multi-file',
      colJob: 'Job',
      colSource: 'Source',
      colCronNext: 'Cron / Next Run',
      colMode: 'Mode',
      colRegexFormats: 'Regex & Formats',
      colStatus: 'Status',
      colLastRun: 'Last Outcome',
      actionRun: 'Run job now',
      actionEdit: 'Edit job',
      actionPause: 'Pause job',
      actionResume: 'Resume job',
      actionDelete: 'Delete job',
      drawerCreateTitle: 'New Scheduled Job',
      drawerEditTitle: 'Edit Scheduled Job',
      drawerSubtitle: 'Link a source, configure Cron frequency, and define file/folder Regex matching rules.',
      fieldName: 'Job Name',
      fieldDesc: 'Description',
      fieldSource: 'Linked Source',
      fieldCron: 'Cron Expression',
      fieldMode: 'Extraction / Aggregation Mode',
      fieldBasePath: 'Base Folder / Path (optional)',
      fieldRecursive: 'Recursive subfolder scan',
      fieldIncludeRegex: 'Include Regex (file/path)',
      fieldExcludeRegex: 'Exclude Regex (optional)',
      fieldFormats: 'Allowed File Formats',
      fieldDelimiter: 'CSV / TXT Delimiter',
      fieldExcelSheet: 'Excel Sheet Name (optional)',
      fieldSkipRows: 'Skip Header Rows',
      fieldUnpackArchives: 'Unpack .zip archives',
      fieldRetryMax: 'Max Retries',
      fieldTimeout: 'Timeout (s)',
      fieldEnabled: 'Job enabled in scheduler',
      testRegexBtn: 'Test Regex Live',
      testingRegexBtn: 'Testing...',
      previewSummary: 'Scanned / matched / excluded files',
      deleteConfirmTitle: 'Delete scheduled job?',
      deleteConfirmDesc: 'This job will be removed from the scheduler. Source config and run history are preserved.',
    },
    schemasView: {
      heading: 'Schemas & Data Contracts',
      subtitle:
        'Define universal dataset schemas, auto-discover columns from sample files, and enforce Quality Gates and Drift Policies.',
      newSchemaBtn: 'New Schema',
      searchPlaceholder: 'Search dataset ID, name, or field...',
      colSchema: 'Dataset / Schema',
      colVersion: 'Version',
      colPrimaryKey: 'Primary Key',
      colFields: 'Fields',
      colDrift: 'Drift Policy',
      colQualityGate: 'Quality Gate',
      colRecords: 'Records',
      actionEdit: 'Edit contract',
      actionDelete: 'Delete schema',
      drawerCreateTitle: 'New Dataset Schema',
      drawerEditTitle: 'Edit Dataset Contract',
      drawerSubtitle: 'Configure typed fields, cross-field rules, extra-column drift policy, and batch quality gates.',
      inferTitle: 'Auto-Discover Schema from Sample File',
      inferHint:
        'Upload a CSV, Excel, JSON, JSONL, XML, TXT, PDF, or ZIP sample to automatically infer fields, types, and primary key.',
      inferBtn: 'Auto-Discover File',
      inferringBtn: 'Analyzing file...',
      fieldId: 'Dataset ID (snake_case, e.g. supplier_invoices)',
      fieldName: 'Display name',
      fieldDesc: 'Description',
      fieldDriftPolicy: 'Extra Column Policy (Schema Drift)',
      sectionFields: 'Columns & Row Validation Rules',
      addFieldBtn: 'Add Field',
      sectionPrimaryKey: 'Primary Key (Upsert / Deduplication)',
      sectionQualityGate: 'Batch Quality Gate',
      fieldMaxQuarantinePct: 'Max Quarantine %',
      fieldMinRows: 'Minimum Rows',
      fieldDuplicateStrategy: 'Intra-Batch Duplicate Strategy',
      sectionCrossRules: 'Cross-Field Rules (e.g. end_date >= start_date)',
      addRuleBtn: 'Add Rule',
      deleteConfirmTitle: 'Delete dataset schema?',
      deleteConfirmDesc: 'This schema and its records will be removed if no source references it.',
      systemBadge: 'SYSTEM',
      customBadge: 'CUSTOM',
    },
    mappingDrawer: {
      title: 'Column Mapping & Transforms',
      subtitle: 'Bind incoming source columns to target schema contract fields with declarative transforms.',
      autoMatchBtn: 'Auto-Match Columns',
      detectedColsLabel: 'Detected columns in active file:',
      noDetectedCols: 'No active staged file found: enter source column names manually.',
      colTargetField: 'Target Field (Schema)',
      colSourceColumn: 'Source Column',
      colTransform: 'Transform',
      colDefaultValue: 'Default Value',
      saveMappingBtn: 'Save Mapping',
      noSchemaWarning: 'Target schema not found in the Schema Registry.',
    },
  },
};
