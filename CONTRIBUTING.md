# Contributing to SiftLake

Thank you for your interest in contributing to **SiftLake**!

Coding agents (Claude Code, Codex, Copilot and others) follow [AGENTS.md](AGENTS.md), which holds the verified commands and the project's hard rules.

## Development Workflow

1. Fork the repository and create a feature branch from `main`:
   ```bash
   git checkout -b feat/your-feature
   ```
2. Install dependencies (Node.js 22+ required):
   ```bash
   bun install
   ```
3. Run the local dev server:
   ```bash
   npm run dev
   ```

## Before Opening a Pull Request

Ensure all checks pass locally:

```bash
npm run lint
npm run check
npm run build
npm test
npm run test:characterization
npm run docs:sync -- --check
```

If you modify Go (`go-collector/`) or Rust (`rust-engine/`) workers, also run:

```bash
cd go-collector && go vet ./... && go test -race ./...
cd rust-engine && cargo test
```

## Guidelines

- Keep all APIs, schemas, and UI components **domain-agnostic** (use the dynamic Schema Registry instead of hardcoding industry-specific models).
- Define domain types once in `shared/types/` and import them from both `server/` and `src/` rather than duplicating interfaces.
- Keep `server.ts` as a thin bootstrap entrypoint; add new HTTP endpoints in the matching domain router under `server/routes/` and wire shared middleware in `server/app.ts`.
- Never commit `.env` files, database files (`*.db`), private keys, or screenshots containing personal data.
- Add or update unit tests in `tests/backend.test.ts` (and characterization tests in `tests/characterization/` when changing public API contracts).
- Keep commits focused and descriptive.
