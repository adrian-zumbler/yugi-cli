# yugi-cli

A TypeScript CLI to analyze Yu-Gi-Oh! decks.

`yugi-cli` mirrors the [YGOPRODeck](https://db.ygoprodeck.com/api-guide/) card
catalog locally and answers questions about it, starting from the command
line and, later, from AI agents through MCP.

## Architecture

The codebase follows a hexagonal (ports and adapters) layout. Dependencies
only point inward:

```
                         ┌─────────────────────────────────┐
                         │           composition           │
                         │ (container.ts, run.ts, main.ts) │
                         └──────────────┬──────────────────┘
                                         │ wires concrete adapters
                                         ▼
        ┌───────────────────────────────────────────────────────────┐
        │                          adapters                          │
        │  cli/          ygoprodeck/          sqlite/       config/  │
        │  (commander)   (HTTP catalog        (better-       (env    │
        │                 source)             sqlite3 +      paths) │
        │                                     sqlite-vec)            │
        └──────────────┬────────────────────────────────────────────┘
                        │ implements ports, calls use cases
                        ▼
        ┌───────────────────────────────────────────────────────────┐
        │                       application                          │
        │   ports/ (interfaces)            use-cases/ (orchestration) │
        │   CardCatalogSource               GetCatalogStatus          │
        │   CardRepository                  SyncCatalog                │
        └──────────────┬────────────────────────────────────────────┘
                        │ depends only on
                        ▼
        ┌───────────────────────────────────────────────────────────┐
        │                          domain                             │
        │                    CatalogVersion, Card                     │
        └───────────────────────────────────────────────────────────┘
```

Layer rules:

- `domain` imports nothing from `application` or `adapters`. Plain value
  objects and domain logic only.
- `application` imports only `domain`. It defines ports (interfaces) that
  adapters implement, and use cases that orchestrate ports to produce a
  result.
- `adapters` import `application` and `domain`. Each adapter implements one or
  more ports (e.g. `YgoprodeckCatalogSource implements CardCatalogSource`) or
  exposes use cases to the outside world (e.g. the `cli` adapter).
- Only `composition/container.ts` and `composition/run.ts` import concrete
  adapter classes and wire them together. No other layer knows which adapter
  implementation is in use. `main.ts` only calls `run()`.

This means the core (`domain` + `application`) has zero framework
dependencies and is fully testable with in-memory fakes; the CLI and a future
MCP server are two adapters over the same use cases.

## Commands

- `yugi-cli --version` — print the installed version.
- `yugi-cli --help` — list available commands.
- `yugi-cli status` — report the remote YGOPRODeck catalog version and
  compare it with the local SQLite copy. Prints:
  ```
  remote: <version> (<updatedAt>)
  local: not synced                          # or: local: <version> (<updatedAt>), <n> cards
  state: not-synced                          # or: up-to-date | outdated
  ```
- `yugi-cli status --json` — same result as structured JSON:
  ```json
  {"remote":{"version":"...","updatedAt":"..."},"local":null,"state":"not-synced"}
  ```
  or, once the catalog has been synced:
  ```json
  {"remote":{"version":"...","updatedAt":"..."},"local":{"version":{"version":"...","updatedAt":"..."},"cardCount":14586},"state":"up-to-date"}
  ```
- `yugi-cli sync [--force]` — mirrors the complete YGOPRODeck card catalog
  (~14.6k cards, one `cardinfo.php?misc=yes` request) into the local SQLite
  database. Skips the download when the local catalog is already at the
  remote version; pass `--force` to re-download anyway. Progress
  (`Checking catalog version...`, `Downloading catalog <version>...`,
  `Storing cards...`) is written to stderr; the result line goes to stdout:
  ```
  Catalog <version> (<updatedAt>): synced <n> cards in <duration>s
  ```
  or, when skipped:
  ```
  Catalog <version> (<updatedAt>): already up to date (<n> cards). Use --force to re-download.
  ```
- `yugi-cli sync --json` — same result as structured JSON on stdout only (no
  progress lines in JSON mode):
  ```json
  {"status":"synced","version":{"version":"...","updatedAt":"..."},"cardCount":14586,"durationMs":3200}
  ```

Every command supports `--json` for agent-friendly output. Commands exit `0`
on success and `1` on any other error, with a single message line printed to
stderr and no stack trace. `composition/run.ts` owns this process boundary:
it builds the container, runs the command, maps commander's own exit codes
(`--help`, `--version`, usage errors) through unchanged, lets command actions
report their own failures as one unprefixed message line on stderr with exit
code `1`, turns any error that escapes commander into one `yugi-cli:
<message>` line with exit code `1`, and always closes the database handle
afterwards. `main.ts` only calls
`run()` and sets `process.exitCode`; it never calls `process.exit()`.

The local database lives at `~/.yugi-cli/cards.db`, overridable with the
`YUGI_CLI_HOME` environment variable (the database path becomes
`$YUGI_CLI_HOME/cards.db`). It is opened lazily, only when a command actually
needs it — `--version` and `--help` never touch the filesystem.

### What `sync` stores

`sync` stores one row per card in the `cards` table: id, name, type,
frame type, description, race, archetype, monster stats (attribute, level,
ATK/DEF), Link/Pendulum fields, typeline, banlist status (TCG/OCG/GOAT),
play formats, Konami id, TCG/OCG release dates, and the card image URL (never
the image itself). `card_sets` (print/rarity history) and `card_prices`
(market prices) are intentionally not persisted — they change constantly and
are not needed for deck analysis; fetch them live from the API if needed
later. A full sync replaces the entire table in one transaction, so a failed
download or write leaves the previous catalog and version untouched. The
resulting database file is on the order of 10-15 MB for the full catalog.

`sync` compares the stored catalog version against `checkDBVer.php` (the
same check `status` uses) and skips the ~25 MB download when they already
match; `--force` re-downloads regardless.

## Development

Requirements: Node >= 22, pnpm 10 (`packageManager` pinned in `package.json`).

```
pnpm install
pnpm dev -- status       # run from source with tsx
pnpm build               # compile to dist/
pnpm check                # lint + typecheck + test
```

Individual checks:

```
pnpm lint        # biome check .
pnpm format       # biome format --write .
pnpm typecheck    # tsc --noEmit
pnpm test         # vitest run
pnpm test:watch   # vitest (watch mode)
```

### TDD cycle

This project follows strict test-driven development:

1. **RED** — write one test for one behavior and run it to see it fail.
2. **GREEN** — write the minimal code to make that test pass.
3. **REFACTOR** — clean up while the test stays green.

Tests are colocated as `src/**/*.test.ts` and exercise public interfaces
only: use cases through their ports with in-memory fakes, the HTTP adapter
with an injected `fetch`, the SQLite adapter against a real database in a
temporary directory, and the CLI through `buildProgram(deps)` with output
captured via commander's `configureOutput()` and `exitOverride()`. No network
calls happen in tests, and no internal collaborators are mocked.

### Commits

One [Conventional Commit](https://www.conventionalcommits.org/) per unit of
work, with tests and docs included. No AI attribution lines. Run `pnpm check`
before every commit.

## Roadmap

- **Search primitives** — full-text search over card text with SQLite FTS5,
  and semantic search with `sqlite-vec` over local embeddings.
- **`yugi-cli question "..."`** — hybrid retrieval (FTS5 + vector search)
  answering natural-language questions about the catalog.
- **MCP server** — expose the same use cases to AI agents (Claude Code,
  Codex, ...) over the Model Context Protocol.
