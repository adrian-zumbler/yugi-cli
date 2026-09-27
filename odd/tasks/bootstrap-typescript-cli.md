# Feature: bootstrap-typescript-cli

Locator: `odd/tasks/bootstrap-typescript-cli.md` (Engram mirror topic: `odd/bootstrap-typescript-cli/tasks`)

## Objective

Bootstrap `yugi-cli`, a TypeScript CLI to analyze Yu-Gi-Oh! decks, with a hexagonal skeleton proven end to end by one real vertical slice: `yugi-cli status` reports the remote YGOPRODeck catalog version and compares it with the local SQLite catalog.

## Problem and why

- The user has no prior CLI experience and wants a maintainable base (language, architecture, tooling) before building features.
- Feature 1 (next document) will mirror the ~14.6k-card YGOPRODeck catalog locally and answer hybrid queries (`yugi-cli question "..."`), later exposed to AI agents through MCP. The bootstrap must de-risk the native dependencies that feature depends on (better-sqlite3 + sqlite-vec on darwin-arm64 / Node 22) and fix the layering so feature work only adds use cases and adapters.

## Verified facts (2026-09-26)

- API: `https://db.ygoprodeck.com/api/v7/cardinfo.php`, 14,586 cards, rate limit 20 req/s (1h ban on excess), docs require storing data locally. `checkDBVer.php` returns `[{"database_version":"147.17","last_update":"2026-09-26 04:02:10"}]`.
- Card text is English only (`language` supports fr/de/it/pt). Spanish queries need multilingual embeddings later.
- Environment: Node 22.22.3 (nvm), pnpm 10.34.1, SQLite 3.51 with FTS5, Ollama installed but not running, no bun/cargo.
- Package versions verified on npm: commander 15.0.0, better-sqlite3 13.0.3, sqlite-vec 0.1.9 (+ `sqlite-vec-darwin-arm64`), typescript 5.9.3 (7.0.2 exists; deferred), vitest 5.0.2, @biomejs/biome 2.5.14, tsx 4.23.15, @modelcontextprotocol/sdk 1.30.1, @huggingface/transformers 4.3.0.

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Language / runtime | TypeScript on Node 22, ESM, pnpm 10 | User-confirmed. MCP SDK maturity, `npx` distribution for agents, local embeddings via transformers.js later |
| Architecture | Hexagonal: `domain` → `application` (use cases + ports) → `adapters` (ygoprodeck, sqlite, cli, later mcp) → `composition` root | Core has zero framework deps; CLI and MCP are two adapters over the same use cases |
| Storage | Single SQLite file `~/.yugi-cli/cards.db` (override with `YUGI_CLI_HOME`), better-sqlite3 + FTS5 + sqlite-vec | Zero servers; FTS + vector in one file; proven in bootstrap via `vec_version()` smoke |
| CLI framework | commander 15 | Mature, small, testable via `buildProgram(deps)` |
| Tests | vitest 5, colocated `src/**/*.test.ts`, behavior-first through ports/public APIs, fakes for ports, real SQLite in temp dir, injected `fetch` for HTTP | Per `tdd` skill: no mocking of internals |
| Lint / format | Biome 2.5 defaults | One tool, no config sprawl |
| TypeScript | 5.9.x pinned (`^5.9`), `module: NodeNext`, `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax` | TS 7 upgrade is a follow-up once vitest/tsx ecosystem confirms support |
| Agent-friendly output | Every command gets `--json`; exit 0 ok, 1 error (message on stderr) | Agents (Claude Code, Codex) consume structured output |
| Agent docs | `AGENTS.md` holds conventions; `CLAUDE.md` contains `@AGENTS.md` | One source of truth for Codex and Claude Code |
| Git | `git init -b main`, root commit on `main`, then branch `feat/bootstrap-typescript-cli`; Conventional Commits, no AI attribution lines | Per user global rules |

## Scope

In scope:
- Project tooling and scripts (`build`, `dev`, `test`, `lint`, `typecheck`, `check`).
- Layered skeleton with one real vertical slice: `status` command (remote version via HTTP adapter, local version via SQLite adapter, comparison in use case).
- SQLite schema v1 with `meta` table and sqlite-vec extension loading smoke test.
- README (architecture, commands, dev workflow, roadmap) and `AGENTS.md` conventions.

Out of scope (feature 1, next document): card sync, `Card` domain model, FTS/vector search, `question` command, embeddings, MCP server, LLM integration, publishing to npm.

## Constraints

- Strict TDD: RED observed before implementation, then GREEN, then REFACTOR. Vertical slices (one test → one implementation), never all tests first.
- Generated artifacts in English, neutral professional register.
- No network calls in tests. One real `status` run is allowed as runtime verification (well under the rate limit).
- pnpm 10 blocks dependency build scripts by default: `better-sqlite3` must be allow-listed via `pnpm.onlyBuiltDependencies` in `package.json` or the native binding is missing.
- Relative imports use `.js` extensions (NodeNext).
- Never shrink diffs by removing comments, blank lines, docs, or tests.

## TDD configuration

- Mode: **on** (strict). Source: user global `CLAUDE.md` ("Strict TDD Mode: enabled").
- Runner: `pnpm test` (`vitest run`). Focused runs: `pnpm vitest run <path>`.

## Delivery strategy

- Strategy: `ask-on-risk` (default). Forecast: ~830 authored changed lines (lockfile excluded) > 400 budget.
- Planned slices if pull requests are opened: slice A = T1 + T2 (~460), slice B = T3 + T4 (~370). Chain strategy (`stacked-to-main` vs `feature-branch-chain`) is pending the user's decision; no remote or PR was requested for this bootstrap, so the question is deferred to PR time. Commits stay linear on `feat/bootstrap-typescript-cli`.
- Running authored line count: 1524 (`git diff --stat ee2d833..7b9e344 -- . ':!pnpm-lock.yaml'` → 33 files, 1513 insertions, 11 deletions). If pull requests are opened, slice by task commits: each of T1–T6 is ≤ ~500 lines; chain strategy still pending the user's decision.

## Target layout

```
yugi-cli/
  AGENTS.md                 conventions for AI agents
  CLAUDE.md                 "@AGENTS.md"
  README.md
  package.json              ESM, bin: yugi-cli -> dist/main.js
  tsconfig.json / tsconfig.build.json
  biome.json
  vitest.config.ts
  odd/tasks/bootstrap-typescript-cli.md
  src/
    main.ts                                   shebang entry, composition + parse
    domain/
      catalog-version.ts                      CatalogVersion value object (version, updatedAt, equals)
    application/
      ports/card-catalog-source.ts            fetchVersion(): Promise<CatalogVersion>
      ports/card-repository.ts                getStoredVersion(): Promise<CatalogVersion | null>
      use-cases/get-catalog-status.ts         -> { remote, local, state: 'not-synced' | 'up-to-date' | 'outdated' }
    adapters/
      ygoprodeck/ygoprodeck-catalog-source.ts injected fetch, typed CatalogSourceError
      sqlite/database.ts                      open file, load sqlite-vec, run migrations
      sqlite/schema.ts                        v1: meta(key TEXT PK, value TEXT), PRAGMA user_version
      sqlite/sqlite-card-repository.ts        reads meta.catalog_version / catalog_updated_at
      cli/program.ts                          buildProgram(deps): Command (name, version, commands)
      cli/commands/status.ts                  text + --json output
      config/paths.ts                         YUGI_CLI_HOME ?? ~/.yugi-cli
    composition/container.ts                  wires real adapters
```

## Tasks

Route legend: `inline` = parent edits directly; `delegated` = one bounded writer (Agent, model sonnet).

- [x] **T1** `chore: bootstrap TypeScript project tooling` — pnpm/ESM package.json (scripts, bin, engines, `onlyBuiltDependencies`), tsconfig(s), biome.json, vitest.config.ts, .gitignore, .editorconfig, README stub, AGENTS.md + CLAUDE.md, `src/main.ts` + `src/adapters/cli/program.ts` with `--version`/`--help`. First test: `buildProgram()` exposes name `yugi-cli` and the package.json version. Git: root commit on `main`, then feature branch, then this commit.
  - Route: delegated (writer trigger: 2+ non-trivial files).
  - Checks: `pnpm install`, `pnpm check`, `pnpm build && node dist/main.js --version`.
- [x] **T2** `feat(status): report remote catalog version` — `CatalogVersion`, `CardCatalogSource` port, `GetCatalogStatus` use case (remote only at this step), `YgoprodeckCatalogSource` with injected `fetch` and typed error on non-200/invalid body, `status` command printing remote version and date, `--json` variant. TDD vertical slices through use case → adapter → CLI.
  - Route: delegated (same writer).
  - Checks: `pnpm check`; runtime: `node dist/main.js status` and `status --json` against the real API once.
- [x] **T3** `feat(status): compare with local SQLite catalog version` — `CardRepository` port, `database.ts` (open, load sqlite-vec, migrate v1), `schema.ts`, `SqliteCardRepository.getStoredVersion()` (null when never synced), `paths.ts` (`YUGI_CLI_HOME` override), use case computes `state`, CLI prints `local: not synced` / version and state. Smoke test proves `SELECT vec_version()` works through better-sqlite3.
  - Route: delegated (same writer).
  - Checks: `pnpm check`; runtime: `YUGI_CLI_HOME=$(mktemp -d) node dist/main.js status --json` shows `"local": null` and `"state": "not-synced"`.
- [x] **T4** `docs: architecture and contribution guide` — README: purpose, architecture diagram and layer rules, commands, dev workflow (TDD, checks, commits), roadmap (feature 1: sync, search, question, MCP). AGENTS.md: how to add a use case/adapter, testing rules, output contract.
  - Route: delegated (same writer).
  - Checks: `pnpm check` still green; README commands executed as written.
- [x] **T5** `fix(cli): open the database lazily and own the process boundary` — reopened after independent verification (tier high, reason `process_boundary` at `src/main.ts`; verdict fail). Findings to close: (1) `buildContainer()` opens SQLite eagerly, so `--version`/`--help` create `cards.db` and an unwritable `YUGI_CLI_HOME` crashes before parsing; (2) no top-level error handling: raw Node stack trace instead of clean message + exit 1; (3) SQLite handle never closed on the production path; (4) missing tests: non-JSON 200 body, `status --json` error path; (5) network failures escape as raw `TypeError` instead of `CatalogSourceError`; (6) sqlite tests leave temp dirs; (7) stale T4 hash in this document (`7f027fd` → `af8e094`). Design: `createDatabaseHandle(path)` memoizes `openDatabase` and exposes `open()`/`close()`; `SqliteCardRepository` takes the handle; `Container` exposes `close()`; new `src/composition/run.ts` `run(argv, env, io, overrides?)` returns the exit code, configures commander output/exitOverride on the root program, maps `CommanderError` to its exit code, prints any other error as one clean line on stderr with exit 1, and always closes the container; `src/main.ts` only calls `run`.
  - Route: delegated (same writer; writer trigger: 4+ non-trivial files).
  - Checks: `pnpm check`; `YUGI_CLI_HOME=$(mktemp -d) node dist/main.js --help` and `--version` create no `cards.db`; unwritable `YUGI_CLI_HOME` with `status` prints one clean line on stderr, exit 1, no stack frames; `status --json` with temp home still returns `local: null`, `state: not-synced` (one real API call).
- [x] **T6** `chore: ignore local skill registry cache` — add `.atl/` (gentle-ai skill registry cache) to `.gitignore`.
  - Route: delegated (same writer, trivial).
  - Checks: `git status --short` clean.

## Acceptance criteria

- `pnpm check` (lint + typecheck + tests) passes on the feature branch head.
- `node dist/main.js status --json` returns valid JSON with `remote.version`, `local` (null or object), `state`.
- sqlite-vec loads through better-sqlite3 on this machine (test evidence).
- No layer imports inward violations: `domain` imports nothing from `application`/`adapters`; `application` imports only `domain`; adapters import `application`/`domain`; only `composition`/`main.ts` import concrete adapters.
- Each task closed by one Conventional Commit with tests and docs included; commit hashes recorded below.

## Progress and evidence

| Task | Status | Commit | Tests (command → result) | Runtime (command → result) | Notes |
|---|---|---|---|---|---|
| T1 | done | `a9c549f` | `pnpm test` -> 1 file, 2 tests passed | `pnpm build && node dist/main.js --version` -> `0.1.0`; `node dist/main.js --help` -> usage text | `pnpm check` green. better-sqlite3 native binding verified (`sqlite_version` 3.53.4). |
| T2 | done | `035d103` | `pnpm test` -> 5 files, 13 tests passed | `node dist/main.js status` -> `remote: 147.17 (2026-09-26 04:02:10)`; `node dist/main.js status --json` -> `{"remote":{"version":"147.17","updatedAt":"2026-09-26 04:02:10"}}` | Real API called exactly once per command, well under the 20 req/s limit. `configureOutput().writeOut` is typed optional by commander; added a small `writeOut` helper with optional chaining to satisfy strict TS. |
| T3 | done | `520fd9d` | `pnpm test` -> 8 files, 25 tests passed | `YUGI_CLI_HOME=$(mktemp -d) node dist/main.js status --json` -> `{"remote":{"version":"147.17","updatedAt":"2026-09-26 04:02:10"},"local":null,"state":"not-synced"}` | sqlite-vec smoke test green (`vec_version()` starts with `v`). `@types/better-sqlite3@9.6.0` lacks `allowExtension` in its `Options` type though the installed better-sqlite3@13 supports it at runtime; declared a local `DatabaseOptionsWithExtensions` extension instead of `any`. |
| T4 | done | `af8e094` | `pnpm check` -> lint/typecheck/test all green (8 files, 25 tests) | Every documented command executed once: `pnpm install`, `pnpm dev -- status`, `pnpm build`, `pnpm check`, `pnpm lint`, `pnpm format`, `pnpm typecheck`, `pnpm test`, `node dist/main.js --version`, `--help`, `status`, `status --json` — all matched the README. `test:watch` verified statically (maps to `vitest` watch mode; not run interactively in this sandbox). | Documentation-only task; no source behavior changed, so no RED/GREEN cycle applies. Cleaned up `~/.yugi-cli/cards.db` created on the host by runtime verification (expected default-path behavior, not a bug). Hash corrected in T5 (was recorded as the pre-amend `7f027fd`). |
| T5 | done | `70c75d2` | `pnpm check` -> lint/typecheck/test all green (9 files, 38 tests) | `H=$(mktemp -d); YUGI_CLI_HOME=$H node dist/main.js --help/--version` -> exit 0 both, `ls $H` shows no `cards.db`; `YUGI_CLI_HOME=$H node dist/main.js status --json` (single real API call) -> `{"remote":{"version":"147.17","updatedAt":"2026-09-26 04:02:10"},"local":null,"state":"not-synced"}`, `cards.db` now exists; `P=$(mktemp -d); chmod 500 $P; YUGI_CLI_HOME=$P/home node dist/main.js status` -> one line `EACCES: permission denied, mkdir '.../home'` on stderr, exit 1, no stack frames | RED evidence: `TypeError: createDatabaseHandle is not a function` (before the handle existed); `TypeError: this.db.prepare is not a function` (`SqliteCardRepository` still took a raw `Database` when a `DatabaseHandle` was passed in); `AssertionError: expected TypeError: fetch failed to be an instance of CatalogSourceError` (network failures were unwrapped before finding 5's fix). All 7 findings closed: (1)(3) lazy `DatabaseHandle` + `Container.close()`; (2) `run()` maps `CommanderError`→its exit code and any other error to one `yugi-cli: <message>` stderr line, never a stack; (4) added the missing non-JSON-body and `status --json` error-path tests (both already behaved correctly — pure coverage gaps, no code change needed for those two); (5) `YgoprodeckCatalogSource.fetchVersion()` now wraps a rejecting `fetchFn` in `CatalogSourceError`; (6) `database.test.ts`/`sqlite-card-repository.test.ts` now `rmSync` their temp dirs in `afterEach`; (7) T4 hash corrected above (hash was recorded as the pre-amend `3afff0e`; corrected here per the same self-reference limitation noted below). |
| T6 | done | `7b9e344` | `git status --short` clean (nothing to commit) | n/a — trivial `.gitignore` addition | `.atl/` (gentle-ai skill registry cache, untracked local metadata) no longer shows in `git status`. |

Running authored line count (excluding pnpm-lock.yaml): 186 (T1) + 402 (T2) + 355 (T3) + 238 (T4) + 500 (T5) + 11 (T6) = 1692 as summed per commit (doc-evidence amends double-count churn). Cumulative reconciliation: `git diff --stat ee2d833..7b9e344 -- . ':!pnpm-lock.yaml'` → 1513 insertions, 11 deletions, 33 files = **1524 authored lines**, the accurate net total.

Known limitation: this table cannot record a task's own final commit hash with perfect accuracy, because amending the doc to add that hash changes the commit's tree and therefore its hash again (a commit cannot self-reference its own final hash). Each row's hash is corrected by the *next* task's commit once it becomes immutable (as done above for T4 and T5). T6 is the last task in this document, so its own hash below may remain one amend stale; the true final hash is whatever `git log --oneline -1` on this branch reports.

Verification tier (RDD off): `gentle-ai review assess --base-ref main --committed-only` → risk **high** (`process_boundary` at `src/main.ts`, signal `shell_process`), 31 paths, 2252 lines. Per contract: writer self-verification + independent verifier. Parent spot check passed (`pnpm check` 8 files / 25 tests; `status --json` in temp home → `local: null`, `state: not-synced`; no `~/.yugi-cli` leak; no AI attribution in commits; layer import rules hold). Independent verifier verdict: **fail** (2 blockers, 3 majors, 2 minors, 2 notes) → correction task T5. T5 closes all 7 findings (see row above). Parent spot check on `7b9e344`: `pnpm check` 9 files / 38 tests green; `--help`/`--version` in a temp home create no file; unwritable `YUGI_CLI_HOME` + `status` → exactly one stderr line, exit 1, no stack frames; no `~/.yugi-cli` leak; no AI attribution. Independent re-verification of `af8e094..7b9e344`: **pass with findings** — all 7 findings genuinely closed and reproduced (handle release proven by a second sqlite handle writing the same file), no regressions; one minor doc inaccuracy (the `yugi-cli:` prefix only applies to errors escaping commander; action-level errors print unprefixed) corrected in the final docs commit together with the T6 hash and line-count reconciliation.

## Next step

Feature complete: T1–T6 implemented, tested, verified, and committed on
`feat/bootstrap-typescript-cli` (head after this docs commit; task commits
`a9c549f`, `035d103`, `520fd9d`, `af8e094`, `70c75d2`, `7b9e344`). RDD is
disabled for this repository, so no native review ran; the high-tier
verification path (writer self-verification + independent verifier, two
rounds) is recorded above. Delivery (merge into `main`, push, PR, chain
strategy) is the user's decision under ordinary repository policy.

Next feature document: catalog sync (feature 1 in the roadmap): `SyncCatalog`
use case, `Card` domain model from the verified API shape, `cards` table +
FTS5 index, incremental sync keyed on `checkDBVer`, then search primitives,
`question` hybrid retrieval, and the MCP server.
