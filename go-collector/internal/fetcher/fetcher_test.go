package fetcher

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"

	"github.com/universal-data-collector/go-collector/internal/config"
)

func TestHTTPFetcherRetries503AndSupportsETag(t *testing.T) {
	var attempts atomic.Int32
	const etagVal = `"works-v1"`

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("If-None-Match") == etagVal {
			w.Header().Set("ETag", etagVal)
			w.WriteHeader(http.StatusNotModified)
			return
		}
		n := attempts.Add(1)
		if n == 1 {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("ETag", etagVal)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`[{"work_code":"W-100"}]`))
	}))
	defer srv.Close()

	src := config.SourceConfig{
		ID:        "infra_http_works",
		Connector: "http_get",
		Format:    "json",
		HTTPGet: &config.HTTPGetConfig{
			URL:                   srv.URL + "/api/v1/works",
			TimeoutSeconds:        5,
			MaxRetries:            3,
			BaseBackoffMs:         10,
			UseConditionalHeaders: true,
		},
	}

	staging := t.TempDir()
	f := NewDefaultFetcher()

	res1, err := f.Fetch(context.Background(), src, staging, "run-1", ConditionalState{})
	if err != nil {
		t.Fatalf("unexpected fetch error: %v", err)
	}
	if res1.NotModified {
		t.Fatalf("expected initial fetch not to be 304")
	}
	if res1.ETag != etagVal || res1.PayloadSHA256 == "" {
		t.Fatalf("expected etag and sha256 to be populated, got etag=%q sha=%q", res1.ETag, res1.PayloadSHA256)
	}

	res2, err := f.Fetch(context.Background(), src, staging, "run-2", ConditionalState{ETag: res1.ETag})
	if err != nil {
		t.Fatalf("unexpected conditional fetch error: %v", err)
	}
	if !res2.NotModified {
		t.Fatalf("expected conditional request with matching ETag to return NotModified=true")
	}
}

func TestLocalDirFetcherProducesDeterministicSHA256(t *testing.T) {
	inputDir := t.TempDir()
	samplePath := filepath.Join(inputDir, "feed.csv")
	if err := os.WriteFile(samplePath, []byte("a,b\n1,2\n"), 0o600); err != nil {
		t.Fatalf("write fixture: %v", err)
	}

	src := config.SourceConfig{
		ID:        "public_csv_feed",
		Connector: "local_dir",
		Format:    "csv",
		LocalDir: &config.LocalDirConfig{
			Directory:   inputDir,
			FilePattern: "*.csv",
		},
	}

	staging := t.TempDir()
	f := NewDefaultFetcher()

	r1, err := f.Fetch(context.Background(), src, staging, "run-a", ConditionalState{})
	if err != nil {
		t.Fatalf("first fetch failed: %v", err)
	}
	r2, err := f.Fetch(context.Background(), src, staging, "run-b", ConditionalState{})
	if err != nil {
		t.Fatalf("second fetch failed: %v", err)
	}
	if r1.PayloadSHA256 != r2.PayloadSHA256 {
		t.Fatalf("expected deterministic sha256, got %s vs %s", r1.PayloadSHA256, r2.PayloadSHA256)
	}
}
