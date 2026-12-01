package runner

import (
	"context"
	"fmt"
	"os"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/universal-data-collector/go-collector/internal/config"
	"github.com/universal-data-collector/go-collector/internal/fetcher"
	"github.com/universal-data-collector/go-collector/internal/ledger"
	"github.com/universal-data-collector/go-collector/internal/lock"
	"github.com/universal-data-collector/go-collector/internal/logging"
	"github.com/universal-data-collector/go-collector/internal/storage"
)

type RunOutcome struct {
	RunID           string
	SourceID        string
	Status          string
	SkippedOverlap  bool
	RowsRead        int64
	RowsValid       int64
	RowsQuarantined int64
	RowsUpserted    int64
}

type Orchestrator struct {
	cfg      *config.Config
	locker   lock.Locker
	fetcher  fetcher.Fetcher
	archiver storage.RawArchiver
	ledger   ledger.RunLedger
	engine   EngineExecutor
	logger   *logging.Logger
	workerID string

	condMu    sync.Mutex
	condState map[string]fetcher.ConditionalState
}

func NewOrchestrator(
	cfg *config.Config,
	locker lock.Locker,
	f fetcher.Fetcher,
	archiver storage.RawArchiver,
	runLedger ledger.RunLedger,
	engine EngineExecutor,
	logger *logging.Logger,
) *Orchestrator {
	host, _ := os.Hostname()
	if host == "" {
		host = "collector-worker"
	}
	return &Orchestrator{
		cfg:       cfg,
		locker:    locker,
		fetcher:   f,
		archiver:  archiver,
		ledger:    runLedger,
		engine:    engine,
		logger:    logger,
		workerID:  fmt.Sprintf("%s-%d", host, os.Getpid()),
		condState: make(map[string]fetcher.ConditionalState),
	}
}

func (o *Orchestrator) RunSource(ctx context.Context, src config.SourceConfig) (outcome *RunOutcome, runErr error) {
	runID := uuid.NewString()
	lockTTL := time.Duration(o.cfg.Global.LockTTLSeconds) * time.Second
	ownerID := fmt.Sprintf("%s:%s", o.workerID, runID)

	acquired, err := o.locker.Acquire(ctx, src.ID, ownerID, lockTTL)
	if err != nil {
		o.logger.Error(src.ID, runID, "failed to acquire source lock", map[string]any{
			"error_code": "LOCK_ACQUIRE_ERROR",
			"error":      err.Error(),
		})
		return nil, err
	}
	if !acquired {
		o.logger.Warn(src.ID, runID, "skipping trigger because another run holds active lock", map[string]any{
			"error_code": "LOCK_CONTENTION",
		})
		return &RunOutcome{
			RunID:          runID,
			SourceID:       src.ID,
			Status:         ledger.StatusSkipped,
			SkippedOverlap: true,
		}, nil
	}
	defer func() {
		if r := recover(); r != nil {
			o.logger.Error(src.ID, runID, "recovered panic during source execution", map[string]any{
				"error_code": "PANIC_RECOVERED",
				"panic":      fmt.Sprintf("%v", r),
			})
			outcome = &RunOutcome{
				RunID:    runID,
				SourceID: src.ID,
				Status:   ledger.StatusFailed,
			}
			runErr = fmt.Errorf("panic recovered during run %s: %v", runID, r)
		}
		releaseCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if relErr := o.locker.Release(releaseCtx, src.ID, ownerID); relErr != nil {
			o.logger.Warn(src.ID, runID, "failed to release source lock cleanly", map[string]any{
				"error": relErr.Error(),
			})
		}
	}()

	startedAt := time.Now().UTC()
	o.logger.Info(src.ID, runID, "starting source fetch", map[string]any{
		"connector": src.Connector,
		"format":    src.Format,
	})

	cond := o.getConditionalState(src.ID)
	fetchRes, err := o.fetcher.Fetch(ctx, src, o.cfg.Global.StagingDir, runID, cond)
	if err != nil {
		errMsg := fmt.Sprintf("fetch failed: %v", err)
		now := time.Now().UTC()
		_ = o.ledger.InsertRun(ctx, ledger.RunRecord{
			RunID:         runID,
			SourceID:      src.ID,
			PayloadSHA256: "fetch_error",
			StartedAt:     startedAt,
			FinishedAt:    &now,
			Status:        ledger.StatusFailed,
			ErrorSummary:  &errMsg,
		})
		o.logger.Error(src.ID, runID, "source fetch failed", map[string]any{
			"error_code": "FETCH_ERROR",
			"error":      err.Error(),
		})
		return nil, err
	}
	if fetchRes.LocalFilePath != "" {
		defer func() { _ = os.Remove(fetchRes.LocalFilePath) }()
	}

	if fetchRes.NotModified {
		now := time.Now().UTC()
		_ = o.ledger.InsertRun(ctx, ledger.RunRecord{
			RunID:         runID,
			SourceID:      src.ID,
			PayloadSHA256: "http_304_not_modified",
			StartedAt:     startedAt,
			FinishedAt:    &now,
			Status:        ledger.StatusSkipped,
		})
		o.logger.Info(src.ID, runID, "run completed", map[string]any{
			"status": ledger.StatusSkipped,
			"reason": "http_304_not_modified",
		})
		return &RunOutcome{
			RunID:    runID,
			SourceID: src.ID,
			Status:   ledger.StatusSkipped,
		}, nil
	}

	alreadyDone, err := o.ledger.HasCompletedPayload(ctx, src.ID, fetchRes.PayloadSHA256)
	if err != nil {
		return nil, fmt.Errorf("idempotency lookup: %w", err)
	}
	if alreadyDone {
		now := time.Now().UTC()
		if insErr := o.ledger.InsertRun(ctx, ledger.RunRecord{
			RunID:         runID,
			SourceID:      src.ID,
			PayloadSHA256: fetchRes.PayloadSHA256,
			StartedAt:     startedAt,
			FinishedAt:    &now,
			Status:        ledger.StatusSkipped,
		}); insErr != nil {
			return nil, insErr
		}
		o.setConditionalState(src.ID, fetchRes.ETag, fetchRes.LastModified)
		o.logger.Info(src.ID, runID, "run completed", map[string]any{
			"status":         ledger.StatusSkipped,
			"reason":         "duplicate_payload_sha256",
			"payload_sha256": fetchRes.PayloadSHA256,
		})
		return &RunOutcome{
			RunID:    runID,
			SourceID: src.ID,
			Status:   ledger.StatusSkipped,
		}, nil
	}

	rawURI, err := o.archiver.UploadRaw(
		ctx,
		src.ID,
		runID,
		fetchRes.OriginalFilename,
		fetchRes.LocalFilePath,
		fetchRes.PayloadSHA256,
		startedAt,
	)
	if err != nil {
		errMsg := fmt.Sprintf("rustfs upload failed: %v", err)
		now := time.Now().UTC()
		_ = o.ledger.InsertRun(ctx, ledger.RunRecord{
			RunID:         runID,
			SourceID:      src.ID,
			PayloadSHA256: fetchRes.PayloadSHA256,
			StartedAt:     startedAt,
			FinishedAt:    &now,
			Status:        ledger.StatusFailed,
			ErrorSummary:  &errMsg,
		})
		o.logger.Error(src.ID, runID, "raw archive upload to RustFS failed", map[string]any{
			"error_code": "RUSTFS_UPLOAD_ERROR",
			"error":      err.Error(),
		})
		return nil, err
	}

	if err := o.ledger.InsertRun(ctx, ledger.RunRecord{
		RunID:         runID,
		SourceID:      src.ID,
		PayloadSHA256: fetchRes.PayloadSHA256,
		StartedAt:     startedAt,
		Status:        ledger.StatusRunning,
	}); err != nil {
		return nil, err
	}

	job := JobSpec{
		ContractVersion: ContractVersion,
		RunID:           runID,
		SourceID:        src.ID,
		PayloadSHA256:   fetchRes.PayloadSHA256,
		RawObjectURI:    rawURI,
		Input: EngineInputSpec{
			FilePath:   fetchRes.LocalFilePath,
			Format:     src.Format,
			CSVOptions: src.CSVOptions,
			BatchSize:  src.BatchSize,
		},
		Target: EngineTargetSpec{
			PostgresDSN:     o.cfg.Global.PostgresDSN,
			Table:           src.Target.Table,
			QuarantineTable: src.Target.QuarantineTable,
			ConflictColumns: src.Target.ConflictColumns,
			UpdateColumns:   src.Target.UpdateColumns,
		},
		Schema: src.Schema,
	}

	report, execErr := o.engine.Execute(ctx, job)
	if report == nil {
		errMsg := fmt.Sprintf("rust-engine execution error: %v", execErr)
		_ = o.ledger.CompleteRun(ctx, runID, ledger.StatusFailed, 0, 0, 0, &errMsg)
		o.logger.Error(src.ID, runID, "rust-engine invocation failed", map[string]any{
			"error_code": "ENGINE_EXEC_ERROR",
			"error":      errMsg,
		})
		return &RunOutcome{
			RunID:    runID,
			SourceID: src.ID,
			Status:   ledger.StatusFailed,
		}, execErr
	}

	finalStatus := deriveFinalStatus(report, execErr)
	var errSummary *string
	if report.Error != nil {
		summary := fmt.Sprintf("%s: %s", report.Error.Code, report.Error.Message)
		errSummary = &summary
	} else if execErr != nil && finalStatus == ledger.StatusFailed {
		summary := execErr.Error()
		errSummary = &summary
	}

	if err := o.ledger.CompleteRun(
		ctx,
		runID,
		finalStatus,
		report.RowsRead,
		report.RowsValid,
		report.RowsQuarantined,
		errSummary,
	); err != nil {
		return nil, err
	}

	if finalStatus == ledger.StatusSuccess || finalStatus == ledger.StatusPartial {
		o.setConditionalState(src.ID, fetchRes.ETag, fetchRes.LastModified)
	}

	logFields := map[string]any{
		"status":           finalStatus,
		"raw_object_uri":   rawURI,
		"rows_read":        report.RowsRead,
		"rows_valid":       report.RowsValid,
		"rows_quarantined": report.RowsQuarantined,
		"rows_upserted":    report.RowsUpserted,
		"batches_executed": report.BatchesExecuted,
		"duration_ms":      report.DurationMs,
	}
	if finalStatus == ledger.StatusFailed {
		o.logger.Error(src.ID, runID, "run completed", logFields)
	} else if finalStatus == ledger.StatusPartial {
		o.logger.Warn(src.ID, runID, "run completed", logFields)
	} else {
		o.logger.Info(src.ID, runID, "run completed", logFields)
	}

	return &RunOutcome{
		RunID:           runID,
		SourceID:        src.ID,
		Status:          finalStatus,
		RowsRead:        report.RowsRead,
		RowsValid:       report.RowsValid,
		RowsQuarantined: report.RowsQuarantined,
		RowsUpserted:    report.RowsUpserted,
	}, execErr
}

func deriveFinalStatus(report *EngineReport, execErr error) string {
	if execErr != nil || report.Status == ledger.StatusFailed || report.Error != nil {
		return ledger.StatusFailed
	}
	if report.RowsQuarantined == 0 {
		return ledger.StatusSuccess
	}
	if report.RowsValid > 0 && report.RowsQuarantined > 0 {
		return ledger.StatusPartial
	}
	return ledger.StatusFailed
}

func (o *Orchestrator) getConditionalState(sourceID string) fetcher.ConditionalState {
	o.condMu.Lock()
	defer o.condMu.Unlock()
	return o.condState[sourceID]
}

func (o *Orchestrator) setConditionalState(sourceID, etag, lastMod string) {
	if etag == "" && lastMod == "" {
		return
	}
	o.condMu.Lock()
	defer o.condMu.Unlock()
	o.condState[sourceID] = fetcher.ConditionalState{
		ETag:         etag,
		LastModified: lastMod,
	}
}
