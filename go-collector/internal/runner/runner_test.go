package runner

import (
	"bytes"
	"context"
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
