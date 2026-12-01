package updater

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/universal-data-collector/go-collector/internal/logging"
)

// Manifest represents the remote release metadata published for standalone updates.
type Manifest struct {
	LatestVersion       string                      `json:"latest_version"`
	MinSupportedVersion string                      `json:"min_supported_version"`
	Mandatory           bool                        `json:"mandatory"`
	ReleaseNotes        string                      `json:"release_notes"`
	PublishedAt         string                      `json:"published_at"`
	Artifacts           map[string]PlatformArtifact `json:"artifacts"`
}

type PlatformArtifact struct {
	URL        string `json:"url"`
	SHA256     string `json:"sha256"`
	BinaryName string `json:"binary_name,omitempty"`
}

type CheckResult struct {
	CurrentVersion   string            `json:"current_version"`
	LatestVersion    string            `json:"latest_version"`
	UpdateAvailable  bool              `json:"update_available"`
	Mandatory        bool              `json:"mandatory"`
	PlatformKey      string            `json:"platform_key"`
	Artifact         *PlatformArtifact `json:"artifact,omitempty"`
	ReleaseNotes     string            `json:"release_notes,omitempty"`
}

type Updater struct {
	ManifestURL    string
	CurrentVersion string
	PlatformKey    string
	HTTPClient     *http.Client
	Logger         *logging.Logger
}

func New(manifestURL, currentVersion string, timeout time.Duration, logger *logging.Logger) *Updater {
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	return &Updater{
		ManifestURL:    manifestURL,
		CurrentVersion: currentVersion,
		PlatformKey:    fmt.Sprintf("%s/%s", runtime.GOOS, runtime.GOARCH),
		HTTPClient:     &http.Client{Timeout: timeout},
		Logger:         logger,
	}
}

func (u *Updater) Check(ctx context.Context) (*CheckResult, error) {
	if strings.TrimSpace(u.ManifestURL) == "" {
		return nil, errors.New("updater manifest_url is not configured")
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.ManifestURL, nil)
	if err != nil {
		return nil, fmt.Errorf("build manifest request: %w", err)
	}
	resp, err := u.HTTPClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("fetch release manifest: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("release manifest returned HTTP %d", resp.StatusCode)
	}

	var manifest Manifest
	if err := json.NewDecoder(io.LimitReader(resp.Body, 2*1024*1024)).Decode(&manifest); err != nil {
		return nil, fmt.Errorf("decode release manifest: %w", err)
	}

	cmp, err := CompareSemver(u.CurrentVersion, manifest.LatestVersion)
	if err != nil {
		return nil, err
	}

	updateAvailable := cmp < 0
	mandatory := manifest.Mandatory
	if manifest.MinSupportedVersion != "" {
		if minCmp, minErr := CompareSemver(u.CurrentVersion, manifest.MinSupportedVersion); minErr == nil && minCmp < 0 {
			mandatory = true
		}
	}

	var artifactPtr *PlatformArtifact
	if art, ok := manifest.Artifacts[u.PlatformKey]; ok {
		artCopy := art
		artifactPtr = &artCopy
	}

	result := &CheckResult{
		CurrentVersion:  u.CurrentVersion,
		LatestVersion:   manifest.LatestVersion,
		UpdateAvailable: updateAvailable,
		Mandatory:       mandatory,
		PlatformKey:     u.PlatformKey,
		Artifact:        artifactPtr,
		ReleaseNotes:    manifest.ReleaseNotes,
	}

	u.Logger.Info("", "", "version check completed", map[string]any{
		"current_version":  result.CurrentVersion,
		"target_version":   result.LatestVersion,
		"update_available": result.UpdateAvailable,
		"platform":         result.PlatformKey,
	})
	return result, nil
}

// Apply downloads the target release binary into a temporary directory, verifies
// its SHA-256 digest, and atomically replaces the installed binary with backup/rollback
// while never modifying user configuration files (sources.yaml, .env).
func (u *Updater) Apply(ctx context.Context, installDir string) (*CheckResult, error) {
	checkRes, err := u.Check(ctx)
	if err != nil {
		return nil, err
	}
	if !checkRes.UpdateAvailable {
		return checkRes, nil
	}
	if checkRes.Artifact == nil {
		return nil, fmt.Errorf("no release artifact published for platform %s", u.PlatformKey)
	}
	if len(strings.TrimSpace(checkRes.Artifact.SHA256)) != 64 {
		return nil, errors.New("release manifest artifact missing valid 64-hex SHA-256 checksum")
	}

	if err := os.MkdirAll(installDir, 0o755); err != nil {
		return nil, fmt.Errorf("ensure install directory %q: %w", installDir, err)
	}

	tmpDir, err := os.MkdirTemp("", "udc-update-*")
	if err != nil {
		return nil, fmt.Errorf("create temp update dir: %w", err)
	}
	defer func() { _ = os.RemoveAll(tmpDir) }()

	binaryName := checkRes.Artifact.BinaryName
	if binaryName == "" {
		if strings.HasPrefix(u.PlatformKey, "windows/") {
			binaryName = "collector.exe"
		} else {
			binaryName = "collector"
		}
	}
	// Strictly prevent writing over configuration files or traversing outside installDir.
	binaryName = filepath.Base(binaryName)
	if isProtectedConfigFile(binaryName) {
		return nil, fmt.Errorf("refusing to overwrite protected user config file %q", binaryName)
	}

	stagedPath := filepath.Join(tmpDir, binaryName+".new")
	computedSHA, err := u.downloadAndHash(ctx, checkRes.Artifact.URL, stagedPath)
	if err != nil {
		return nil, err
	}

	expectedSHA := strings.ToLower(strings.TrimSpace(checkRes.Artifact.SHA256))
	if computedSHA != expectedSHA {
		u.Logger.Error("", "", "update aborted due to SHA-256 checksum mismatch", map[string]any{
			"error_code":      "CHECKSUM_MISMATCH",
			"current_version": u.CurrentVersion,
			"target_version":  checkRes.LatestVersion,
			"expected_sha256": expectedSHA,
			"actual_sha256":   computedSHA,
		})
		return nil, fmt.Errorf("sha256 mismatch: expected %s, got %s", expectedSHA, computedSHA)
	}

	if err := os.Chmod(stagedPath, 0o755); err != nil {
		return nil, fmt.Errorf("chmod staged binary: %w", err)
	}

	targetPath := filepath.Join(installDir, binaryName)
	if err := atomicReplaceWithRollback(stagedPath, targetPath); err != nil {
		u.Logger.Error("", "", "failed to apply binary replacement; rollback attempted", map[string]any{
			"error_code":      "UPDATE_APPLY_ERROR",
			"current_version": u.CurrentVersion,
			"target_version":  checkRes.LatestVersion,
			"error":           err.Error(),
		})
		return nil, err
	}

	u.Logger.Info("", "", "update applied successfully", map[string]any{
		"current_version": u.CurrentVersion,
		"target_version":  checkRes.LatestVersion,
		"target_path":     targetPath,
		"sha256":          computedSHA,
	})
	return checkRes, nil
}

func (u *Updater) downloadAndHash(ctx context.Context, artifactURL, destPath string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, artifactURL, nil)
	if err != nil {
		return "", fmt.Errorf("build artifact request: %w", err)
	}
	resp, err := u.HTTPClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("download release artifact: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("artifact download returned HTTP %d", resp.StatusCode)
	}

	out, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o700)
	if err != nil {
		return "", fmt.Errorf("create staged artifact file: %w", err)
	}

	hasher := sha256.New()
	_, copyErr := io.Copy(io.MultiWriter(out, hasher), resp.Body)
	closeErr := out.Close()
	if copyErr != nil {
		return "", fmt.Errorf("write artifact bytes: %w", copyErr)
	}
	if closeErr != nil {
		return "", fmt.Errorf("close staged artifact: %w", closeErr)
	}
	return hex.EncodeToString(hasher.Sum(nil)), nil
}

func atomicReplaceWithRollback(newFile, targetFile string) error {
	backupFile := targetFile + ".bak"
	hadOriginal := false

	if _, err := os.Stat(targetFile); err == nil {
		hadOriginal = true
		_ = os.Remove(backupFile)
		if err := os.Rename(targetFile, backupFile); err != nil {
			return fmt.Errorf("backup existing binary: %w", err)
		}
	}

	if err := copyOrMove(newFile, targetFile); err != nil {
		if hadOriginal {
			_ = os.Rename(backupFile, targetFile)
		}
		return fmt.Errorf("install new binary: %w", err)
	}

	if hadOriginal {
		_ = os.Remove(backupFile)
	}
	return nil
}

func copyOrMove(src, dst string) error {
	if err := os.Rename(src, dst); err == nil {
		return nil
	}
	// Cross-filesystem fallback: write to sibling temp file inside installDir then rename atomically.
	siblingTmp := dst + ".tmp"
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer func() { _ = in.Close() }()

	out, err := os.OpenFile(siblingTmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		_ = os.Remove(siblingTmp)
		return err
	}
	if err := out.Close(); err != nil {
		_ = os.Remove(siblingTmp)
		return err
	}
	return os.Rename(siblingTmp, dst)
}

func isProtectedConfigFile(name string) bool {
	lower := strings.ToLower(name)
	return lower == "sources.yaml" || lower == "sources.yml" || lower == ".env" || strings.HasSuffix(lower, ".yaml") || strings.HasSuffix(lower, ".env")
}

// CompareSemver compares two semantic versions (vX.Y.Z or X.Y.Z).
// Returns -1 if a < b, 0 if a == b, +1 if a > b.
func CompareSemver(a, b string) (int, error) {
	pa, err := parseSemver(a)
	if err != nil {
		return 0, fmt.Errorf("invalid semver %q: %w", a, err)
	}
	pb, err := parseSemver(b)
	if err != nil {
		return 0, fmt.Errorf("invalid semver %q: %w", b, err)
	}
	for i := 0; i < 3; i++ {
		if pa[i] < pb[i] {
			return -1, nil
		}
		if pa[i] > pb[i] {
			return 1, nil
		}
	}
	return 0, nil
}

func parseSemver(v string) ([3]int, error) {
	var out [3]int
	clean := strings.TrimPrefix(strings.TrimSpace(v), "v")
	if idx := strings.IndexAny(clean, "-+"); idx != -1 {
		clean = clean[:idx]
	}
	parts := strings.Split(clean, ".")
	if len(parts) != 3 {
		return out, errors.New("expected MAJOR.MINOR.PATCH")
	}
	for i := 0; i < 3; i++ {
		n, err := strconv.Atoi(parts[i])
		if err != nil || n < 0 {
			return out, fmt.Errorf("invalid numeric component %q", parts[i])
		}
		out[i] = n
	}
	return out, nil
}
