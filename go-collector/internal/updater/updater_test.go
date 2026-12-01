package updater

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/universal-data-collector/go-collector/internal/logging"
)

func TestCompareSemver(t *testing.T) {
	cases := []struct {
		a, b string
		want int
	}{
		{"0.1.0", "0.2.0", -1},
		{"1.0.0", "1.0.0", 0},
		{"v1.2.3", "1.2.1", 1},
		{"0.10.0", "0.9.9", 1},
	}
	for _, tc := range cases {
		got, err := CompareSemver(tc.a, tc.b)
		if err != nil {
			t.Fatalf("CompareSemver(%q,%q) error: %v", tc.a, tc.b, err)
		}
		if got != tc.want {
			t.Fatalf("CompareSemver(%q,%q) = %d, want %d", tc.a, tc.b, got, tc.want)
		}
	}
}

func TestUpdaterVerifiesSHA256AndPreservesUserConfig(t *testing.T) {
	newBinaryBytes := []byte("#!/bin/sh\necho new-version-0.2.0\n")
	sum := sha256.Sum256(newBinaryBytes)
	validSHA := hex.EncodeToString(sum[:])
	platformKey := runtime.GOOS + "/" + runtime.GOARCH

	var serveChecksum string
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/manifest.json":
			manifest := Manifest{
				LatestVersion:       "0.2.0",
				MinSupportedVersion: "0.1.0",
				ReleaseNotes:        "Performance and parser fixes",
				Artifacts: map[string]PlatformArtifact{
					platformKey: {
						URL:        srv.URL + "/collector-bin",
						SHA256:     serveChecksum,
						BinaryName: "collector",
					},
				},
			}
			_ = json.NewEncoder(w).Encode(manifest)
		case "/collector-bin":
			_, _ = w.Write(newBinaryBytes)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	installDir := t.TempDir()
	origBin := filepath.Join(installDir, "collector")
	userConfig := filepath.Join(installDir, "sources.yaml")
	if err := os.WriteFile(origBin, []byte("old-binary-0.1.0"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(userConfig, []byte("version: '1.0'\n# user custom config\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	var logBuf bytes.Buffer
	u := New(srv.URL+"/manifest.json", "0.1.0", 5*time.Second, logging.New("updater", &logBuf))

	// Case 1: Tampered SHA-256 must fail and leave existing binary intact.
	serveChecksum = "0000000000000000000000000000000000000000000000000000000000000000"
	if _, err := u.Apply(context.Background(), installDir); err == nil {
		t.Fatalf("expected checksum mismatch error")
	}
	afterFailBin, _ := os.ReadFile(origBin)
	if string(afterFailBin) != "old-binary-0.1.0" {
		t.Fatalf("existing binary was modified despite checksum mismatch")
	}

	// Case 2: Valid SHA-256 replaces binary cleanly while preserving sources.yaml.
	serveChecksum = validSHA
	res, err := u.Apply(context.Background(), installDir)
	if err != nil {
		t.Fatalf("unexpected apply error: %v", err)
	}
	if !res.UpdateAvailable || res.LatestVersion != "0.2.0" {
		t.Fatalf("unexpected check result: %+v", res)
	}
	afterSuccessBin, _ := os.ReadFile(origBin)
	if string(afterSuccessBin) != string(newBinaryBytes) {
		t.Fatalf("binary was not replaced with verified release")
	}
	afterCfg, _ := os.ReadFile(userConfig)
	if string(afterCfg) != "version: '1.0'\n# user custom config\n" {
		t.Fatalf("user configuration file was unexpectedly modified")
	}
}
