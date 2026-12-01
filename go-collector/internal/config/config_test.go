package config

import (
	"testing"
)

func TestExpandEnvDefaultsAndParse(t *testing.T) {
	sample := `
version: "1.0"
global:
  env: "${COLLECTOR_ENV:-staging}"
  postgres_dsn: "${COLLECTOR_POSTGRES_DSN:-postgres://collector:pass@localhost:5432/collector_db}"
  rustfs:
    endpoint: "${RUSTFS_ENDPOINT:-http://localhost:9000}"
    bucket: "collector-raw"
    access_key: "key"
    secret_key: "secret"
sources:
  - id: "public_csv_feed"
    enabled: true
    schedule: "0 2 * * *"
    connector: "local_dir"
    format: "csv"
    local_dir:
      directory: "./tests/fixtures"
      file_pattern: "sample_real_estate.csv"
    target:
      table: "real_estate_assets"
      conflict_columns: ["asset_code"]
    schema:
      required_columns: ["asset_code"]
      rules:
        - field: "asset_code"
          type: "string"
          min_len: 1
`
	env := map[string]string{
		"COLLECTOR_ENV": "prod",
	}
	cfg, err := Parse(sample, func(k string) (string, bool) {
		v, ok := env[k]
		return v, ok
	})
	if err != nil {
		t.Fatalf("unexpected parse error: %v", err)
	}
	if cfg.Global.Env != "prod" {
		t.Fatalf("expected env=prod, got %q", cfg.Global.Env)
	}
	if cfg.Global.RustFS.Endpoint != "http://localhost:9000" {
		t.Fatalf("expected default rustfs endpoint, got %q", cfg.Global.RustFS.Endpoint)
	}
	if _, ok := cfg.SourceByID("public_csv_feed"); !ok {
		t.Fatalf("expected source public_csv_feed to be present")
	}
}

func TestValidateRejectsInvalidConnector(t *testing.T) {
	invalid := `
version: "1.0"
global:
  postgres_dsn: "postgres://localhost/db"
  rustfs:
    endpoint: "http://localhost:9000"
    bucket: "raw"
sources:
  - id: "bad_source"
    enabled: true
    schedule: "*/5 * * * *"
    connector: "ftp_legacy"
    format: "csv"
    target:
      table: "real_estate_assets"
      conflict_columns: ["asset_code"]
    schema:
      rules:
        - field: "asset_code"
          type: "string"
`
	if _, err := Parse(invalid, func(string) (string, bool) { return "", false }); err == nil {
		t.Fatalf("expected validation error for unsupported connector")
	}
}
