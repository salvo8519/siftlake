SHELL := /usr/bin/env bash
.DEFAULT_GOAL := help

VERSION ?= 0.1.0
COMPOSE := docker compose
COMPOSE_PROD := docker compose -f docker-compose.yml -f docker-compose.prod.yml
POSTGRES_CONTAINER := udc-postgres
POSTGRES_USER ?= collector
POSTGRES_DB ?= collector_db
CONFIG_FILE ?= ./config/sources.example.yaml
RUST_BIN := ./rust-engine/target/release/rust-engine
GO_BIN := ./bin/collector
CONSOLE_PORT ?= 3000
SQLITE_DB ?= ./data/collector_console.db

.PHONY: help dev-local build-console db-reset-local up up-core down logs ps migrate \
        prod-build prod-up prod-down prod-logs prod-ps prod-smoke \
        build build-rust build-go test test-rust test-go run-once run-daemon check-update package-macos clean

help:
	@echo "Universal Data Collector - Makefile targets"
	@echo ""
	@echo "Local Development (SQLite + Vite/Express Console):"
	@echo "  make dev-local      Start operational console locally on port $(CONSOLE_PORT) with embedded SQLite"
	@echo "  make build-console  Type-check and build frontend production bundle"
	@echo "  make db-reset-local Reset embedded local SQLite database ($(SQLITE_DB))"
	@echo ""
	@echo "Docker Local Stack (Postgres, RustFS, Loki, Alloy, Grafana, SFTP/HTTP mocks):"
	@echo "  make up             Start full backing stack in Docker"
	@echo "  make up-core        Start core stack only (without SFTP/HTTP mocks)"
	@echo "  make down           Stop and remove local Docker stack"
	@echo "  make migrate        Apply SQL migrations (001 + 002) against PostgreSQL"
	@echo "  make ps / make logs Inspect local Docker stack status and logs"
	@echo ""
	@echo "Production Simulation on Docker (Full Stack + Containerized Console + API v1 + Scalar):"
	@echo "  make prod-build     Build production console Docker image"
	@echo "  make prod-up        Start full production-simulated stack (console + postgres + rustfs + loki/alloy/grafana)"
	@echo "  make prod-down      Stop production-simulated stack"
	@echo "  make prod-ps        Show production stack containers"
	@echo "  make prod-logs      Tail production stack logs"
	@echo "  make prod-smoke     Run HTTP smoke checks against /api/v1/health, /api/v1/openapi.json, /api/docs"
	@echo ""
	@echo "Collector Engines & Packaging (Go + Rust):"
	@echo "  make build          Build both rust-engine and go-collector"
	@echo "  make test           Run both Rust and Go test suites"
	@echo "  make run-once       Run single source ingestion (SOURCE=public_csv_feed)"
	@echo "  make run-daemon     Start go-collector cron scheduler"
	@echo "  make check-update   Check release manifest for available updates"
	@echo "  make package-macos  Build macOS .pkg installer artifact"
	@echo "  make clean          Remove compiled binaries and temporary staging files"

dev-local:
	@mkdir -p data
	CONSOLE_SQLITE_PATH=$(SQLITE_DB) npm run dev

build-console:
	npm run lint && npm run build

db-reset-local:
	rm -f $(SQLITE_DB) $(SQLITE_DB)-wal $(SQLITE_DB)-shm
	@echo "Removed local SQLite database $(SQLITE_DB)"

up:
	$(COMPOSE) up -d

up-core:
	$(COMPOSE) up -d postgres rustfs loki alloy grafana

down:
	$(COMPOSE) down

ps:
	$(COMPOSE) ps

logs:
	$(COMPOSE) logs -f --tail=100

migrate:
	docker exec -i $(POSTGRES_CONTAINER) psql -U $(POSTGRES_USER) -d $(POSTGRES_DB) < migrations/001_init.sql
	docker exec -i $(POSTGRES_CONTAINER) psql -U $(POSTGRES_USER) -d $(POSTGRES_DB) < migrations/002_multitenant_console.sql

prod-build:
	$(COMPOSE_PROD) build console

prod-up:
	$(COMPOSE_PROD) up -d --build

prod-down:
	$(COMPOSE_PROD) down

prod-ps:
	$(COMPOSE_PROD) ps

prod-logs:
	$(COMPOSE_PROD) logs -f --tail=100

prod-smoke:
	@echo "Checking /api/v1/health..."
	@curl -sf http://127.0.0.1:$(CONSOLE_PORT)/api/v1/health | head -c 400 && echo ""
	@echo "Checking /api/v1/openapi.json..."
	@curl -sf http://127.0.0.1:$(CONSOLE_PORT)/api/v1/openapi.json | head -c 200 && echo ""
	@echo "Checking /api/docs (Scalar)..."
	@curl -sfI http://127.0.0.1:$(CONSOLE_PORT)/api/docs | head -n 5

build-rust:
	cd rust-engine && cargo build --release

build-go:
	mkdir -p bin
	cd go-collector && go build -ldflags "-X main.Version=$(VERSION)" -o ../$(GO_BIN) ./cmd/collector

build: build-rust build-go

test-rust:
	cd rust-engine && cargo test

test-go:
	cd go-collector && go test -v -race ./...

test: test-rust test-go

run-once:
	$(GO_BIN) run-once --config $(CONFIG_FILE) --source $${SOURCE:-public_csv_feed}

run-daemon:
	$(GO_BIN) daemon --config $(CONFIG_FILE)

check-update:
	$(GO_BIN) update check --config $(CONFIG_FILE)

package-macos:
	VERSION=$(VERSION) ./packaging/macos/build_pkg.sh

clean:
	rm -rf bin /tmp/collector/staging
	cd rust-engine && cargo clean
