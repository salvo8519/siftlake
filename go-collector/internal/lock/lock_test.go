package lock

import (
	"context"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestConcurrentAcquirePreventsOverlap(t *testing.T) {
	now := time.Date(2026, 11, 28, 12, 0, 0, 0, time.UTC)
	locker := NewMemoryLocker(func() time.Time { return now })

	const workers = 16
	var acquiredCount atomic.Int32
	var wg sync.WaitGroup
	wg.Add(workers)

	for i := 0; i < workers; i++ {
		go func(id int) {
			defer wg.Done()
			ok, err := locker.Acquire(context.Background(), "re_sftp_listings", fmt.Sprintf("worker-%d", id), time.Minute)
			if err != nil {
				t.Errorf("unexpected error: %v", err)
				return
			}
			if ok {
				acquiredCount.Add(1)
			}
		}(i)
	}
	wg.Wait()

	if acquiredCount.Load() != 1 {
		t.Fatalf("expected exactly 1 worker to acquire lock, got %d", acquiredCount.Load())
	}
}

func TestExpiredLeaseCanBeReacquired(t *testing.T) {
	currentTime := time.Date(2026, 11, 28, 12, 0, 0, 0, time.UTC)
	locker := NewMemoryLocker(func() time.Time { return currentTime })

	ok, err := locker.Acquire(context.Background(), "infra_http_works", "worker-a", 30*time.Second)
	if err != nil || !ok {
		t.Fatalf("expected initial acquire to succeed")
	}

	ok, err = locker.Acquire(context.Background(), "infra_http_works", "worker-b", 30*time.Second)
	if err != nil || ok {
		t.Fatalf("expected second acquire before lease expiry to fail")
	}

	currentTime = currentTime.Add(31 * time.Second)
	ok, err = locker.Acquire(context.Background(), "infra_http_works", "worker-b", 30*time.Second)
	if err != nil || !ok {
		t.Fatalf("expected acquire after lease expiry to succeed")
	}
}
