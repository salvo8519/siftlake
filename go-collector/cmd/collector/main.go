package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/robfig/cron/v3"
	"github.com/universal-data-collector/go-collector/internal/config"
	"github.com/universal-data-collector/go-collector/internal/fetcher"
	"github.com/universal-data-collector/go-collector/internal/ledger"
	"github.com/universal-data-collector/go-collector/internal/lock"
	"github.com/universal-data-collector/go-collector/internal/logging"
	"github.com/universal-data-collector/go-collector/internal/runner"
	"github.com/universal-data-collector/go-collector/internal/storage"
	"github.com/universal-data-collector/go-collector/internal/updater"
)

// Version is injected at build time via -ldflags "-X main.Version=x.y.z".
var Version = "0.1.0"

func main() {
	if len(os.Args) < 2 {
		printUsage()
		os.Exit(1)
	}

	switch os.Args[1] {
	case "--version", "-v", "version":
		fmt.Printf("universal-data-collector %s\n", Version)
		return
	case "run-once":
		if err := handleRunOnce(os.Args[2:]); err != nil {
			os.Exit(1)
		}
	case "daemon":
		if err := handleDaemon(os.Args[2:]); err != nil {
			os.Exit(1)
		}
	case "update":
		if err := handleUpdate(os.Args[2:]); err != nil {
			os.Exit(1)
		}
	default:
		printUsage()
		os.Exit(1)
	}
}

func printUsage() {
	fmt.Fprintln(os.Stderr, "Usage: collector <command> [flags]")
	fmt.Fprintln(os.Stderr, "Commands:")
	fmt.Fprintln(os.Stderr, "  --version                                  Print collector version")
	fmt.Fprintln(os.Stderr, "  run-once --config <path> --source <id>     Execute a single configured source immediately")
	fmt.Fprintln(os.Stderr, "  daemon --config <path>                     Start the cron scheduler for all enabled sources")
	fmt.Fprintln(os.Stderr, "  update check --config <path>               Check remote manifest for newer versions")
	fmt.Fprintln(os.Stderr, "  update apply --config <path> [--install-dir <dir>]  Download, verify SHA-256, and apply update")
}

func initRuntime(ctx context.Context, cfgPath string, logger *logging.Logger) (*config.Config, *pgxpool.Pool, *runner.Orchestrator, error) {
	cfg, err := config.Load(cfgPath)
	if err != nil {
		logger.Error("", "", "failed to load configuration", map[string]any{"error": err.Error()})
		return nil, nil, nil, err
	}

	pool, err := pgxpool.New(ctx, cfg.Global.PostgresDSN)
	if err != nil {
		logger.Error("", "", "failed to create PostgreSQL pool", map[string]any{
			"dsn":   logging.SanitizeDSN(cfg.Global.PostgresDSN),
			"error": err.Error(),
		})
		return nil, nil, nil, err
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		logger.Error("", "", "PostgreSQL ping failed", map[string]any{
			"dsn":   logging.SanitizeDSN(cfg.Global.PostgresDSN),
			"error": err.Error(),
		})
		return nil, nil, nil, err
	}

	rustfs, err := storage.NewRustFSStorage(ctx, cfg.Global.RustFS)
	if err != nil {
		pool.Close()
		return nil, nil, nil, err
	}
	if err := rustfs.EnsureBucket(ctx); err != nil {
		pool.Close()
		logger.Error("", "", "failed to ensure RustFS bucket", map[string]any{
			"bucket": cfg.Global.RustFS.Bucket,
			"error":  err.Error(),
		})
		return nil, nil, nil, err
	}

	engineExec := runner.NewCLIEngineExecutor(
		cfg.Global.RustEngineBin,
		filepath.Join(cfg.Global.StagingDir, "jobs"),
		os.Stderr,
	)

	orch := runner.NewOrchestrator(
		cfg,
		lock.NewPostgresLocker(pool),
		fetcher.NewDefaultFetcher(),
		rustfs,
		ledger.NewPostgresLedger(pool),
		engineExec,
		logger,
	)
	return cfg, pool, orch, nil
}

func handleRunOnce(args []string) error {
	fs := flag.NewFlagSet("run-once", flag.ExitOnError)
	cfgPath := fs.String("config", "./config/sources.example.yaml", "Path to sources YAML configuration")
	sourceID := fs.String("source", "", "Source ID to execute")
	_ = fs.Parse(args)

	logger := logging.New("go-collector", os.Stderr)
	if *sourceID == "" {
		logger.Error("", "", "missing required --source flag", nil)
		return fmt.Errorf("missing --source")
	}

	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()

	cfg, pool, orch, err := initRuntime(ctx, *cfgPath, logger)
	if err != nil {
		return err
	}
	defer pool.Close()

	src, ok := cfg.SourceByID(*sourceID)
	if !ok {
		logger.Error(*sourceID, "", "source not found in configuration", nil)
		return fmt.Errorf("unknown source %q", *sourceID)
	}

	outcome, err := orch.RunSource(ctx, *src)
	if outcome != nil {
		enc := json.NewEncoder(os.Stdout)
		_ = enc.Encode(outcome)
	}
	return err
}

func handleDaemon(args []string) error {
	fs := flag.NewFlagSet("daemon", flag.ExitOnError)
	cfgPath := fs.String("config", "./config/sources.example.yaml", "Path to sources YAML configuration")
	_ = fs.Parse(args)

	logger := logging.New("go-collector", os.Stderr)
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()

	cfg, pool, orch, err := initRuntime(ctx, *cfgPath, logger)
	if err != nil {
		return err
	}
	defer pool.Close()

	scheduler := cron.New(cron.WithChain(cron.Recover(cron.DefaultLogger)))
	registered := 0
	for _, src := range cfg.Sources {
		if !src.Enabled || src.Schedule == "" {
			continue
		}
		sourceCopy := src
		if _, err := scheduler.AddFunc(sourceCopy.Schedule, func() {
			_, _ = orch.RunSource(ctx, sourceCopy)
		}); err != nil {
			logger.Error(sourceCopy.ID, "", "failed to schedule source", map[string]any{
				"schedule": sourceCopy.Schedule,
				"error":    err.Error(),
			})
			return err
		}
		registered++
		logger.Info(sourceCopy.ID, "", "scheduled source job", map[string]any{
			"schedule":  sourceCopy.Schedule,
			"connector": sourceCopy.Connector,
		})
	}

	logger.Info("", "", "collector daemon started", map[string]any{
		"version":           Version,
		"scheduled_sources": registered,
	})

	scheduler.Start()
	<-ctx.Done()

	stopCtx := scheduler.Stop()
	select {
	case <-stopCtx.Done():
	case <-time.After(15 * time.Second):
	}
	logger.Info("", "", "collector daemon stopped cleanly", nil)
	return nil
}

func handleUpdate(args []string) error {
	if len(args) < 1 {
		printUsage()
		return fmt.Errorf("missing update subcommand")
	}
	sub := args[0]
	fs := flag.NewFlagSet("update "+sub, flag.ExitOnError)
	cfgPath := fs.String("config", "./config/sources.example.yaml", "Path to sources YAML configuration")
	installDir := fs.String("install-dir", "", "Target installation directory (defaults to executable directory)")
	_ = fs.Parse(args[1:])

	logger := logging.New("updater", os.Stderr)
	cfg, err := config.Load(*cfgPath)
	if err != nil {
		logger.Error("", "", "failed to load config for updater", map[string]any{"error": err.Error()})
		return err
	}

	u := updater.New(
		cfg.Global.Updater.ManifestURL,
		Version,
		time.Duration(cfg.Global.Updater.TimeoutSeconds)*time.Second,
		logger,
	)

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	switch sub {
	case "check":
		res, err := u.Check(ctx)
		if err != nil {
			logger.Error("", "", "update check failed", map[string]any{"error": err.Error()})
			return err
		}
		_ = json.NewEncoder(os.Stdout).Encode(res)
		return nil
	case "apply":
		targetDir := *installDir
		if targetDir == "" {
			exePath, exeErr := os.Executable()
			if exeErr != nil {
				return exeErr
			}
			targetDir = filepath.Dir(exePath)
		}
		res, err := u.Apply(ctx, targetDir)
		if err != nil {
			return err
		}
		_ = json.NewEncoder(os.Stdout).Encode(res)
		return nil
	default:
		printUsage()
		return fmt.Errorf("unknown update subcommand %q", sub)
	}
}
