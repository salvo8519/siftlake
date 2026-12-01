# Adding a New Data Source (YAML Worker Mode)

In the **SiftLake Console**, you can create sources and dynamic schemas directly from the UI without writing SQL or YAML.

When running the standalone **Go Collector + Rust Engine** workers (`config/sources.yaml`), adding a new ingestion feed requires only SQL DDL (if targeting a new table) and a YAML entry — no Go or Rust code changes are necessary.

## Step 1: Ensure the Target Table Exists

Every target table must include:
- A primary key or unique constraint matching `target.conflict_columns`.
- `source_run_id UUID NOT NULL REFERENCES collector_runs(run_id)` for lineage back to `collector_runs` and RustFS.
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`.

Add a new numbered migration in `migrations/` (for example `migrations/002_my_table.sql`).

## Step 2: Declare the Source in `config/sources.yaml`

1. Choose a unique `id` (snake_case) and cron `schedule`.
2. Select a `connector` (`sftp`, `http_get`, or `local_dir`) and `format` (`csv`, `json`, or `jsonl`).
3. Configure credentials through `${ENV_VAR}` placeholders rather than hardcoded values.
4. Define `target.table`, `target.conflict_columns`, and `target.update_columns`.
5. Define `schema.required_columns`, `schema.column_mapping`, and `schema.rules` (`string`, `decimal`, `integer`, `date`, `timestamp`, `boolean`).

## Step 3: Validate With a Single Run

```bash
SOURCE=my_new_source make run-once
```

Inspect `collector_runs` and `quarantine_rows` in PostgreSQL and verify the raw archive object in RustFS under `raw/my_new_source/<YYYY-MM-DD>/`.
