package logging

import (
	"encoding/json"
	"io"
	"net/url"
	"os"
	"sync"
	"time"
)

// Logger emits uniform JSON structured logs to stderr (or a configured writer)
// compatible with Grafana Alloy and Loki structured metadata ingestion.
type Logger struct {
	mu        sync.Mutex
	out       io.Writer
	component string
}

func New(component string, out io.Writer) *Logger {
	if out == nil {
		out = os.Stderr
	}
	return &Logger{
		out:       out,
		component: component,
	}
}

func (l *Logger) Info(sourceID, runID, msg string, fields map[string]any) {
	l.emit("info", sourceID, runID, msg, fields)
}

func (l *Logger) Warn(sourceID, runID, msg string, fields map[string]any) {
	l.emit("warn", sourceID, runID, msg, fields)
}

func (l *Logger) Error(sourceID, runID, msg string, fields map[string]any) {
	l.emit("error", sourceID, runID, msg, fields)
}

func (l *Logger) emit(level, sourceID, runID, msg string, fields map[string]any) {
	record := make(map[string]any, len(fields)+6)
	record["timestamp"] = time.Now().UTC().Format(time.RFC3339Nano)
	record["level"] = level
	record["component"] = l.component
	if sourceID != "" {
		record["source_id"] = sourceID
	}
	if runID != "" {
		record["run_id"] = runID
	}
	record["msg"] = msg
	for k, v := range fields {
		record[k] = v
	}

	b, err := json.Marshal(record)
	if err != nil {
		return
	}
	b = append(b, '\n')

	l.mu.Lock()
	defer l.mu.Unlock()
	_, _ = l.out.Write(b)
}

// SanitizeDSN masks any embedded user password before writing connection URLs to logs.
func SanitizeDSN(rawDSN string) string {
	parsed, err := url.Parse(rawDSN)
	if err != nil || parsed.User == nil {
		return rawDSN
	}
	if _, hasPassword := parsed.User.Password(); hasPassword {
		parsed.User = url.UserPassword(parsed.User.Username(), "REDACTED")
	}
	return parsed.String()
}
