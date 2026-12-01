package fetcher

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"

	"github.com/universal-data-collector/go-collector/internal/config"
)

func fetchLocalDir(ctx context.Context, src config.SourceConfig, stagingDir, runID string) (*FetchResult, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	cfg := src.LocalDir
	if cfg == nil {
		return nil, errors.New("missing local_dir configuration")
	}

	pattern := cfg.FilePattern
	if pattern == "" {
		pattern = "*"
	}
	globExpr := filepath.Join(cfg.Directory, pattern)
	matches, err := filepath.Glob(globExpr)
	if err != nil {
		return nil, fmt.Errorf("glob local_dir %q: %w", globExpr, err)
	}

	type candidate struct {
		path    string
		modTime int64
	}
	var candidates []candidate
	for _, match := range matches {
		info, statErr := os.Stat(match)
		if statErr != nil || info.IsDir() {
			continue
		}
		candidates = append(candidates, candidate{
			path:    match,
			modTime: info.ModTime().UnixNano(),
		})
	}
	if len(candidates) == 0 {
		return nil, fmt.Errorf("no matching files found for pattern %q", globExpr)
	}

	// Deterministic selection: most recently modified file, tie-breaking lexicographically.
	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].modTime != candidates[j].modTime {
			return candidates[i].modTime > candidates[j].modTime
		}
		return candidates[i].path < candidates[j].path
	})

	selectedPath := candidates[0].path
	inFile, err := os.Open(selectedPath)
	if err != nil {
		return nil, fmt.Errorf("open local file %q: %w", selectedPath, err)
	}
	defer func() { _ = inFile.Close() }()

	origName := filepath.Base(selectedPath)
	ext := filepath.Ext(origName)
	localPath, digest, written, err := writeStreamAndHash(inFile, stagingDir, runID, ext)
	if err != nil {
		return nil, err
	}

	return &FetchResult{
		LocalFilePath:    localPath,
		OriginalFilename: origName,
		PayloadSHA256:    digest,
		BytesWritten:     written,
	}, nil
}
