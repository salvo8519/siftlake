package runner

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"

	"github.com/universal-data-collector/go-collector/internal/config"
)

const ContractVersion = "1.1"

// SupportedContractVersions lists report contract versions accepted from rust-engine.
var SupportedContractVersions = map[string]bool{
	"1.0": true,
	"1.1": true,
}

func IsSupportedContractVersion(version string) bool {
	return SupportedContractVersions[version]
}

// JobSpec matches the Go -> Rust JSON input contract v1.1 (backward-compatible with v1.0).
type JobSpec struct {
	ContractVersion string            `json:"contract_version"`
	RunID           string            `json:"run_id"`
	SourceID        string            `json:"source_id"`
	PayloadSHA256   string            `json:"payload_sha256"`
	RawObjectURI    string            `json:"raw_object_uri"`
	Input           EngineInputSpec   `json:"input"`
	Target          EngineTargetSpec  `json:"target"`
	Schema          config.SchemaConfig `json:"schema"`
}

type EngineInputSpec struct {
	FilePath   string            `json:"file_path"`
	Format     string            `json:"format"`
	CSVOptions config.CSVOptions `json:"csv_options"`
	BatchSize  int               `json:"batch_size"`
}

type EngineTargetSpec struct {
	PostgresDSN     string   `json:"postgres_dsn"`
	Table           string   `json:"table"`
	QuarantineTable string   `json:"quarantine_table"`
	ConflictColumns []string `json:"conflict_columns"`
	UpdateColumns   []string `json:"update_columns"`
}

// EngineReport matches the Rust -> Go JSON output contract v1.1 (backward-compatible with v1.0) written to stdout.
type EngineReport struct {
	ContractVersion string             `json:"contract_version"`
	RunID           string             `json:"run_id"`
	SourceID        string             `json:"source_id"`
	Status          string             `json:"status"`
	RowsRead        int64              `json:"rows_read"`
	RowsValid       int64              `json:"rows_valid"`
	RowsQuarantined int64              `json:"rows_quarantined"`
	RowsUpserted    int64              `json:"rows_upserted"`
	BatchesExecuted int64              `json:"batches_executed"`
	DurationMs      int64              `json:"duration_ms"`
	Error           *EngineErrorDetail `json:"error"`
}

type EngineErrorDetail struct {
	Code    string  `json:"code"`
	Message string  `json:"message"`
	Details *string `json:"details,omitempty"`
}

type EngineExecutor interface {
	Execute(ctx context.Context, job JobSpec) (*EngineReport, error)
}

type CLIEngineExecutor struct {
	BinaryPath string
	WorkDir    string
	LogStderr  io.Writer
}

func NewCLIEngineExecutor(binaryPath, workDir string, logStderr io.Writer) *CLIEngineExecutor {
	if logStderr == nil {
		logStderr = os.Stderr
	}
	return &CLIEngineExecutor{
		BinaryPath: binaryPath,
		WorkDir:    workDir,
		LogStderr:  logStderr,
	}
}

func (e *CLIEngineExecutor) Execute(ctx context.Context, job JobSpec) (*EngineReport, error) {
	if err := os.MkdirAll(e.WorkDir, 0o750); err != nil {
		return nil, fmt.Errorf("create engine job dir %q: %w", e.WorkDir, err)
	}

	jobPath := filepath.Join(e.WorkDir, fmt.Sprintf("job_%s.json", job.RunID))
	payload, err := json.MarshalIndent(job, "", "  ")
	if err != nil {
		return nil, fmt.Errorf("marshal job spec: %w", err)
	}
	if err := os.WriteFile(jobPath, payload, 0o600); err != nil {
		return nil, fmt.Errorf("write job spec %q: %w", jobPath, err)
	}
	defer func() { _ = os.Remove(jobPath) }()

	cmd := exec.CommandContext(ctx, e.BinaryPath, "--job-file", jobPath)
	var stdoutBuf bytes.Buffer
	cmd.Stdout = &stdoutBuf
	cmd.Stderr = e.LogStderr

	runErr := cmd.Run()

	// Always attempt to decode structured EngineReport from stdout even on non-zero exit.
	var report EngineReport
	rawOut := bytes.TrimSpace(stdoutBuf.Bytes())
	if len(rawOut) > 0 {
		if decodeErr := json.Unmarshal(rawOut, &report); decodeErr != nil {
			if runErr != nil {
				return nil, fmt.Errorf("rust-engine failed (%v) with invalid stdout JSON: %w", runErr, decodeErr)
			}
			return nil, fmt.Errorf("decode rust-engine stdout JSON: %w", decodeErr)
		}
		if !IsSupportedContractVersion(report.ContractVersion) {
			return nil, fmt.Errorf("rust-engine contract version mismatch: got %q want one of [1.0, 1.1]", report.ContractVersion)
		}
		return &report, runErr
	}

	if runErr != nil {
		return nil, fmt.Errorf("rust-engine failed without stdout report: %w", runErr)
	}
	return nil, fmt.Errorf("rust-engine produced empty stdout report")
}
