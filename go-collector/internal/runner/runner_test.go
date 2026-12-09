package runner

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/universal-data-collector/go-collector/internal/config"
	"github.com/universal-data-collector/go-collector/internal/fetcher"
	"github.com/universal-data-collector/go-collector/internal/ledger"
	"github.com/universal-data-collector/go-collector/internal/lock"
	"github.com/universal-data-collector/go-collector/internal/logging"
)

type memoryLedger struct {
	mu   sync.Mutex
	runs map[string]ledger.RunRecord
}

func newMemoryLedger() *memoryLedger {
	return &memoryLedger{runs: make(map[string]ledger.RunRecord)}
}

func (m *memoryLedger) HasCompletedPayload(_ context.Context, sourceID, sha string) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, r := range m.runs {
		if r.SourceID == sourceID && r.PayloadSHA256 == sha && (r.Status == ledger.StatusSuccess || r.Status == ledger.StatusPartial) {
			return true, nil
		}
	}
	return false, nil
}

func (m *memoryLedger) InsertRun(_ context.Context, run ledger.RunRecord) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.runs[run.RunID] = run
	return nil
}

func (m *memoryLedger) CompleteRun(_ context.Context, runID, status string, read, valid, quarantined int64, errSummary *string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	r := m.runs[runID]
	now := time.Now().UTC()
	r.Status = status
	r.FinishedAt = &now
	r.RowsRead = read
	r.RowsValid = valid
	r.RowsQuarantined = quarantined
	r.ErrorSummary = errSummary
	m.runs[runID] = r
	return nil
}

type fakeArchiver struct {
	uploads int
}

func (a *fakeArchiver) EnsureBucket(_ context.Context) error { return nil }

func (a *fakeArchiver) UploadRaw(_ context.Context, sourceID, runID, name, _, _ string, _ time.Time) (string, error) {
	a.uploads++
	return "s3://collector-raw/raw/" + sourceID + "/2026-11-28/" + runID + "_" + name, nil
}

type fakeEngine struct {
	calls  int
	report EngineReport
}

func (e *fakeEngine) Execute(_ context.Context, job JobSpec) (*EngineReport, error) {
	e.calls++
	rep := e.report
	rep.ContractVersion = ContractVersion
	rep.RunID = job.RunID
	rep.SourceID = job.SourceID
	return &rep, nil
}

func TestOrchestratorIdempotencyAndPartialStatus(t *testing.T) {
	inputDir := t.TempDir()
	stagingDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(inputDir, "dirty.csv"), []byte("a,b\n1,2\n3,bad\n"), 0o600); err != nil {
		t.Fatalf("write fixture: %v", err)
	}

	src := config.SourceConfig{
		ID:        "public_csv_feed",
		Enabled:   true,
		Connector: "local_dir",
		Format:    "csv",
		BatchSize: 100,
		LocalDir: &config.LocalDirConfig{
			Directory:   inputDir,
			FilePattern: "dirty.csv",
		},
		Target: config.TargetConfig{
			Table:           "real_estate_assets",
			QuarantineTable: "quarantine_rows",
			ConflictColumns: []string{"asset_code"},
		},
	}

	cfg := &config.Config{
		Global: config.GlobalConfig{
			StagingDir:     stagingDir,
			LockTTLSeconds: 60,
			PostgresDSN:    "postgres://localhost/db",
		},
		Sources: []config.SourceConfig{src},
	}

	memLedger := newMemoryLedger()
	archiver := &fakeArchiver{}
	engine := &fakeEngine{
		report: EngineReport{
			Status:          ledger.StatusPartial,
			RowsRead:        2,
			RowsValid:       1,
			RowsQuarantined: 1,
			RowsUpserted:    1,
			BatchesExecuted: 1,
		},
	}
	var logBuf bytes.Buffer
	orch := NewOrchestrator(
		cfg,
		lock.NewMemoryLocker(nil),
		fetcher.NewDefaultFetcher(),
		archiver,
		memLedger,
		engine,
		logging.New("go-collector", &logBuf),
	)

	// First execution processes dirty file and yields PARTIAL.
	out1, err := orch.RunSource(context.Background(), src)
	if err != nil {
		t.Fatalf("first run error: %v", err)
	}
	if out1.Status != ledger.StatusPartial || out1.RowsQuarantined != 1 {
		t.Fatalf("expected PARTIAL with 1 quarantined row, got %+v", out1)
	}
	if archiver.uploads != 1 || engine.calls != 1 {
		t.Fatalf("expected 1 upload and 1 engine call, got uploads=%d engine=%d", archiver.uploads, engine.calls)
	}

	// Second execution with identical payload SHA-256 must skip without uploading or invoking rust-engine.
	out2, err := orch.RunSource(context.Background(), src)
	if err != nil {
		t.Fatalf("second run error: %v", err)
	}
	if out2.Status != ledger.StatusSkipped {
		t.Fatalf("expected SKIPPED on duplicate SHA-256, got %s", out2.Status)
	}
	if archiver.uploads != 1 || engine.calls != 1 {
		t.Fatalf("expected duplicate payload not to re-upload or re-run engine")
	}
}

func TestContractV11FixturesAndVersionValidation(t *testing.T) {
	if ContractVersion != "1.1" {
		t.Fatalf("expected ContractVersion 1.1, got %q", ContractVersion)
	}
	if !IsSupportedContractVersion("1.0") || !IsSupportedContractVersion("1.1") {
		t.Fatalf("expected contract versions 1.0 and 1.1 to be supported")
	}
	if IsSupportedContractVersion("2.0") || IsSupportedContractVersion("") {
		t.Fatalf("unexpectedly accepted unsupported contract version")
	}

	jobRaw, err := os.ReadFile(filepath.Join("..", "..", "..", "tests", "fixtures", "contract_v1_1_job.json"))
	if err != nil {
		t.Fatalf("read shared job fixture: %v", err)
	}
	var job JobSpec
	if err := json.Unmarshal(jobRaw, &job); err != nil {
		t.Fatalf("unmarshal shared job fixture: %v", err)
	}
	if job.ContractVersion != ContractVersion || job.SourceID != "re_sftp_listings" {
		t.Fatalf("unexpected job fixture fields: %+v", job)
	}
	if job.Schema.DriftPolicy != "IGNORE_EXTRA" || job.Schema.QualityGate == nil {
		t.Fatalf("expected v1.1 drift_policy and quality_gate in job fixture")
	}

	reportRaw, err := os.ReadFile(filepath.Join("..", "..", "..", "tests", "fixtures", "contract_v1_1_report.json"))
	if err != nil {
		t.Fatalf("read shared report fixture: %v", err)
	}
	var report EngineReport
	if err := json.Unmarshal(reportRaw, &report); err != nil {
		t.Fatalf("unmarshal shared report fixture: %v", err)
	}
	if !IsSupportedContractVersion(report.ContractVersion) {
		t.Fatalf("shared report fixture contract version %q rejected by Go collector", report.ContractVersion)
	}
	if report.Status != ledger.StatusPartial || report.RowsRead != 7 || report.RowsQuarantined != 4 {
		t.Fatalf("unexpected report fixture values: %+v", report)
	}
}

// TestCLIEngineExecutor_LiveRustBinaryContract verifies real Go -> Rust stdout/stderr JSON contract v1.1
// when RUST_ENGINE_BIN points to a compiled rust-engine binary (enabled automatically in CI).
func TestCLIEngineExecutor_LiveRustBinaryContract(t *testing.T) {
	binPath := os.Getenv("RUST_ENGINE_BIN")
	if binPath == "" {
		t.Skip("RUST_ENGINE_BIN not set; skipping live cross-binary contract test")
	}

	jobRaw, err := os.ReadFile(filepath.Join("..", "..", "..", "tests", "fixtures", "contract_v1_1_job.json"))
	if err != nil {
		t.Fatalf("read shared job fixture: %v", err)
	}
	var job JobSpec
	if err := json.Unmarshal(jobRaw, &job); err != nil {
		t.Fatalf("unmarshal shared job fixture: %v", err)
	}
	// Point to a non-existent input file so rust-engine validates Contract v1.1 without requiring PostgreSQL
	// and emits a structured FAILED EngineReport on stdout with contract_version = "1.1".
	job.Input.FilePath = filepath.Join(t.TempDir(), "missing_contract_probe.csv")

	var stderrBuf bytes.Buffer
	exec := NewCLIEngineExecutor(binPath, t.TempDir(), &stderrBuf)
	report, _ := exec.Execute(context.Background(), job)
	if report == nil {
		t.Fatalf("expected structured EngineReport from rust-engine, got nil (stderr=%s)", stderrBuf.String())
	}
	if report.ContractVersion != "1.1" {
		t.Fatalf("expected rust-engine report contract_version 1.1, got %q", report.ContractVersion)
	}
	if report.RunID != job.RunID || report.SourceID != job.SourceID {
		t.Fatalf("report correlation mismatch: got run=%s source=%s", report.RunID, report.SourceID)
	}
}

