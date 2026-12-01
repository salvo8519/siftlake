package queue

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
)

// JobEnvelope represents a distributed ingestion job dispatched by the Control Plane.
type JobEnvelope struct {
	JobID        string                 `json:"job_id"`
	TenantID     string                 `json:"tenant_id"`
	SourceID     string                 `json:"source_id"`
	RunID        string                 `json:"run_id,omitempty"`
	PayloadBytes int64                  `json:"payload_bytes"`
	PayloadMeta  map[string]interface{} `json:"payload_meta"`
	Actor        string                 `json:"actor"`
	EnqueuedAt   string                 `json:"enqueued_at"`
}

// JobEvent is published back to UDC_EVENTS so the Control Plane streams live progress via SSE.
type JobEvent struct {
	JobID      string `json:"job_id"`
	TenantID   string `json:"tenant_id"`
	SourceID   string `json:"source_id"`
	WorkerID   string `json:"worker_id"`
	Status     string `json:"status"` // RUNNING | COMPLETED | DLQ
	RowsValid  int64  `json:"rows_valid,omitempty"`
	RowsQuar   int64  `json:"rows_quarantined,omitempty"`
	Error      string `json:"error,omitempty"`
	OccurredAt string `json:"occurred_at"`
}

// JobHandler executes the actual streaming fetch + rust-engine invocation.
type JobHandler func(ctx context.Context, env JobEnvelope) (rowsValid int64, rowsQuar int64, err error)

// NatsWorker consumes UDC_JOBS via JetStream durable pull consumer and manages DLQ escalation.
type NatsWorker struct {
	NatsURL    string
	WorkerID   string
	StreamJobs string
	StreamEvt  string
	StreamDLQ  string
	MaxDeliver int
	Logger     *slog.Logger
}

func (w *NatsWorker) Run(ctx context.Context, handler JobHandler) error {
	if w.StreamJobs == "" {
		w.StreamJobs = "UDC_JOBS"
	}
	if w.StreamEvt == "" {
		w.StreamEvt = "UDC_EVENTS"
	}
	if w.StreamDLQ == "" {
		w.StreamDLQ = "UDC_DLQ"
	}
	if w.MaxDeliver <= 0 {
		w.MaxDeliver = 3
	}

	nc, err := nats.Connect(w.NatsURL, nats.Name(w.WorkerID), nats.MaxReconnects(-1))
	if err != nil {
		return fmt.Errorf("nats connect (%s): %w", w.NatsURL, err)
	}
	defer nc.Drain()

	js, err := jetstream.New(nc)
	if err != nil {
		return fmt.Errorf("jetstream init: %w", err)
	}

	// Ensure streams exist idempotently
	for _, spec := range []jetstream.StreamConfig{
		{Name: w.StreamJobs, Subjects: []string{"udc.jobs.>"}, MaxAge: 7 * 24 * time.Hour},
		{Name: w.StreamEvt, Subjects: []string{"udc.events.>"}, MaxAge: 7 * 24 * time.Hour},
		{Name: w.StreamDLQ, Subjects: []string{"udc.dlq.>"}, MaxAge: 14 * 24 * time.Hour},
	} {
		if _, err := js.CreateOrUpdateStream(ctx, spec); err != nil {
			return fmt.Errorf("ensure stream %s: %w", spec.Name, err)
		}
	}

	cons, err := js.CreateOrUpdateConsumer(ctx, w.StreamJobs, jetstream.ConsumerConfig{
		Durable:       "udc-go-workers",
		AckPolicy:     jetstream.AckExplicitPolicy,
		AckWait:       5 * time.Minute,
		MaxDeliver:    w.MaxDeliver,
		FilterSubject: "udc.jobs.>",
	})
	if err != nil {
		return fmt.Errorf("create durable consumer: %w", err)
	}

	w.Logger.Info("nats_jetstream_worker_started", "worker_id", w.WorkerID, "nats_url", w.NatsURL)

	cc, err := cons.Consume(func(msg jetstream.Msg) {
		var env JobEnvelope
		if err := json.Unmarshal(msg.Data(), &env); err != nil {
			w.Logger.Error("invalid_job_envelope", "err", err)
			_ = msg.Term()
			return
		}

		w.publishEvent(ctx, js, JobEvent{
			JobID:      env.JobID,
			TenantID:   env.TenantID,
			SourceID:   env.SourceID,
			WorkerID:   w.WorkerID,
			Status:     "RUNNING",
			OccurredAt: time.Now().UTC().Format(time.RFC3339),
		})

		rowsValid, rowsQuar, execErr := handler(ctx, env)
		if execErr != nil {
			meta, _ := msg.Metadata()
			delivered := uint64(1)
			if meta != nil {
				delivered = meta.NumDelivered
			}
			if int(delivered) >= w.MaxDeliver {
				_, _ = js.Publish(ctx, fmt.Sprintf("udc.dlq.%s", env.SourceID), msg.Data())
				w.publishEvent(ctx, js, JobEvent{
					JobID:      env.JobID,
					TenantID:   env.TenantID,
					SourceID:   env.SourceID,
					WorkerID:   w.WorkerID,
					Status:     "DLQ",
					Error:      execErr.Error(),
					OccurredAt: time.Now().UTC().Format(time.RFC3339),
				})
				_ = msg.Ack()
				return
			}
			_ = msg.NakWithDelay(time.Duration(delivered*5) * time.Second)
			return
		}

		w.publishEvent(ctx, js, JobEvent{
			JobID:      env.JobID,
			TenantID:   env.TenantID,
			SourceID:   env.SourceID,
			WorkerID:   w.WorkerID,
			Status:     "COMPLETED",
			RowsValid:  rowsValid,
			RowsQuar:   rowsQuar,
			OccurredAt: time.Now().UTC().Format(time.RFC3339),
		})
		_ = msg.Ack()
	})
	if err != nil {
		return fmt.Errorf("consume UDC_JOBS: %w", err)
	}
	defer cc.Stop()

	<-ctx.Done()
	return nil
}

func (w *NatsWorker) publishEvent(ctx context.Context, js jetstream.JetStream, evt JobEvent) {
	raw, err := json.Marshal(evt)
	if err != nil {
		return
	}
	_, _ = js.Publish(ctx, fmt.Sprintf("udc.events.%s", evt.SourceID), raw)
}
