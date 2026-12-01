package fetcher

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/universal-data-collector/go-collector/internal/config"
)

func fetchHTTP(ctx context.Context, src config.SourceConfig, stagingDir, runID string, cond ConditionalState) (*FetchResult, error) {
	cfg := src.HTTPGet
	if cfg == nil {
		return nil, errors.New("missing http_get configuration")
	}

	parsedURL, err := url.Parse(cfg.URL)
	if err != nil || (parsedURL.Scheme != "http" && parsedURL.Scheme != "https") {
		return nil, fmt.Errorf("invalid http_get url %q", cfg.URL)
	}

	timeout := time.Duration(cfg.TimeoutSeconds) * time.Second
	if timeout <= 0 {
		timeout = 20 * time.Second
	}
	maxRetries := cfg.MaxRetries
	if maxRetries <= 0 {
		maxRetries = 3
	}

	httpClient := &http.Client{Timeout: timeout}
	var lastErr error

	for attempt := 0; attempt < maxRetries; attempt++ {
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		req, err := http.NewRequestWithContext(ctx, http.MethodGet, cfg.URL, nil)
		if err != nil {
			return nil, fmt.Errorf("build http request: %w", err)
		}
		for k, v := range cfg.Headers {
			req.Header.Set(k, v)
		}
		if cfg.BearerToken != "" {
			req.Header.Set("Authorization", "Bearer "+cfg.BearerToken)
		}
		if cfg.UseConditionalHeaders {
			if cond.ETag != "" {
				req.Header.Set("If-None-Match", cond.ETag)
			}
			if cond.LastModified != "" {
				req.Header.Set("If-Modified-Since", cond.LastModified)
			}
		}

		resp, err := httpClient.Do(req)
		if err != nil {
			lastErr = fmt.Errorf("http request failed: %w", err)
			if attempt+1 < maxRetries {
				if sleepErr := sleepWithBackoff(ctx, attempt, cfg.BaseBackoffMs); sleepErr != nil {
					return nil, sleepErr
				}
				continue
			}
			break
		}

		if resp.StatusCode == http.StatusNotModified {
			_, _ = io.Copy(io.Discard, resp.Body)
			_ = resp.Body.Close()
			return &FetchResult{
				OriginalFilename: inferFilenameFromURL(parsedURL, src.Format),
				ETag:             resp.Header.Get("ETag"),
				LastModified:     resp.Header.Get("Last-Modified"),
				NotModified:      true,
			}, nil
		}

		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			_, _ = io.Copy(io.Discard, resp.Body)
			_ = resp.Body.Close()
			lastErr = fmt.Errorf("transient http status %d", resp.StatusCode)
			if attempt+1 < maxRetries {
				if sleepErr := sleepWithBackoff(ctx, attempt, cfg.BaseBackoffMs); sleepErr != nil {
					return nil, sleepErr
				}
				continue
			}
			break
		}

		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			_, _ = io.Copy(io.Discard, resp.Body)
			_ = resp.Body.Close()
			return nil, fmt.Errorf("non-retryable http status %d from %s", resp.StatusCode, cfg.URL)
		}

		origName := inferFilenameFromURL(parsedURL, src.Format)
		ext := filepath.Ext(origName)
		localPath, digest, written, writeErr := writeStreamAndHash(resp.Body, stagingDir, runID, ext)
		_ = resp.Body.Close()
		if writeErr != nil {
			return nil, writeErr
		}

		return &FetchResult{
			LocalFilePath:    localPath,
			OriginalFilename: origName,
			PayloadSHA256:    digest,
			BytesWritten:     written,
			ETag:             resp.Header.Get("ETag"),
			LastModified:     resp.Header.Get("Last-Modified"),
			NotModified:      false,
		}, nil
	}

	return nil, fmt.Errorf("http_get fetch failed after %d attempts: %w", maxRetries, lastErr)
}

func inferFilenameFromURL(u *url.URL, format string) string {
	base := path.Base(strings.TrimSuffix(u.Path, "/"))
	if base == "" || base == "." || base == "/" {
		return "payload." + format
	}
	if !strings.Contains(base, ".") {
		return base + "." + format
	}
	return base
}
