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
        │                                    SearchCards, GetCard       │
        └──────────────┬────────────────────────────────────────────┘
                        │ depends only on
                        ▼
        ┌───────────────────────────────────────────────────────────┐
        │                          domain                             │
        │              CatalogVersion, Card, SearchQuery               │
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
- `yugi-cli search [terms...]` — full-text search (FTS5, BM25-ranked) over
  card text combined with structured filters, all matching with AND
  semantics. Positional `terms` become full-text query terms matched against
  name, description, archetype, race, and type (name and archetype hits rank
  above incidental description hits). Options:
  - `--name <text>` — restrict full-text matching to the name column only.
  - `--type`, `--frame`, `--race`, `--attribute <value>` (repeatable) — any
    of these exact `Card` field values.
  - `--archetype <name>` — exact archetype, case-insensitive.
  - `--level`, `--atk`, `--def`, `--link`, `--scale <range>` — numeric
    ranges: `n` (exact), `min-max`, `min-` (open-ended minimum), or `-max`
    (open-ended maximum), e.g. `--level 8-`, `--atk 3000-`, `--link 4`.
  - `--format <name>` — play format is included in the card's formats.
  - `--ban-tcg`, `--ban-ocg <status>` — exact banlist status (`Forbidden`,
    `Limited`, `Semi-Limited`).
  - `--effect` / `--no-effect` — only cards with, or without, an effect.
  - `--limit <n>` (1..200, default 20), `--offset <n>` (default 0).
  - `--json` — structured output.

  Query text is always safe: user terms are quoted before reaching SQLite's
  FTS5 engine, so stray `AND`/`OR`/`NOT` keywords or stray quotes never raise
  a syntax error — they are matched as literal text instead. A trailing `*`
  on a bare term is a prefix query (`drag*` matches `Dragon`).

  Ordinary shell quoting is enough to search for a phrase: any positional
  argument containing whitespace (`"ritual monster"` in
  `search "ritual monster" hand`) is kept together as one phrase, matching
  only that exact word order — `search "ritual monster" hand` and
  `search "monster ritual" hand` are different queries. The same applies to
  `--name` (`--name "nekroz of"` is one phrase, not two AND terms). A
  single-word argument such as `nekr*` is never treated as a phrase, so a
  trailing `*` prefix still works.

  Text output is one line per card:
  ```
  <id>  <name> — <type> · <race>[ · <attribute>][ · Level n][ · LINK-n][ · Scale n][ · ATK n[ / DEF n]]
  ```
  followed by `Showing <offset+1>-<offset+count> of <total>`, or
  `No cards match.` when nothing matched. `--json` prints
  `{"total":N,"offset":N,"count":N,"cards":[...]}` with full `Card` objects.

  Example — the user's target query, "cards that can search a Level 8 Ritual
  Monster to the hand":
  ```
  yugi-cli search "ritual monster" hand --type "Spell Card"
  ```
  matches Ritual searchers such as Preparation of Rites and Nekroz
  Kaleidoscope. Other examples:
  ```
  yugi-cli search --name nekroz --json
  yugi-cli search --type "Link Monster" --attribute DARK --link 4
  yugi-cli search --format "Master Duel" --ban-tcg Forbidden
  yugi-cli search --level 8- --atk 3000- --type "Normal Monster"
  ```
  An empty catalog (never synced) is an error, not an empty result: run
  `yugi-cli sync` first.
- `yugi-cli card <id|name>` — show one card in full. A numeric identifier
  looks it up by id; anything else looks it up by exact, case-insensitive
  name. Text output: name and id, type/frame/race/attribute, level/link
  value/pendulum scale, ATK/DEF, archetype, formats, banlist, TCG/OCG
  release dates, Master Duel rarity, and image URL (only the fields the
  card actually has), then the full description on its own paragraph.
  `--json` prints the full `Card` object. Not found is an error: exit `1`
  with a message naming the identifier (use `search --name` to find the
  exact name first).
  ```
  yugi-cli card 4731783
  yugi-cli card "Nekroz Kaleidoscope" --json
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

- **Semantic search** — embeddings and `sqlite-vec` vectors over local card
  text, complementing the FTS5 `search` command above.
- **`yugi-cli question "..."`** — hybrid retrieval (FTS5 + vector search)
  answering natural-language questions about the catalog.
- **MCP server** — expose the same use cases to AI agents (Claude Code,
  Codex, ...) over the Model Context Protocol.
