package storage

import (
	"testing"
	"time"
)

func TestBuildRawObjectKeyFormatAndSanitization(t *testing.T) {
	ts := time.Date(2026, 11, 28, 9, 15, 0, 0, time.UTC)
	key := BuildRawObjectKey(
		"re_sftp_listings",
		"7c9e6679-7425-40de-944b-e07fc1f90ae7",
		"../../export listings 2026.csv",
		ts,
	)
	expected := "raw/re_sftp_listings/2026-11-28/7c9e6679-7425-40de-944b-e07fc1f90ae7_export_listings_2026.csv"
	if key != expected {
		t.Fatalf("expected key %q, got %q", expected, key)
	}
}
