package fetcher

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"math"
	"math/rand/v2"
	"os"
	"path/filepath"
	"time"

	"github.com/universal-data-collector/go-collector/internal/config"
)

// ConditionalState carries optional HTTP validators from prior runs.
type ConditionalState struct {
	ETag         string
	LastModified string
}

// FetchResult describes a downloaded payload written to local staging with its SHA-256 digest.
type FetchResult struct {
	LocalFilePath    string
	OriginalFilename string
	PayloadSHA256    string
	BytesWritten     int64
	ETag             string
	LastModified     string
	NotModified      bool
}

// Fetcher retrieves raw source payloads into a local staging directory.
type Fetcher interface {
	Fetch(ctx context.Context, src config.SourceConfig, stagingDir, runID string, cond ConditionalState) (*FetchResult, error)
}

type DefaultFetcher struct{}

func NewDefaultFetcher() *DefaultFetcher {
	return &DefaultFetcher{}
}

func (f *DefaultFetcher) Fetch(ctx context.Context, src config.SourceConfig, stagingDir, runID string, cond ConditionalState) (*FetchResult, error) {
	if err := os.MkdirAll(stagingDir, 0o750); err != nil {
		return nil, fmt.Errorf("create staging dir %q: %w", stagingDir, err)
	}
	switch src.Connector {
	case "sftp":
		return fetchSFTP(ctx, src, stagingDir, runID)
	case "http_get":
		return fetchHTTP(ctx, src, stagingDir, runID, cond)
	case "local_dir":
		return fetchLocalDir(ctx, src, stagingDir, runID)
	default:
		return nil, fmt.Errorf("unsupported connector %q", src.Connector)
	}
}

func writeStreamAndHash(r io.Reader, stagingDir, runID, ext string) (string, string, int64, error) {
	if ext == "" {
		ext = ".dat"
	}
	destPath := filepath.Join(stagingDir, fmt.Sprintf("%s%s", runID, ext))
	tmpPath := destPath + ".part"

	outFile, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return "", "", 0, fmt.Errorf("create temp staging file: %w", err)
	}

	hasher := sha256.New()
	written, copyErr := io.Copy(io.MultiWriter(outFile, hasher), r)
	closeErr := outFile.Close()

	if copyErr != nil {
		_ = os.Remove(tmpPath)
		return "", "", 0, fmt.Errorf("stream payload to staging: %w", copyErr)
	}
	if closeErr != nil {
		_ = os.Remove(tmpPath)
		return "", "", 0, fmt.Errorf("close temp staging file: %w", closeErr)
	}
	if err := os.Rename(tmpPath, destPath); err != nil {
		_ = os.Remove(tmpPath)
		return "", "", 0, fmt.Errorf("finalize staging file: %w", err)
	}

	digest := hex.EncodeToString(hasher.Sum(nil))
	return destPath, digest, written, nil
}

func sleepWithBackoff(ctx context.Context, attempt int, baseBackoffMs int) error {
	if baseBackoffMs <= 0 {
		baseBackoffMs = 400
	}
	exp := math.Pow(2, float64(attempt))
	baseDelay := float64(baseBackoffMs) * exp
	jitter := rand.Float64() * 0.3 * baseDelay
	delay := time.Duration(baseDelay+jitter) * time.Millisecond
	if delay > 30*time.Second {
		delay = 30 * time.Second
	}

	timer := time.NewTimer(delay)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}
