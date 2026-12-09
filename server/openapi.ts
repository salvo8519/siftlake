import fs from 'node:fs';

interface VersionManifest {
  version: string;
  apiVersion: string;
  releaseChannel?: string;
}

const versionManifest = JSON.parse(
  fs.readFileSync(new URL('../version.json', import.meta.url), 'utf8'),
) as VersionManifest;

export const APP_VERSION = versionManifest.version;
export const API_VERSION = versionManifest.apiVersion;

export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'SiftLake — Public Datasets & Operations API',
      version: API_VERSION,
      summary:
        'Schema-driven, versioned REST API with standardized response envelopes for querying dynamic datasets, run audits, quarantine records, and raw RustFS archives.',
      description:
        'All endpoints under `/api/v1` enforce strict workspace isolation and return a uniform JSON envelope containing `api_version`, `request_id`, `timestamp`, `tenant_id`, `success`, `data`, `meta`, and `error`. Authenticate using an `X-API-Key` header or a console `Authorization: Bearer <token>`.',
      contact: {
        name: 'SiftLake Engineering',
      },
    },
    servers: [
      {
        url: '/',
        description: 'Current Console & API Gateway',
      },
    ],
    tags: [
      { name: 'System', description: 'Health, contract metadata, and workspace discovery' },
      {
        name: 'Datasets',
        description: 'Discover registered dataset schemas and query or export validated records dynamically',
      },
      {
        name: 'Runs & Operations',
        description: 'Inspect collector_runs ledger, trigger pipeline runs, and push inbound payloads',
      },
      { name: 'Quarantine & Raw', description: 'Inspect isolated invalid rows and immutable RustFS raw archives' },
    ],
    security: [{ ApiKeyAuth: [] }, { BearerSessionAuth: [] }],
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description: 'Workspace-scoped API key generated in API Management (format: udc_live_...).',
        },
        BearerSessionAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'UDC-HMAC-Session',
          description: 'Console session Bearer token.',
        },
      },
      parameters: {
        TenantHeader: {
          name: 'X-Tenant-Id',
          in: 'header',
          required: false,
          description: 'Optional workspace identifier header.',
          schema: { type: 'string', example: 'workspace-default' },
        },
        PageParam: {
          name: 'page',
          in: 'query',
          required: false,
          schema: { type: 'integer', minimum: 1, default: 1 },
        },
        PageSizeParam: {
          name: 'page_size',
          in: 'query',
          required: false,
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
        },
      },
      schemas: {
        EnvelopeMeta: {
          type: 'object',
          properties: {
            dataset_id: { type: 'string', example: 'supplier_invoices' },
            schema_version: { type: 'integer', example: 2 },
            page: { type: 'integer', example: 1 },
            page_size: { type: 'integer', example: 25 },
            total_items: { type: 'integer', example: 42 },
            total_pages: { type: 'integer', example: 2 },
            filters: { type: 'object', additionalProperties: true },
          },
        },
        EnvelopeError: {
          type: 'object',
          required: ['code', 'message'],
          properties: {
            code: { type: 'string', example: 'UNAUTHORIZED' },
            message: { type: 'string', example: 'Missing or invalid credentials' },
            details: { type: ['object', 'string', 'null'] },
          },
        },
        ErrorEnvelope: {
          type: 'object',
          required: ['api_version', 'request_id', 'timestamp', 'tenant_id', 'success', 'data', 'meta', 'error'],
          properties: {
            api_version: { type: 'string', example: API_VERSION },
            request_id: { type: 'string', format: 'uuid' },
            timestamp: { type: 'string', format: 'date-time' },
            tenant_id: { type: ['string', 'null'], example: 'workspace-default' },
            success: { type: 'boolean', const: false },
            data: { type: 'null' },
            meta: { type: 'null' },
            error: { $ref: '#/components/schemas/EnvelopeError' },
          },
        },
        DatasetFieldDef: {
          type: 'object',
          required: ['name', 'type', 'required'],
          properties: {
            name: { type: 'string', example: 'invoice_id' },
            type: { type: 'string', enum: ['string', 'number', 'integer', 'boolean', 'date', 'timestamp', 'enum'] },
            required: { type: 'boolean', example: true },
            minLength: { type: 'integer' },
            maxLength: { type: 'integer' },
            min: { type: 'number' },
            max: { type: 'number' },
            gt: { type: 'number' },
            regex: { type: 'string' },
            enumValues: { type: 'array', items: { type: 'string' } },
            description: { type: 'string' },
          },
        },
        DatasetSchema: {
          type: 'object',
          required: ['id', 'name', 'version', 'primaryKeyFields', 'driftPolicy', 'fields', 'recordCount'],
          properties: {
            id: { type: 'string', example: 'supplier_invoices' },
            name: { type: 'string', example: 'Supplier Invoices' },
            description: { type: 'string' },
            version: { type: 'integer', example: 1 },
            primaryKeyFields: { type: 'array', items: { type: 'string' }, example: ['invoice_id'] },
            driftPolicy: { type: 'string', enum: ['STRICT', 'IGNORE_EXTRA', 'FLEX'] },
            fields: { type: 'array', items: { $ref: '#/components/schemas/DatasetFieldDef' } },
            isSystem: { type: 'boolean' },
            recordCount: { type: 'integer', example: 128 },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        DatasetRecord: {
          type: 'object',
          required: [
            'datasetId',
            'recordKey',
            'schemaVersion',
            'data',
            'extra',
            'sourceId',
            'sourceRunId',
            'updatedAt',
          ],
          properties: {
            datasetId: { type: 'string', example: 'supplier_invoices' },
            recordKey: { type: 'string', example: 'INV-2026-0042' },
            schemaVersion: { type: 'integer', example: 1 },
            data: {
              type: 'object',
              description: 'Validated payload fields conforming to the registered DatasetSchema contract.',
              additionalProperties: true,
              example: {
                invoice_id: 'INV-2026-0042',
                vendor: 'Acme Logistics',
                amount_eur: 14500.5,
                issued_on: '2026-11-20',
              },
            },
            extra: {
              type: 'object',
              description: 'Additional non-contract fields retained when driftPolicy is FLEX.',
              additionalProperties: true,
            },
            sourceId: { type: 'string', example: 'erp_invoices_sftp' },
            sourceRunId: { type: 'string', format: 'uuid' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        CollectorRun: {
          type: 'object',
          properties: {
            run_id: { type: 'string', format: 'uuid' },
            source_id: { type: 'string', example: 'erp_invoices_sftp' },
            payload_sha256: { type: 'string' },
            started_at: { type: 'string', format: 'date-time' },
            finished_at: { type: 'string', format: 'date-time' },
            status: { type: 'string', enum: ['RUNNING', 'SUCCESS', 'PARTIAL', 'FAILED', 'SKIPPED'] },
            rows_read: { type: 'integer' },
            rows_valid: { type: 'integer' },
            rows_quarantined: { type: 'integer' },
            error_summary: { type: ['string', 'null'] },
          },
        },
        QuarantineRow: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            run_id: { type: 'string', format: 'uuid' },
            source_id: { type: 'string' },
            row_index: { type: 'integer' },
            error_code: { type: 'string', example: 'OUT_OF_RANGE' },
            error_detail: { type: 'string' },
            raw_record: { type: 'object', additionalProperties: true },
            created_at: { type: 'string', format: 'date-time' },
          },
        },
        RawObject: {
          type: 'object',
          properties: {
            uri: { type: 'string', example: 's3://collector-raw/raw/erp_invoices_sftp/2026-11-28/uuid_export.csv' },
            bucket: { type: 'string', example: 'collector-raw' },
            key: { type: 'string' },
            source_id: { type: 'string' },
            run_id: { type: 'string', format: 'uuid' },
            filename: { type: 'string' },
            sha256: { type: 'string' },
            size_bytes: { type: 'integer' },
            uploaded_at: { type: 'string', format: 'date-time' },
          },
        },
        TenantSummary: {
          type: 'object',
          properties: {
            id: { type: 'string', example: 'workspace-default' },
            slug: { type: 'string', example: 'default' },
            name: { type: 'string', example: 'SiftLake Workspace' },
            status: { type: 'string', enum: ['active', 'suspended'] },
            plan: { type: 'string', enum: ['starter', 'professional', 'enterprise'] },
            region: { type: 'string', example: 'eu-west' },
            role: { type: 'string', enum: ['super_admin', 'tenant_admin', 'operator', 'viewer', 'api_key'] },
          },
        },
        ScheduleCalendar: {
          type: 'object',
          required: ['id', 'name', 'kind', 'timezone', 'rules'],
          properties: {
            id: { type: 'string', example: 'cal_italy_holidays' },
            name: { type: 'string', example: 'Festivita Nazionali Italia' },
            description: { type: 'string' },
            kind: { type: 'string', enum: ['holidays', 'maintenance', 'business_hours', 'custom'] },
            timezone: { type: 'string', example: 'Europe/Rome' },
            rules: {
              type: 'array',
              items: {
                type: 'object',
                required: ['id', 'type'],
                properties: {
                  id: { type: 'string' },
                  type: { type: 'string', enum: ['date', 'date_range', 'weekday_block', 'time_window'] },
                  date: { type: 'string', example: '2026-12-25' },
                  startDate: { type: 'string', example: '2026-08-10' },
                  endDate: { type: 'string', example: '2026-08-20' },
                  daysOfWeek: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 } },
                  startTime: { type: 'string', example: '02:00' },
                  endTime: { type: 'string', example: '04:00' },
                  label: { type: 'string' },
                },
              },
            },
            linkedJobsCount: { type: 'integer', example: 2 },
          },
        },
      },
    },
    paths: {
      '/api/v1/health': {
        get: {
          tags: ['System'],
          summary: 'API health & contract metadata',
          security: [],
          responses: {
            '200': {
              description: 'Operational status envelope',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      api_version: { type: 'string', example: API_VERSION },
                      request_id: { type: 'string', format: 'uuid' },
                      timestamp: { type: 'string', format: 'date-time' },
                      tenant_id: { type: 'string' },
                      success: { type: 'boolean', const: true },
                      data: {
                        type: 'object',
                        properties: {
                          status: { type: 'string', example: 'ok' },
                          contract_version: { type: 'string', example: API_VERSION },
                          docs_url: { type: 'string', example: '/api/docs' },
                          openapi_url: { type: 'string', example: '/api/v1/openapi.json' },
                        },
                      },
                      meta: { type: 'null' },
                      error: { type: 'null' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/tenants': {
        get: {
          tags: ['System'],
          summary: 'List workspaces accessible by the current credential',
          parameters: [{ $ref: '#/components/parameters/TenantHeader' }],
          responses: {
            '200': {
              description: 'List of authorized workspaces wrapped in envelope',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      api_version: { type: 'string' },
                      request_id: { type: 'string', format: 'uuid' },
                      timestamp: { type: 'string', format: 'date-time' },
                      tenant_id: { type: ['string', 'null'] },
                      success: { type: 'boolean', const: true },
                      data: { type: 'array', items: { $ref: '#/components/schemas/TenantSummary' } },
                      meta: { $ref: '#/components/schemas/EnvelopeMeta' },
                      error: { type: 'null' },
                    },
                  },
                },
              },
            },
            '401': {
              description: 'Unauthorized',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/api/v1/datasets': {
        get: {
          tags: ['Datasets'],
          summary: 'List all registered dynamic dataset schemas and record counts',
          description:
            'Returns every dataset contract currently registered in the Schema Registry along with its fields, version, drift policy, and stored record count.',
          parameters: [{ $ref: '#/components/parameters/TenantHeader' }],
          responses: {
            '200': {
              description: 'Registered dataset schemas envelope',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      api_version: { type: 'string' },
                      request_id: { type: 'string', format: 'uuid' },
                      timestamp: { type: 'string', format: 'date-time' },
                      tenant_id: { type: 'string' },
                      success: { type: 'boolean', const: true },
                      data: { type: 'array', items: { $ref: '#/components/schemas/DatasetSchema' } },
                      meta: { $ref: '#/components/schemas/EnvelopeMeta' },
                      error: { type: 'null' },
                    },
                  },
                },
              },
            },
            '401': {
              description: 'Unauthorized',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/api/v1/datasets/{datasetId}/records': {
        get: {
          tags: ['Datasets'],
          summary: 'Query validated records from any registered dataset',
          description:
            'Returns paginated, schema-validated records for any dataset ID registered in the Schema Registry.',
          parameters: [
            { $ref: '#/components/parameters/TenantHeader' },
            { name: 'datasetId', in: 'path', required: true, schema: { type: 'string', example: 'supplier_invoices' } },
            { $ref: '#/components/parameters/PageParam' },
            { $ref: '#/components/parameters/PageSizeParam' },
            {
              name: 'search',
              in: 'query',
              schema: { type: 'string' },
              description: 'Full-text search across record_key and JSON payload',
            },
            {
              name: 'sort_by',
              in: 'query',
              schema: { type: 'string' },
              description: 'Field name defined in the dataset schema or record_key',
            },
            { name: 'sort_dir', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
          ],
          responses: {
            '200': {
              description: 'Paginated dynamic dataset records envelope',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      api_version: { type: 'string' },
                      request_id: { type: 'string', format: 'uuid' },
                      timestamp: { type: 'string', format: 'date-time' },
                      tenant_id: { type: 'string' },
                      success: { type: 'boolean', const: true },
                      data: { type: 'array', items: { $ref: '#/components/schemas/DatasetRecord' } },
                      meta: { $ref: '#/components/schemas/EnvelopeMeta' },
                      error: { type: 'null' },
                    },
                  },
                },
              },
            },
            '401': {
              description: 'Unauthorized',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
            '404': {
              description: 'Dataset schema not found',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/api/v1/datasets/{datasetId}/records/{recordKey}': {
        get: {
          tags: ['Datasets'],
          summary: 'Get a single validated record by record_key',
          description:
            'Retrieves a single record from any registered dataset using its primary composite `record_key`.',
          parameters: [
            { $ref: '#/components/parameters/TenantHeader' },
            { name: 'datasetId', in: 'path', required: true, schema: { type: 'string', example: 'supplier_invoices' } },
            { name: 'recordKey', in: 'path', required: true, schema: { type: 'string', example: 'INV-2026-0042' } },
          ],
          responses: {
            '200': {
              description: 'Single dataset record envelope',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      api_version: { type: 'string' },
                      request_id: { type: 'string', format: 'uuid' },
                      timestamp: { type: 'string', format: 'date-time' },
                      tenant_id: { type: 'string' },
                      success: { type: 'boolean', const: true },
                      data: { $ref: '#/components/schemas/DatasetRecord' },
                      meta: { type: 'null' },
                      error: { type: 'null' },
                    },
                  },
                },
              },
            },
            '401': {
              description: 'Unauthorized',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
            '404': {
              description: 'Dataset or record not found',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/api/v1/datasets/{datasetId}/export': {
        get: {
          tags: ['Datasets'],
          summary: 'Export validated records from any registered dataset as CSV or JSON',
          parameters: [
            { $ref: '#/components/parameters/TenantHeader' },
            { name: 'datasetId', in: 'path', required: true, schema: { type: 'string', example: 'supplier_invoices' } },
            { name: 'format', in: 'query', schema: { type: 'string', enum: ['csv', 'json'], default: 'csv' } },
            { name: 'search', in: 'query', schema: { type: 'string' } },
          ],
          responses: {
            '200': {
              description: 'Downloadable CSV or JSON export of validated dataset records',
              content: {
                'text/csv': { schema: { type: 'string' } },
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      datasetId: { type: 'string' },
                      schemaVersion: { type: 'integer' },
                      total: { type: 'integer' },
                      records: { type: 'array', items: { $ref: '#/components/schemas/DatasetRecord' } },
                    },
                  },
                },
              },
            },
            '401': {
              description: 'Unauthorized',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
            '404': {
              description: 'Dataset schema not found',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/api/v1/runs': {
        get: {
          tags: ['Runs & Operations'],
          summary: 'Query collector_runs audit ledger',
          parameters: [
            { $ref: '#/components/parameters/TenantHeader' },
            { $ref: '#/components/parameters/PageParam' },
            { $ref: '#/components/parameters/PageSizeParam' },
            {
              name: 'source_id',
              in: 'query',
              schema: { type: 'string' },
              description: 'Filter by configured source identifier',
            },
            {
              name: 'status',
              in: 'query',
              schema: { type: 'string', enum: ['RUNNING', 'SUCCESS', 'PARTIAL', 'FAILED', 'SKIPPED'] },
            },
          ],
          responses: {
            '200': {
              description: 'Paginated collector_runs envelope',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      api_version: { type: 'string' },
                      request_id: { type: 'string', format: 'uuid' },
                      timestamp: { type: 'string', format: 'date-time' },
                      tenant_id: { type: 'string' },
                      success: { type: 'boolean', const: true },
                      data: { type: 'array', items: { $ref: '#/components/schemas/CollectorRun' } },
                      meta: { $ref: '#/components/schemas/EnvelopeMeta' },
                      error: { type: 'null' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/runs/{runId}': {
        get: {
          tags: ['Runs & Operations'],
          summary: 'Get run details including quarantine summary and raw archive URI',
          parameters: [
            { $ref: '#/components/parameters/TenantHeader' },
            { name: 'runId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'Run detail envelope',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      api_version: { type: 'string' },
                      request_id: { type: 'string', format: 'uuid' },
                      timestamp: { type: 'string', format: 'date-time' },
                      tenant_id: { type: 'string' },
                      success: { type: 'boolean', const: true },
                      data: {
                        type: 'object',
                        properties: {
                          run: { $ref: '#/components/schemas/CollectorRun' },
                          raw_object: { oneOf: [{ $ref: '#/components/schemas/RawObject' }, { type: 'null' }] },
                          quarantine_count: { type: 'integer' },
                        },
                      },
                      meta: { type: 'null' },
                      error: { type: 'null' },
                    },
                  },
                },
              },
            },
            '404': {
              description: 'Not Found',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/api/v1/runs/trigger': {
        post: {
          tags: ['Runs & Operations'],
          summary: 'Trigger a collection pipeline run for one or all enabled sources',
          description:
            'Requires operator/admin role or an API key carrying the `pipeline:trigger` scope. Pass `"all"` or any registered `source_id`.',
          parameters: [{ $ref: '#/components/parameters/TenantHeader' }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['source_id'],
                  properties: {
                    source_id: {
                      type: 'string',
                      default: 'all',
                      example: 'all',
                      description:
                        'Set to "all" to run every enabled source, or provide a specific registered source_id.',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Execution trace envelope',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      api_version: { type: 'string' },
                      request_id: { type: 'string', format: 'uuid' },
                      timestamp: { type: 'string', format: 'date-time' },
                      tenant_id: { type: 'string' },
                      success: { type: 'boolean', const: true },
                      data: { type: 'array', items: { type: 'object' } },
                      meta: { type: 'object' },
                      error: { type: 'null' },
                    },
                  },
                },
              },
            },
            '403': {
              description: 'Forbidden',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/api/v1/quarantine': {
        get: {
          tags: ['Quarantine & Raw'],
          summary: 'Query isolated invalid records from quarantine_rows',
          parameters: [
            { $ref: '#/components/parameters/TenantHeader' },
            { $ref: '#/components/parameters/PageParam' },
            { $ref: '#/components/parameters/PageSizeParam' },
            { name: 'source_id', in: 'query', schema: { type: 'string' } },
            { name: 'run_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
            { name: 'error_code', in: 'query', schema: { type: 'string' } },
          ],
          responses: {
            '200': {
              description: 'Paginated quarantine_rows envelope',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      api_version: { type: 'string' },
                      request_id: { type: 'string', format: 'uuid' },
                      timestamp: { type: 'string', format: 'date-time' },
                      tenant_id: { type: 'string' },
                      success: { type: 'boolean', const: true },
                      data: { type: 'array', items: { $ref: '#/components/schemas/QuarantineRow' } },
                      meta: { $ref: '#/components/schemas/EnvelopeMeta' },
                      error: { type: 'null' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/ingest/{sourceId}': {
        post: {
          tags: ['Runs & Operations'],
          summary: 'Push inbound payload directly into a source pipeline (supports HMAC-SHA256 verification)',
          parameters: [
            { $ref: '#/components/parameters/TenantHeader' },
            { name: 'sourceId', in: 'path', required: true, schema: { type: 'string' } },
            {
              name: 'X-UDC-Signature-256',
              in: 'header',
              required: false,
              schema: { type: 'string', example: 'sha256=...' },
            },
            { name: 'X-UDC-Timestamp', in: 'header', required: false, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'Pipeline execution trace envelope' },
            '401': {
              description: 'Missing or invalid HMAC signature',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
            '403': {
              description: 'Webhook Push disabled',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/api/v1/raw-objects': {
        get: {
          tags: ['Quarantine & Raw'],
          summary: 'List immutable raw payloads archived on RustFS',
          parameters: [
            { $ref: '#/components/parameters/TenantHeader' },
            { $ref: '#/components/parameters/PageParam' },
            { $ref: '#/components/parameters/PageSizeParam' },
            { name: 'source_id', in: 'query', schema: { type: 'string' } },
          ],
          responses: {
            '200': {
              description: 'Paginated RustFS raw objects envelope',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      api_version: { type: 'string' },
                      request_id: { type: 'string', format: 'uuid' },
                      timestamp: { type: 'string', format: 'date-time' },
                      tenant_id: { type: 'string' },
                      success: { type: 'boolean', const: true },
                      data: { type: 'array', items: { $ref: '#/components/schemas/RawObject' } },
                      meta: { $ref: '#/components/schemas/EnvelopeMeta' },
                      error: { type: 'null' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/sources/{sourceId}/mapping/preview': {
        post: {
          tags: ['Runs & Operations'],
          summary: 'Live row-by-row column mapping, transform & contract preview',
          parameters: [{ name: 'sourceId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Side-by-side raw vs transformed mapping preview' } },
        },
      },
      '/api/schemas/{schemaId}/versions': {
        get: {
          tags: ['Datasets'],
          summary: 'List immutable schema version history snapshots',
          parameters: [{ name: 'schemaId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Ordered list of schema version snapshots' } },
        },
      },
      '/api/schemas/{schemaId}/diff': {
        post: {
          tags: ['Datasets'],
          summary: 'Compute structural diff and breaking change report between schema versions',
          parameters: [{ name: 'schemaId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Structural diff result' } },
        },
      },
      '/api/schemas/{schemaId}/backfill': {
        post: {
          tags: ['Datasets'],
          summary: 'Run dry-run or atomic backfill of historical records to the latest schema version',
          parameters: [{ name: 'schemaId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Backfill execution or dry-run report' } },
        },
      },
      '/api/lineage': {
        get: {
          tags: ['Datasets'],
          summary: 'Query column-level data lineage from source file/column through transform to target field',
          parameters: [
            { name: 'datasetId', in: 'query', schema: { type: 'string' } },
            { name: 'fieldName', in: 'query', schema: { type: 'string' } },
            { name: 'sourceId', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Column lineage edges' } },
        },
      },
      '/api/auth/oidc/status': {
        get: {
          tags: ['System'],
          summary: 'Check Enterprise OIDC/SSO status and authorized callback URL',
          responses: { '200': { description: 'OIDC configuration status' } },
        },
      },
      '/api/admin/security/rotate-key': {
        post: {
          tags: ['System'],
          summary: 'Zero-downtime Master Key rotation re-encrypting all stored secrets',
          responses: { '200': { description: 'Key rotation report' } },
        },
      },
      '/api/admin/queue': {
        get: {
          tags: ['Runs & Operations'],
          summary: 'Inspect NATS JetStream worker queue config, metrics, and DLQ jobs',
          responses: { '200': { description: 'NATS queue state' } },
        },
      },
      '/api/admin/backups/run': {
        post: {
          tags: ['System'],
          summary: 'Create AES-256-GCM encrypted gzipped database snapshot with SHA-256 checksum',
          responses: { '201': { description: 'Created encrypted snapshot' } },
        },
      },
      '/api/admin/backups/{backupId}/verify-restore': {
        post: {
          tags: ['System'],
          summary: 'Decrypt, decompress to temp SQLite DB, and run PRAGMA integrity_check',
          parameters: [{ name: 'backupId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Verified restore report' } },
        },
      },
      '/api/v1/calendars': {
        get: {
          tags: ['Runs & Operations'],
          summary: 'List reusable operational calendars (holidays, blackout maintenance windows, business days)',
          parameters: [
            { $ref: '#/components/parameters/TenantHeader' },
            { $ref: '#/components/parameters/PageParam' },
            { $ref: '#/components/parameters/PageSizeParam' },
          ],
          responses: {
            '200': {
              description: 'Paginated reusable operational calendars envelope',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      api_version: { type: 'string' },
                      request_id: { type: 'string', format: 'uuid' },
                      timestamp: { type: 'string', format: 'date-time' },
                      tenant_id: { type: 'string' },
                      success: { type: 'boolean', const: true },
                      data: { type: 'array', items: { $ref: '#/components/schemas/ScheduleCalendar' } },
                      meta: { $ref: '#/components/schemas/EnvelopeMeta' },
                      error: { type: 'null' },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          tags: ['Runs & Operations'],
          summary: 'Create a reusable operational calendar with exclusion dates or blackout windows',
          parameters: [{ $ref: '#/components/parameters/TenantHeader' }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ScheduleCalendar' },
              },
            },
          },
          responses: {
            '201': { description: 'Created operational calendar envelope' },
            '400': {
              description: 'Invalid calendar payload',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/api/v1/calendars/{id}': {
        put: {
          tags: ['Runs & Operations'],
          summary: 'Update an existing reusable operational calendar',
          parameters: [
            { $ref: '#/components/parameters/TenantHeader' },
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ScheduleCalendar' },
              },
            },
          },
          responses: {
            '200': { description: 'Updated calendar envelope' },
            '404': {
              description: 'Calendar not found',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
        delete: {
          tags: ['Runs & Operations'],
          summary: 'Delete an operational calendar and automatically unlink it from scheduled jobs',
          parameters: [
            { $ref: '#/components/parameters/TenantHeader' },
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'Deletion summary envelope' },
            '404': {
              description: 'Calendar not found',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
      '/api/v1/schedule/preview': {
        post: {
          tags: ['Runs & Operations'],
          summary: 'Simulate next valid runs and skipped blackout occurrences for a visual or cron schedule',
          parameters: [{ $ref: '#/components/parameters/TenantHeader' }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    cronExpression: { type: 'string', example: '0 8 * * 1-5' },
                    scheduleConfig: { type: 'object', additionalProperties: true },
                    count: { type: 'integer', minimum: 1, maximum: 20, default: 5 },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description:
                'Schedule preview with human-readable summaries, upcoming valid runs, and skipped occurrences',
            },
            '400': {
              description: 'Invalid schedule configuration',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
            },
          },
        },
      },
    },
  };
}
