package config

import (
	"errors"
	"fmt"
	"os"
	"regexp"
	"strings"

	"github.com/robfig/cron/v3"
	"gopkg.in/yaml.v3"
)

type Config struct {
	Version string         `yaml:"version"`
	Global  GlobalConfig   `yaml:"global"`
	Sources []SourceConfig `yaml:"sources"`
}

type GlobalConfig struct {
	Env            string        `yaml:"env"`
	StagingDir     string        `yaml:"staging_dir"`
	RustEngineBin  string        `yaml:"rust_engine_bin"`
	LockTTLSeconds int           `yaml:"lock_ttl_seconds"`
	PostgresDSN    string        `yaml:"postgres_dsn"`
	RustFS         RustFSConfig  `yaml:"rustfs"`
	Updater        UpdaterConfig `yaml:"updater"`
}

type RustFSConfig struct {
	Endpoint       string `yaml:"endpoint"`
	Region         string `yaml:"region"`
	Bucket         string `yaml:"bucket"`
	AccessKey      string `yaml:"access_key"`
	SecretKey      string `yaml:"secret_key"`
	ForcePathStyle bool   `yaml:"force_path_style"`
}

type UpdaterConfig struct {
	ManifestURL    string `yaml:"manifest_url"`
	TimeoutSeconds int    `yaml:"timeout_seconds"`
}

type SourceConfig struct {
	ID          string             `yaml:"id"`
	Enabled     bool               `yaml:"enabled"`
	Schedule    string             `yaml:"schedule"`
	Connector   string             `yaml:"connector"`
	Format      string             `yaml:"format"`
	BatchSize   int                `yaml:"batch_size"`
	SFTP        *SFTPConfig        `yaml:"sftp,omitempty"`
	HTTPGet     *HTTPGetConfig     `yaml:"http_get,omitempty"`
	LocalDir    *LocalDirConfig    `yaml:"local_dir,omitempty"`
	SQLQuery    *SQLQueryConfig    `yaml:"sql_query,omitempty"`
	S3Bucket    *S3BucketConfig    `yaml:"s3_bucket,omitempty"`
	FTP         *FTPConfig         `yaml:"ftp,omitempty"`
	WebhookPush *WebhookPushConfig `yaml:"webhook_push,omitempty"`
	CSVOptions  CSVOptions         `yaml:"csv_options"`
	Target      TargetConfig       `yaml:"target"`
	Schema      SchemaConfig       `yaml:"schema"`
}

type SFTPConfig struct {
	Host           string `yaml:"host"`
	Port           int    `yaml:"port"`
	Username       string `yaml:"username"`
	Password       string `yaml:"password"`
	PrivateKeyPath string `yaml:"private_key_path"`
	KnownHostsPath string `yaml:"known_hosts_path"`
	RemotePath     string `yaml:"remote_path"`
	TimeoutSeconds int    `yaml:"timeout_seconds"`
	MaxRetries     int    `yaml:"max_retries"`
	BaseBackoffMs  int    `yaml:"base_backoff_ms"`
}

type HTTPGetConfig struct {
	URL                   string            `yaml:"url"`
	Headers               map[string]string `yaml:"headers"`
	BearerToken           string            `yaml:"bearer_token"`
	TimeoutSeconds        int               `yaml:"timeout_seconds"`
	MaxRetries            int               `yaml:"max_retries"`
	BaseBackoffMs         int               `yaml:"base_backoff_ms"`
	UseConditionalHeaders bool              `yaml:"use_conditional_headers"`
}

type LocalDirConfig struct {
	Directory   string `yaml:"directory"`
	FilePattern string `yaml:"file_pattern"`
}

type SQLQueryConfig struct {
	Dialect        string `yaml:"dialect"`
	Host           string `yaml:"host"`
	Port           int    `yaml:"port"`
	Database       string `yaml:"database"`
	Username       string `yaml:"username"`
	Password       string `yaml:"password"`
	SSLMode        string `yaml:"ssl_mode"`
	Query          string `yaml:"query"`
	TimeoutSeconds int    `yaml:"timeout_seconds"`
}

type S3BucketConfig struct {
	Endpoint       string `yaml:"endpoint"`
	Region         string `yaml:"region"`
	Bucket         string `yaml:"bucket"`
	Prefix         string `yaml:"prefix"`
	AccessKey      string `yaml:"access_key"`
	SecretKey      string `yaml:"secret_key"`
	ForcePathStyle bool   `yaml:"force_path_style"`
}

type FTPConfig struct {
	Host           string `yaml:"host"`
	Port           int    `yaml:"port"`
	Username       string `yaml:"username"`
	Password       string `yaml:"password"`
	TLS            bool   `yaml:"tls"`
	RemoteDir      string `yaml:"remote_dir"`
	TimeoutSeconds int    `yaml:"timeout_seconds"`
}

type WebhookPushConfig struct {
	Enabled      bool   `yaml:"enabled"`
	RequireHMAC  bool   `yaml:"require_hmac"`
	SigningSecret string `yaml:"signing_secret"`
	MaxPayloadMB int    `yaml:"max_payload_mb"`
}

type CSVOptions struct {
	Delimiter  string `yaml:"delimiter" json:"delimiter"`
	HasHeaders bool   `yaml:"has_headers" json:"has_headers"`
	TrimFields bool   `yaml:"trim_fields" json:"trim_fields"`
}

type TargetConfig struct {
	Table           string   `yaml:"table"`
	QuarantineTable string   `yaml:"quarantine_table"`
	ConflictColumns []string `yaml:"conflict_columns"`
	UpdateColumns   []string `yaml:"update_columns"`
}

type QualityGateConfig struct {
	MaxQuarantinePct  float64 `yaml:"max_quarantine_pct" json:"max_quarantine_pct"`
	MinRows           int     `yaml:"min_rows" json:"min_rows"`
	DuplicateStrategy string  `yaml:"duplicate_strategy" json:"duplicate_strategy"`
}

type SchemaConfig struct {
	RequiredColumns []string           `yaml:"required_columns" json:"required_columns"`
	ColumnMapping   map[string]string  `yaml:"column_mapping" json:"column_mapping"`
	DriftPolicy     string             `yaml:"drift_policy,omitempty" json:"drift_policy,omitempty"`
	QualityGate     *QualityGateConfig `yaml:"quality_gate,omitempty" json:"quality_gate,omitempty"`
	Rules           []FieldRule        `yaml:"rules" json:"rules"`
}

type FieldRule struct {
	Field  string   `yaml:"field" json:"field"`
	Type   string   `yaml:"type" json:"type"`
	MinLen *int     `yaml:"min_len,omitempty" json:"min_len,omitempty"`
	MaxLen *int     `yaml:"max_len,omitempty" json:"max_len,omitempty"`
	GT     *float64 `yaml:"gt,omitempty" json:"gt,omitempty"`
	GTE    *float64 `yaml:"gte,omitempty" json:"gte,omitempty"`
	LT     *float64 `yaml:"lt,omitempty" json:"lt,omitempty"`
	LTE    *float64 `yaml:"lte,omitempty" json:"lte,omitempty"`
	Format string   `yaml:"format,omitempty" json:"format,omitempty"`
}

var envPattern = regexp.MustCompile(`\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}`)

// ExpandEnvDefaults resolves ${VAR} and ${VAR:-default} expressions using the provided lookup function.
func ExpandEnvDefaults(raw string, lookup func(string) (string, bool)) string {
	return envPattern.ReplaceAllStringFunc(raw, func(match string) string {
		sub := envPattern.FindStringSubmatch(match)
		if len(sub) < 2 {
			return match
		}
		key := sub[1]
		defVal := ""
		if len(sub) >= 3 {
			defVal = sub[2]
		}
		if val, ok := lookup(key); ok && val != "" {
			return val
		}
		return defVal
	})
}

func Load(path string) (*Config, error) {
	rawBytes, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read config %q: %w", path, err)
	}
	return Parse(string(rawBytes), os.LookupEnv)
}

func Parse(rawYAML string, lookup func(string) (string, bool)) (*Config, error) {
	expanded := ExpandEnvDefaults(rawYAML, lookup)
	var cfg Config
	if err := yaml.Unmarshal([]byte(expanded), &cfg); err != nil {
		return nil, fmt.Errorf("parse yaml config: %w", err)
	}
	cfg.applyDefaults()
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	return &cfg, nil
}

func (c *Config) applyDefaults() {
	if c.Global.Env == "" {
		c.Global.Env = "local"
	}
	if c.Global.StagingDir == "" {
		c.Global.StagingDir = "/tmp/collector/staging"
	}
	if c.Global.LockTTLSeconds <= 0 {
		c.Global.LockTTLSeconds = 300
	}
	if c.Global.RustFS.Region == "" {
		c.Global.RustFS.Region = "us-east-1"
	}
	if c.Global.Updater.TimeoutSeconds <= 0 {
		c.Global.Updater.TimeoutSeconds = 30
	}
	for i := range c.Sources {
		src := &c.Sources[i]
		if src.BatchSize <= 0 {
			src.BatchSize = 500
		}
		if src.CSVOptions.Delimiter == "" {
			src.CSVOptions.Delimiter = ","
		}
		if src.Target.QuarantineTable == "" {
			src.Target.QuarantineTable = "quarantine_rows"
		}
	}
}

func (c *Config) Validate() error {
	if strings.TrimSpace(c.Global.PostgresDSN) == "" {
		return errors.New("global.postgres_dsn is required")
	}
	if strings.TrimSpace(c.Global.RustFS.Endpoint) == "" {
		return errors.New("global.rustfs.endpoint is required")
	}
	if strings.TrimSpace(c.Global.RustFS.Bucket) == "" {
		return errors.New("global.rustfs.bucket is required")
	}
	if len(c.Sources) == 0 {
		return errors.New("at least one source must be configured")
	}

	cronParser := cron.NewParser(cron.Minute | cron.Hour | cron.Dom | cron.Month | cron.Dow)
	seenIDs := make(map[string]struct{}, len(c.Sources))

	for _, src := range c.Sources {
		if strings.TrimSpace(src.ID) == "" {
			return errors.New("source.id must not be empty")
		}
		if _, dup := seenIDs[src.ID]; dup {
			return fmt.Errorf("duplicate source.id %q", src.ID)
		}
		seenIDs[src.ID] = struct{}{}

		if src.Schedule != "" {
			if _, err := cronParser.Parse(src.Schedule); err != nil {
				return fmt.Errorf("source %q has invalid cron schedule %q: %w", src.ID, src.Schedule, err)
			}
		}

		switch src.Connector {
		case "sftp":
			if src.SFTP == nil || src.SFTP.Host == "" || src.SFTP.RemotePath == "" {
				return fmt.Errorf("source %q requires sftp.host and sftp.remote_path", src.ID)
			}
		case "http_get":
			if src.HTTPGet == nil || src.HTTPGet.URL == "" {
				return fmt.Errorf("source %q requires http_get.url", src.ID)
			}
		case "local_dir":
			if src.LocalDir == nil || src.LocalDir.Directory == "" {
				return fmt.Errorf("source %q requires local_dir.directory", src.ID)
			}
		case "sql_query":
			if src.SQLQuery == nil || src.SQLQuery.Host == "" || strings.TrimSpace(src.SQLQuery.Query) == "" {
				return fmt.Errorf("source %q requires sql_query.host and sql_query.query", src.ID)
			}
		case "s3_bucket":
			if src.S3Bucket == nil || src.S3Bucket.Bucket == "" {
				return fmt.Errorf("source %q requires s3_bucket.bucket", src.ID)
			}
		case "ftp":
			if src.FTP == nil || src.FTP.Host == "" {
				return fmt.Errorf("source %q requires ftp.host", src.ID)
			}
		case "webhook_push":
			// Passive inbound push endpoint (/api/v1/ingest/:sourceId)
		default:
			return fmt.Errorf("source %q has unsupported connector %q", src.ID, src.Connector)
		}

		switch src.Format {
		case "csv", "xlsx", "json", "jsonl", "xml", "txt", "zip", "pdf":
		default:
			return fmt.Errorf("source %q has unsupported format %q", src.ID, src.Format)
		}

		if src.Target.Table == "" || len(src.Target.ConflictColumns) == 0 {
			return fmt.Errorf("source %q requires target.table and target.conflict_columns", src.ID)
		}
		if len(src.Schema.Rules) == 0 {
			return fmt.Errorf("source %q requires at least one schema rule", src.ID)
		}
	}
	return nil
}

func (c *Config) SourceByID(id string) (*SourceConfig, bool) {
	for i := range c.Sources {
		if c.Sources[i].ID == id {
			return &c.Sources[i], true
		}
	}
	return nil, false
}
