CREATE TABLE "column_lineage_edges" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"source_id" text NOT NULL,
	"run_id" uuid NOT NULL,
	"source_file" text NOT NULL,
	"source_column" text NOT NULL,
	"transform" text DEFAULT 'none' NOT NULL,
	"target_dataset_id" text NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"target_field" text NOT NULL,
	"sample_count" integer DEFAULT 0 NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dataset_records" (
	"tenant_id" text NOT NULL,
	"dataset_id" text NOT NULL,
	"record_key" text NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"data" jsonb NOT NULL,
	"extra" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source_id" text NOT NULL,
	"source_run_id" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dataset_records_tenant_id_dataset_id_record_key_pk" PRIMARY KEY("tenant_id","dataset_id","record_key")
);
--> statement-breakpoint
CREATE TABLE "dataset_schema_versions" (
	"tenant_id" text NOT NULL,
	"schema_id" text NOT NULL,
	"version" integer NOT NULL,
	"primary_key" jsonb DEFAULT '["id"]'::jsonb NOT NULL,
	"fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cross_field_rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"drift_policy" text DEFAULT 'IGNORE_EXTRA' NOT NULL,
	"quality_gate" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"change_summary" text DEFAULT '' NOT NULL,
	"created_by" text DEFAULT 'system' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dataset_schema_versions_tenant_id_schema_id_version_pk" PRIMARY KEY("tenant_id","schema_id","version")
);
--> statement-breakpoint
CREATE TABLE "dataset_schemas" (
	"tenant_id" text NOT NULL,
	"id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"primary_key" jsonb DEFAULT '["id"]'::jsonb NOT NULL,
	"fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cross_field_rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"drift_policy" text DEFAULT 'IGNORE_EXTRA' NOT NULL,
	"quality_gate" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dataset_schemas_tenant_id_id_pk" PRIMARY KEY("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE "source_mappings" (
	"tenant_id" text NOT NULL,
	"source_id" text NOT NULL,
	"mappings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_mappings_tenant_id_source_id_pk" PRIMARY KEY("tenant_id","source_id")
);
--> statement-breakpoint
CREATE TABLE "collector_locks" (
	"tenant_id" text NOT NULL,
	"source_id" text NOT NULL,
	"locked_by" text NOT NULL,
	"acquired_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "collector_locks_tenant_id_source_id_pk" PRIMARY KEY("tenant_id","source_id")
);
--> statement-breakpoint
CREATE TABLE "collector_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"timestamp" timestamp with time zone DEFAULT now() NOT NULL,
	"level" text NOT NULL,
	"component" text NOT NULL,
	"source_id" text NOT NULL,
	"run_id" uuid NOT NULL,
	"msg" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "collector_runs" (
	"run_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"source_id" text NOT NULL,
	"payload_sha256" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status" text NOT NULL,
	"rows_read" integer DEFAULT 0 NOT NULL,
	"rows_valid" integer DEFAULT 0 NOT NULL,
	"rows_quarantined" integer DEFAULT 0 NOT NULL,
	"error_summary" text
);
--> statement-breakpoint
CREATE TABLE "quarantine_rows" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"run_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"row_index" integer NOT NULL,
	"error_code" text NOT NULL,
	"error_detail" text NOT NULL,
	"raw_record" jsonb NOT NULL,
	"resolution_status" text DEFAULT 'OPEN' NOT NULL,
	"resolution_note" text,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rustfs_objects" (
	"uri" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"bucket" text NOT NULL,
	"object_key" text NOT NULL,
	"source_id" text NOT NULL,
	"run_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"sha256" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"preview" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"actor_username" text NOT NULL,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" text NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"prev_hash" text,
	"entry_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "console_roles" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"permissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "console_roles_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "console_users" (
	"id" text PRIMARY KEY NOT NULL,
	"username" text DEFAULT '' NOT NULL,
	"email" text NOT NULL,
	"full_name" text NOT NULL,
	"password_hash" text NOT NULL,
	"role_code" text DEFAULT 'operator' NOT NULL,
	"global_role" text DEFAULT 'member' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "console_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "tenant_api_keys" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"rate_limit_tier" text DEFAULT 'starter' NOT NULL,
	"rate_limit_per_min" integer DEFAULT 60 NOT NULL,
	"daily_quota" integer DEFAULT 10000 NOT NULL,
	"revoked" boolean DEFAULT false NOT NULL,
	CONSTRAINT "tenant_api_keys_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "tenant_memberships" (
	"user_id" text NOT NULL,
	"tenant_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_memberships_user_id_tenant_id_pk" PRIMARY KEY("user_id","tenant_id")
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"plan" text DEFAULT 'enterprise' NOT NULL,
	"region" text DEFAULT 'eu-west' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenants_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "user_sessions" (
	"jti" text PRIMARY KEY NOT NULL,
	"tenant_id" text DEFAULT 'default' NOT NULL,
	"user_id" text NOT NULL,
	"ip_address" text DEFAULT 'unknown' NOT NULL,
	"user_agent" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "collector_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"source_id" text NOT NULL,
	"cron_expression" text DEFAULT '0 */6 * * *' NOT NULL,
	"schedule_config" jsonb,
	"mode" text DEFAULT 'latest' NOT NULL,
	"base_path" text DEFAULT '/' NOT NULL,
	"recursive" boolean DEFAULT true NOT NULL,
	"include_regex" text DEFAULT '' NOT NULL,
	"exclude_regex" text DEFAULT '' NOT NULL,
	"file_formats" jsonb DEFAULT '["csv"]'::jsonb NOT NULL,
	"parser_options" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"retry_max" integer DEFAULT 3 NOT NULL,
	"timeout_seconds" integer DEFAULT 60 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_run_at" timestamp with time zone,
	"last_status" text,
	"last_matched_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "schedule_calendars" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"timezone" text DEFAULT 'Europe/Rome' NOT NULL,
	"kind" text DEFAULT 'custom' NOT NULL,
	"rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scheduler_state" (
	"tenant_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_tick_at" timestamp with time zone,
	"total_scheduled_runs" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "backup_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"target" text DEFAULT 'full' NOT NULL,
	"storage_uri" text NOT NULL,
	"checksum_sha256" text NOT NULL,
	"size_bytes" bigint DEFAULT 0 NOT NULL,
	"encrypted" boolean DEFAULT true NOT NULL,
	"key_version" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'COMPLETED' NOT NULL,
	"restore_verified" boolean DEFAULT false NOT NULL,
	"restore_verified_at" timestamp with time zone,
	"restore_detail" text,
	"created_by" text DEFAULT 'system' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "encryption_keys" (
	"version" integer PRIMARY KEY NOT NULL,
	"provider" text DEFAULT 'local_env' NOT NULL,
	"salt" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text DEFAULT 'system' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "enterprise_security_config" (
	"tenant_id" text PRIMARY KEY NOT NULL,
	"oidc" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"kms" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"queue" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mtls_certificates" (
	"tenant_id" text NOT NULL,
	"service_key" text NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"cert_pem" text NOT NULL,
	"key_pem_enc" text NOT NULL,
	"ca_pem" text DEFAULT '' NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"issuer" text DEFAULT '' NOT NULL,
	"valid_from" timestamp with time zone,
	"valid_to" timestamp with time zone,
	"fingerprint_sha256" text DEFAULT '' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mtls_certificates_tenant_id_service_key_pk" PRIMARY KEY("tenant_id","service_key")
);
--> statement-breakpoint
CREATE TABLE "worker_queue_jobs" (
	"job_id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"source_id" text NOT NULL,
	"run_id" uuid,
	"subject" text DEFAULT 'udc.jobs.dispatch' NOT NULL,
	"payload_bytes" bigint DEFAULT 0 NOT NULL,
	"execution_mode" text DEFAULT 'jetstream' NOT NULL,
	"status" text DEFAULT 'QUEUED' NOT NULL,
	"worker_id" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"payload_meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "collector_sources" (
	"id" text NOT NULL,
	"tenant_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"connector" text NOT NULL,
	"format" text NOT NULL,
	"schedule" text DEFAULT '0 */6 * * *' NOT NULL,
	"endpoint_or_path" text DEFAULT '' NOT NULL,
	"target_table" text NOT NULL,
	"conflict_key" text NOT NULL,
	"batch_size" integer DEFAULT 500 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"http_etag" text,
	"http_last_modified" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collector_sources_tenant_id_id_pk" PRIMARY KEY("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE "tenant_connections" (
	"tenant_id" text PRIMARY KEY NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tenant_virtual_files" (
	"id" text NOT NULL,
	"tenant_id" text NOT NULL,
	"source_id" text NOT NULL,
	"connector" text NOT NULL,
	"remote_path" text NOT NULL,
	"filename" text NOT NULL,
	"format" text NOT NULL,
	"content" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	CONSTRAINT "tenant_virtual_files_tenant_id_id_pk" PRIMARY KEY("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE "alert_webhooks" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"events" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"secret_enc" text DEFAULT '' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"webhook_id" text NOT NULL,
	"event_type" text NOT NULL,
	"status" text NOT NULL,
	"http_status" integer,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"payload_preview" text DEFAULT '' NOT NULL,
	"error_message" text,
	"delivered_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "column_lineage_edges" ADD CONSTRAINT "column_lineage_edges_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dataset_records" ADD CONSTRAINT "dataset_records_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dataset_schema_versions" ADD CONSTRAINT "dataset_schema_versions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dataset_schemas" ADD CONSTRAINT "dataset_schemas_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_mappings" ADD CONSTRAINT "source_mappings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collector_locks" ADD CONSTRAINT "collector_locks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collector_logs" ADD CONSTRAINT "collector_logs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collector_runs" ADD CONSTRAINT "collector_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quarantine_rows" ADD CONSTRAINT "quarantine_rows_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quarantine_rows" ADD CONSTRAINT "quarantine_rows_run_id_collector_runs_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."collector_runs"("run_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rustfs_objects" ADD CONSTRAINT "rustfs_objects_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_api_keys" ADD CONSTRAINT "tenant_api_keys_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_memberships" ADD CONSTRAINT "tenant_memberships_user_id_console_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."console_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_memberships" ADD CONSTRAINT "tenant_memberships_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_console_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."console_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collector_jobs" ADD CONSTRAINT "collector_jobs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule_calendars" ADD CONSTRAINT "schedule_calendars_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduler_state" ADD CONSTRAINT "scheduler_state_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backup_snapshots" ADD CONSTRAINT "backup_snapshots_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enterprise_security_config" ADD CONSTRAINT "enterprise_security_config_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mtls_certificates" ADD CONSTRAINT "mtls_certificates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worker_queue_jobs" ADD CONSTRAINT "worker_queue_jobs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collector_sources" ADD CONSTRAINT "collector_sources_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_connections" ADD CONSTRAINT "tenant_connections_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_virtual_files" ADD CONSTRAINT "tenant_virtual_files_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert_webhooks" ADD CONSTRAINT "alert_webhooks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_lineage_tenant_dataset" ON "column_lineage_edges" USING btree ("tenant_id","target_dataset_id","target_field","id");--> statement-breakpoint
CREATE INDEX "idx_dataset_records_tenant_ds" ON "dataset_records" USING btree ("tenant_id","dataset_id","updated_at");--> statement-breakpoint
CREATE INDEX "idx_schema_versions_tenant" ON "dataset_schema_versions" USING btree ("tenant_id","schema_id","version");--> statement-breakpoint
CREATE INDEX "idx_dataset_schemas_tenant" ON "dataset_schemas" USING btree ("tenant_id","updated_at");--> statement-breakpoint
CREATE INDEX "idx_collector_logs_tenant" ON "collector_logs" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE INDEX "idx_collector_runs_tenant_src" ON "collector_runs" USING btree ("tenant_id","source_id","started_at");--> statement-breakpoint
CREATE INDEX "idx_collector_runs_idempotency" ON "collector_runs" USING btree ("tenant_id","source_id","payload_sha256","status");--> statement-breakpoint
CREATE INDEX "idx_quarantine_tenant_run" ON "quarantine_rows" USING btree ("tenant_id","run_id");--> statement-breakpoint
CREATE INDEX "idx_quarantine_tenant_status" ON "quarantine_rows" USING btree ("tenant_id","resolution_status","id");--> statement-breakpoint
CREATE INDEX "idx_rustfs_tenant_time" ON "rustfs_objects" USING btree ("tenant_id","uploaded_at");--> statement-breakpoint
CREATE INDEX "idx_audit_logs_tenant_time" ON "audit_logs" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE INDEX "idx_audit_logs_action" ON "audit_logs" USING btree ("tenant_id","action");--> statement-breakpoint
CREATE INDEX "idx_tenant_api_keys_hash" ON "tenant_api_keys" USING btree ("key_hash");--> statement-breakpoint
CREATE INDEX "idx_tenant_api_keys_tenant" ON "tenant_api_keys" USING btree ("tenant_id","revoked");--> statement-breakpoint
CREATE INDEX "idx_user_sessions_user" ON "user_sessions" USING btree ("user_id","revoked","expires_at");--> statement-breakpoint
CREATE INDEX "idx_collector_jobs_tenant" ON "collector_jobs" USING btree ("tenant_id","enabled","source_id");--> statement-breakpoint
CREATE INDEX "idx_schedule_calendars_tenant" ON "schedule_calendars" USING btree ("tenant_id","is_default","created_at");--> statement-breakpoint
CREATE INDEX "idx_backup_snapshots_tenant" ON "backup_snapshots" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_worker_queue_tenant_status" ON "worker_queue_jobs" USING btree ("tenant_id","status","created_at");--> statement-breakpoint
CREATE INDEX "idx_collector_sources_tenant" ON "collector_sources" USING btree ("tenant_id","enabled");--> statement-breakpoint
CREATE INDEX "idx_virtual_files_tenant_src" ON "tenant_virtual_files" USING btree ("tenant_id","source_id");--> statement-breakpoint
CREATE INDEX "idx_alert_webhooks_tenant" ON "alert_webhooks" USING btree ("tenant_id","enabled");--> statement-breakpoint
CREATE INDEX "idx_webhook_deliveries_tenant" ON "webhook_deliveries" USING btree ("tenant_id","id");