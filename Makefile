SHELL := /usr/bin/env bash
.DEFAULT_GOAL := help

VERSION ?= 5.0.0
COMPOSE := docker compose
COMPOSE_PROD := docker compose -f docker-compose.yml -f docker-compose.prod.yml
POSTGRES_CONTAINER := udc-postgres
POSTGRES_USER ?= collector
POSTGRES_PASSWORD ?= collector_dev_secret
POSTGRES_DB ?= collector_db
POSTGRES_PORT ?= 5432
CONFIG_FILE ?= ./config/sources.example.yaml
RUST_BIN := ./rust-engine/target/release/rust-engine
GO_BIN := ./bin/collector
CONSOLE_PORT ?= 3000
PGLITE_DIR ?= ./data/pglite
DATABASE_URL_LOCAL := postgres://$(POSTGRES_USER):$(POSTGRES_PASSWORD)@127.0.0.1:$(POSTGRES_PORT)/$(POSTGRES_DB)

.PHONY: help dev prod stop migrate db-reset test \
        dev-local build-console db-reset-local up up-core down logs ps \
        prod-build prod-up prod-down prod-logs prod-ps prod-smoke \
        build build-rust build-go test-node test-rust test-go run-once run-daemon check-update package-macos clean

help:
	@echo "SiftLake v$(VERSION) — Makefile targets"
	@echo ""
	@echo "Primary Developer Interface:"
	@echo "  make dev            Start PostgreSQL 18 + RustFS + NATS, run Drizzle migrations, and boot console on :$(CONSOLE_PORT)"
	@echo "  make prod           Build and start full production-simulated stack + run /api/v1/health smoke check"
	@echo "  make stop           Stop local and production-simulated Compose stacks without removing volumes"
	@echo "  make test           Run TypeScript check, Biome check, Node test suite, and Go/Rust worker test suites"
	@echo "  make migrate        Apply tracked PostgreSQL 18 Drizzle migrations (baseline + RLS)"
	@echo "  make db-reset       Reset local database (PGlite directory or Compose PostgreSQL 18) and re-migrate"
	@echo ""
	@echo "Zero-Docker Local Preview (Embedded PGlite PostgreSQL 18.7):"
	@echo "  make dev-local      Start console locally on port $(CONSOLE_PORT) with embedded PGlite ($(PGLITE_DIR))"
	@echo "  make build-console  Type-check and build frontend production bundle"
	@echo "  make db-reset-local Remove local embedded PGlite directory ($(PGLITE_DIR))"
	@echo ""
	@echo "Docker & Worker Utilities:"
	@echo "  make up / down / ps / logs"
	@echo "  make prod-build / prod-up / prod-down / prod-smoke"
	@echo "  make build / build-rust / build-go / test-rust / test-go / clean"

dev:
	$(COMPOSE) up -d postgres rustfs nats
	@echo "Waiting for PostgreSQL 18 healthcheck..."
	@for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do \
		$(COMPOSE) exec -T postgres pg_isready -U $(POSTGRES_USER) -d $(POSTGRES_DB) >/dev/null 2>&1 && break; \
		sleep 1; \
	done
	DATABASE_URL="$(DATABASE_URL_LOCAL)" npm run db:migrate
	DATABASE_URL="$(DATABASE_URL_LOCAL)" npm run dev

prod: prod-up
	@echo "Waiting for production console on port $(CONSOLE_PORT)..."
	@for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do \
		curl -sf http://127.0.0.1:$(CONSOLE_PORT)/api/v1/health >/dev/null 2>&1 && break; \
		sleep 2; \
	done
	@$(MAKE) prod-smoke

stop:
	$(COMPOSE_PROD) down

dev-local:
	@mkdir -p data
	PGLITE_DATA_DIR=$(PGLITE_DIR) npm run dev

build-console:
	npm run lint && npm run build

db-reset-local:
	rm -rf $(PGLITE_DIR)
	@echo "Removed local embedded PostgreSQL 18 PGlite storage ($(PGLITE_DIR))"

db-reset:
	@if [ "$${FORCE:-0}" != "1" ]; then \
		read -r -p "Reset local SiftLake database? [y/N] " ans; \
		[ "$$ans" = "y" ] || [ "$$ans" = "Y" ] || exit 1; \
	fi
	@if [ -n "$${DATABASE_URL:-}" ]; then \
		npm run db:reset; \
	else \
		rm -rf $(PGLITE_DIR) && npm run db:migrate; \
	fi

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
	@if [ -n "$${DATABASE_URL:-}" ]; then \
		npm run db:migrate; \
	elif $(COMPOSE) exec -T postgres pg_isready -U $(POSTGRES_USER) -d $(POSTGRES_DB) >/dev/null 2>&1; then \
		DATABASE_URL="$(DATABASE_URL_LOCAL)" npm run db:migrate; \
	else \
		npm run db:migrate; \
	fi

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

test-node:
	npm run lint && npm run check && npm test && npm run test:characterization

test-rust:
	cd rust-engine && SQLX_OFFLINE=true cargo clippy --all-targets -- -D warnings && SQLX_OFFLINE=true cargo test

test-go:
	cd go-collector && go test -v -race ./...

test: test-node test-rust test-go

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
