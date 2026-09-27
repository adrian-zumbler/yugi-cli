# Feature: catalog-sync

Locator: `odd/tasks/catalog-sync.md` (Engram mirror topic: `odd/catalog-sync/tasks`)

## Objective

`yugi-cli sync` mirrors the complete YGOPRODeck card catalog into the local SQLite database as typed `Card` rows, skips the download when the local catalog is already at the remote version, and `yugi-cli status` reports the local card count. This is the data foundation for search primitives, `question` hybrid retrieval, and the MCP server (next features).

## Problem and why

- Every later feature needs the full card set locally: the API asks consumers to store data locally and rate-limits at 20 req/s with a 1-hour ban.
- Deck analysis needs typed, filterable card attributes (type, frame, level, attribute, race, archetype, link markers, pendulum scale, formats, banlist), not a raw JSON blob.
- Feature 1 in the user's words: "tener esa información de manera local" so that `question` queries can run against it. Search and `question` are the next feature document; this one delivers the mirror.

## Verified facts (2026-09-26, full catalog downloaded once to the session scratchpad)

- `GET https://db.ygoprodeck.com/api/v7/cardinfo.php?misc=yes` → HTTP 200, 24,917,337 bytes, 2.55 s, `{ "data": Card[] }` with 14,586 cards. One request returns everything; pagination is unnecessary.
- Fields present on all cards: `id` (int), `name`, `type` (29 values, e.g. `Effect Monster`, `Spell Card`, `Trap Card`, `Link Monster`, `Skill Card`, `Token`), `humanReadableCardType`, `frameType` (17 values: `effect`, `spell`, `trap`, `normal`, `xyz`, `fusion`, `synchro`, `link`, `effect_pendulum`, `ritual`, `skill`, `token`, `normal_pendulum`, `fusion_pendulum`, `xyz_pendulum`, `synchro_pendulum`, `ritual_pendulum`), `desc` (max 1006 chars, avg 314), `race` (monster types, spell/trap subtypes such as `Continuous`/`Quick-Play`/`Field`/`Equip`/`Counter`/`Ritual`, and Skill-card characters), `ygoprodeck_url`, `card_images` (list; `[0].image_url`, `image_url_small`, `image_url_cropped`), `card_prices` (list), `misc_info` (list with exactly one object).
- Monster-only fields (9,377 cards): `typeline` (string[]), `atk` (int, 1 null), `def` (int, 475 null: links), `level` (int, 367 null), `attribute` (`DARK`/`EARTH`/`LIGHT`/`WATER`/`WIND`/`FIRE`/`DIVINE`, 1 null). `archetype` on 8,828 cards. Link monsters (474): `linkval` (int), `linkmarkers` (string[] such as `Left`, `Bottom-Right`). Pendulum monsters: `scale` (390), `pend_desc` + `monster_desc` (374).
- `banlist_info` on 323 cards: optional `ban_tcg`, `ban_ocg`, `ban_goat`, values `Forbidden` | `Limited` | `Semi-Limited`.
- `misc_info[0]`: `formats` (string[] from `TCG`, `OCG`, `Master Duel`, `Duel Links`, `Speed Duel`, `Common Charity`, `Edison`, `GOAT`, `OCG GOAT`), `tcg_date`/`ocg_date` (`YYYY-MM-DD`, optional), `konami_id` (14,366), `has_effect` (0/1), `md_rarity` (13,865), `staple` (64), `beta_name`/`beta_id`/`treated_as`/`question_atk`/`question_def`, `views`/`viewsweek`/`upvotes`/`downvotes`.
- `card_sets` present on 14,102 cards (bulk of the payload). Not needed for deck analysis.
- Version check: `checkDBVer.php` → `[{"database_version":"147.17","last_update":"2026-09-26 04:02:10"}]` (bootstrap feature already stores it in `meta`).

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Download strategy | One `cardinfo.php?misc=yes` request, `response.json()`, parse in memory | 25 MB / 2.5 s; pagination adds requests and rate-limit exposure for nothing |
| Refresh strategy | Full replace inside one SQLite transaction; skip when stored version equals remote unless `--force` | Correct and simple; 14.6k prepared inserts take well under a second with better-sqlite3; version is written in the same transaction so a failed sync leaves the previous catalog intact |
| Version race | Version is read before the download and stored as the catalog version | If the remote bumps between the two calls, the next `sync` simply re-downloads |
| Persisted fields | Typed `Card` (below); arrays stored as JSON text; booleans as 0/1 | Filterable attributes for deck analysis; no `card_sets`, `card_prices`, views/votes, beta fields |
| Images | Store `card_images[0].image_url` only, never download binaries | URL is enough for agents and future UI |
| Domain value types | `type`, `frameType`, `race`, `attribute`, banlist values stay `string` (nullable where the API is nullable) | Tolerant to new API values; known values are exported as constants for future filters, not enforced by the parser |
| Anti-corruption | `parseCatalogCard(dto)` in the ygoprodeck adapter maps DTO → `Card`, throws `CatalogSourceError` naming the card id on missing required fields | API drift fails loudly with context instead of storing garbage |
| Fixtures | `src/adapters/ygoprodeck/fixtures/catalog-sample.json`: raw API objects for ~8 representative cards selected from the real download | Parser and sync tests exercise real shapes; no network in tests |
| FTS5 / vectors | Not in this feature | Added by the search feature with the behavior that needs them (migration v3 can rebuild an index from `cards`) |
| Progress | `SyncCatalog.execute({ force, onProgress })` emits `checking` / `downloading` / `storing`; CLI text mode writes them to stderr; `--json` writes only the final result to stdout | Keeps stdout machine-readable |
| Branch | `feat/catalog-sync` created from `feat/bootstrap-typescript-cli` head `8692fbc` | Bootstrap is not merged yet; merge/PR remain the user's decision |

## Scope

In scope:
- `Card` domain model and YGOPRODeck parser with fixtures.
- Schema v2 `cards` table; `CardRepository.replaceAll` / `countCards`.
- `CardCatalogSource.fetchCatalog`, `SyncCatalog` use case, `yugi-cli sync [--force] [--json]`.
- `status` shows the local card count (`local.cardCount`).
- README and AGENTS.md updates with each user-visible change.

Out of scope (next features): FTS5 index and search primitives, embeddings/sqlite-vec vectors, `question`, MCP server, `card_sets`/prices, image downloads, incremental diffs.

## Constraints

- Strict TDD: RED observed before implementation, GREEN, REFACTOR; vertical slices. Behavior-first tests: fakes for ports, injected `fetch`, real SQLite in temp dirs (cleaned in `afterEach`), CLI through `buildProgram`/`run()`.
- Artifacts in English, neutral register. Conventional Commits, no AI attribution lines. Never shrink diffs cosmetically.
- No network in tests. Runtime verification may call the real API: at most one full `sync` per task that needs it (2 requests: `checkDBVer` + `cardinfo`). Always `YUGI_CLI_HOME=$(mktemp -d)`.
- Relative imports use `.js` extensions. Layer rules from AGENTS.md hold: `domain` imports nothing; `application` imports only `domain`; adapters import `application`/`domain`; only `composition` imports concrete adapters.
- ~400 authored changed lines per task is a planning heuristic, never a cap or a reason to rework.

## TDD configuration

- Mode: **on** (strict). Source: user global `CLAUDE.md` ("Strict TDD Mode: enabled").
- Runner: `pnpm test` (`vitest run`). Focused: `pnpm vitest run <path>`.

## Delivery strategy

- Strategy: `ask-on-risk` (default). Forecast: ~1,200 authored changed lines (fixture included, lockfile excluded) > 400 budget.
- Slices if pull requests are opened: one per task commit (T1–T4, each ≤ ~450). Chain strategy (`stacked-to-main` vs `feature-branch-chain`) still pending the user's decision, deferred to PR time as in the bootstrap feature. Commits stay linear on `feat/catalog-sync`.
- Running authored line count: 3184 (`git diff --stat 8692fbc..9501642 -- . ':!pnpm-lock.yaml'` → 29 files, 3101 insertions, 83 deletions; 1,104 of them are the raw fixture JSON). If pull requests are opened, slice by task commits; chain strategy still pending the user's decision.

## Design contract

### Domain (`src/domain/card.ts`)

```ts
export interface Card {
  id: number;
  name: string;
  type: string;                 // API `type`, e.g. "Effect Monster"
  frameType: string;            // API `frameType`, e.g. "effect"
  humanReadableType: string;    // API `humanReadableCardType`
  description: string;          // API `desc`
  race: string;
  archetype: string | null;
  attribute: string | null;
  level: number | null;
  atk: number | null;
  def: number | null;
  linkValue: number | null;     // API `linkval`
  linkMarkers: string[];        // API `linkmarkers`, [] when absent
  pendulumScale: number | null; // API `scale`
  pendulumDescription: string | null; // API `pend_desc`
  monsterDescription: string | null;  // API `monster_desc`
  typeline: string[];           // [] when absent
  formats: string[];            // misc_info[0].formats, [] when absent
  banlist: { tcg: string | null; ocg: string | null; goat: string | null };
  konamiId: number | null;
  tcgDate: string | null;       // YYYY-MM-DD
  ocgDate: string | null;
  hasEffect: boolean;           // misc_info[0].has_effect === 1
  mdRarity: string | null;
  staple: boolean;              // misc_info[0].staple === 1 (absent → false)
  imageUrl: string | null;      // card_images[0].image_url
  ygoprodeckUrl: string;
}
```

Also export `CARD_ATTRIBUTES`, `BAN_STATUSES`, `CARD_FORMATS` as readonly string arrays (documentation of known values, not enforced).

### Ports (`src/application/ports`)

- `CardCatalogSource`: existing `fetchVersion()` plus `fetchCatalog(): Promise<Card[]>`.
- `CardRepository`: existing `getStoredVersion()` plus `replaceAll(cards: Card[], version: CatalogVersion): Promise<void>` (atomic) and `countCards(): Promise<number>`.

### Use cases (`src/application/use-cases`)

- `SyncCatalog.execute({ force = false, onProgress? }: { force?: boolean; onProgress?: (stage: 'checking' | 'downloading' | 'storing') => void })` → `{ status: 'synced' | 'skipped'; version: CatalogVersion; cardCount: number; durationMs: number }`. Skip when `!force` and stored version equals remote. On sync: `fetchCatalog()`, `replaceAll(cards, remoteVersion)`, `cardCount = cards.length`. Duration measured with an injectable `now: () => number` (default `Date.now`) so tests are deterministic.
- `GetCatalogStatus` result becomes `{ remote: CatalogVersion; local: { version: CatalogVersion; cardCount: number } | null; state }`.

### Adapters

- `src/adapters/ygoprodeck/parse-catalog-card.ts`: `parseCatalogCard(dto: unknown): Card`. Required: `id` (number), `name`, `type`, `frameType`, `humanReadableCardType`, `desc`, `race`, `ygoprodeck_url` (strings). Everything else optional with the defaults above. Ignore unknown fields. Throws `CatalogSourceError` with the card id (or index when id is missing) on a required-field violation.
- `YgoprodeckCatalogSource.fetchCatalog()`: GET `${baseUrl}/cardinfo.php?misc=yes`, same User-Agent, `CatalogSourceError` on non-2xx, invalid JSON, or `data` not an array; maps each element with `parseCatalogCard`.
- `src/adapters/sqlite/schema.ts` migration v2:

```sql
CREATE TABLE cards (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  frame_type TEXT NOT NULL,
  human_readable_type TEXT NOT NULL,
  description TEXT NOT NULL,
  race TEXT NOT NULL,
  archetype TEXT,
  attribute TEXT,
  level INTEGER,
  atk INTEGER,
  def INTEGER,
  link_value INTEGER,
  link_markers TEXT NOT NULL,        -- JSON array
  pendulum_scale INTEGER,
  pendulum_description TEXT,
  monster_description TEXT,
  typeline TEXT NOT NULL,            -- JSON array
  formats TEXT NOT NULL,             -- JSON array
  ban_tcg TEXT,
  ban_ocg TEXT,
  ban_goat TEXT,
  konami_id INTEGER,
  tcg_date TEXT,
  ocg_date TEXT,
  has_effect INTEGER NOT NULL,       -- 0/1
  md_rarity TEXT,
  staple INTEGER NOT NULL,           -- 0/1
  image_url TEXT,
  ygoprodeck_url TEXT NOT NULL
);
```

  No secondary indexes yet (the search feature adds what its queries need).
- `SqliteCardRepository.replaceAll`: one `db.transaction(...)`: `DELETE FROM cards`, prepared `INSERT`, upsert `meta.catalog_version` / `meta.catalog_updated_at`. `countCards`: `SELECT COUNT(*)`.
- CLI `src/adapters/cli/commands/sync.ts`: `sync [--force] [--json]`. Text: progress lines on stderr (`Checking catalog version...`, `Downloading catalog 147.17...`, `Storing cards...`), final line on stdout `Catalog 147.17 (2026-09-26 04:02:10): synced 14586 cards in 3.2s` or `Catalog 147.17 (2026-09-26 04:02:10): already up to date (14586 cards). Use --force to re-download.` `--json`: `{"status":"synced","version":{"version":"147.17","updatedAt":"2026-09-26 04:02:10"},"cardCount":14586,"durationMs":3200}` on stdout only. Errors: same contract as `status` (one line on stderr, exit 1, empty stdout).
- CLI `status` text: `local: 147.17 (2026-09-26 04:02:10), 14586 cards` or `local: not synced`; JSON `local: {"version":{...},"cardCount":14586}` or `null`.
- `src/composition/container.ts`: expose `syncCatalog`.

## Tasks

Route legend: `inline` = parent edits directly; `delegated` = one bounded writer (Agent, model sonnet).

- [x] **T1** `feat(domain): add Card model and YGOPRODeck card parser` — `src/domain/card.ts`, `src/adapters/ygoprodeck/parse-catalog-card.ts`, fixture `src/adapters/ygoprodeck/fixtures/catalog-sample.json` built from the scratchpad download with a representative set: one Link monster (`linkval`/`linkmarkers`, `def`/`level` null), one Pendulum Effect monster (`scale`, `pend_desc`, `monster_desc`), one Normal monster, one Effect monster with `archetype` and `banlist_info`, one Spell (`race` `Ritual`), one Trap, one Skill Card, one Token. Tests: each fixture card maps to the expected `Card` (assert a handful of fields per card, nulls and `[]` defaults), unknown fields ignored, missing required field throws `CatalogSourceError` naming the id.
  - Route: delegated (writer trigger: 2+ non-trivial files).
  - Checks: `pnpm check`.
- [x] **T2** `feat(sync): persist the catalog in SQLite` — migration v2 `cards`, `CardRepository.replaceAll`/`countCards`, `SqliteCardRepository` implementation. Tests (real SQLite in temp dir): `countCards()` is 0 on a fresh database; `replaceAll` stores cards and the version so `getStoredVersion()` and `countCards()` reflect it; a second `replaceAll` replaces rather than appends; every `Card` field round-trips (store the parsed fixture cards, read them back with a query in the test, compare); a failure mid-transaction leaves the previous catalog and version intact (simulate by inserting a duplicate id in the batch and asserting the old rows/version remain).
  - Route: delegated (same writer).
  - Checks: `pnpm check`; migration v2 applies on top of an existing v1 database (test).
- [x] **T3** `feat(sync): add the sync command` — `fetchCatalog()` on the port and adapter (tests with injected fetch serving the fixture: success, non-2xx, invalid body, `data` not an array), `SyncCatalog` use case (tests with fakes: skipped when versions match, synced otherwise, `force` re-downloads, progress stages in order, `durationMs` from injected clock), CLI `sync` command (text and `--json`, stderr progress, error path), container wiring, `run()` test for `sync --json` with injected fetch serving the fixture into a temp home. README: `sync` command, what is stored, storage size, refresh policy. AGENTS.md: fixture policy and migration rule (never edit a shipped migration; add a new version).
  - Route: delegated (same writer).
  - Checks: `pnpm check`; runtime with the real API, once: `H=$(mktemp -d); YUGI_CLI_HOME=$H node dist/main.js sync --json` → `status: synced`, `cardCount: 14586`; then `YUGI_CLI_HOME=$H node dist/main.js sync` → already up to date (one extra `checkDBVer` request only); `ls -la $H/cards.db` size recorded.
  - Note: T3 is expected to exceed the ~400-line heuristic because the use case, adapter, CLI, and docs are one behavior; do not split artificially.
- [x] **T4** `feat(status): show the local card count` — `GetCatalogStatus` returns `local: { version, cardCount } | null`; `status` text/JSON updated; README updated. Tests updated at use-case and CLI level.
  - Route: delegated (same writer).
  - Checks: `pnpm check`; runtime on the T3 temp home (no new download): `YUGI_CLI_HOME=$H node dist/main.js status --json` → `state: up-to-date`, `local.cardCount: 14586` (one `checkDBVer` request).

## Acceptance criteria

- `pnpm check` passes on the branch head.
- `yugi-cli sync --json` on a fresh home stores 14,586 cards (count may drift upward with new releases; assert ≥ 14,000 in runtime checks) and reports `synced`; a second run reports `skipped`; `--force` re-downloads.
- `yugi-cli status --json` after sync reports `state: up-to-date` and the card count.
- A failed download or storage error leaves the previous catalog and version untouched.
- Parser test coverage includes every card family in the fixture and the required-field error.
- Layer import rules hold; each task closed by one Conventional Commit with tests and docs; hashes recorded below.

## Progress and evidence

| Task | Status | Commit | Tests (command → result) | Runtime (command → result) | Notes |
|---|---|---|---|---|---|
| T1 | done | `7ecf71c` | `pnpm check` -> 11 files, 52 tests passed | n/a (no runtime check for T1) | Fixture built from the scratchpad `catalog.json` download: 8 cards (Link, Pendulum Effect, Normal, Effect+archetype+banlist, Ritual Spell, Trap, Skill, Token), raw and unchanged including `card_sets`/`card_prices`. `parseCatalogCard(dto, index?)`: index is an optional second parameter (not in the original design snippet) so the id can be named when present and the array index named when `id` itself is missing/invalid. Authored changed lines: 1776 (`git show --stat 7ecf71c`), of which 1104 is the fixture JSON and 207 is this document. |
| T2 | done | `6821ed4` | `pnpm check` -> 11 files, 58 tests passed | n/a (no runtime check for T2) | Migration v2 adds the `cards` table exactly per the SQL contract. `replaceAll`/`countCards` added to `CardRepository`; existing bootstrap-era fakes in `program.test.ts`/`status.test.ts`/`get-catalog-status.test.ts` updated with stub implementations to satisfy the widened interface (no behavior change there). `database.test.ts`'s schema-version assertion updated from 1 to 2 since a fresh database now runs both migrations. Round-trip test reads rows back with a raw SQL query and the newly exported `cardRowToCard` helper. Rollback test forces a duplicate primary key inside the batch and asserts the prior catalog/version survive (SQLite's own transaction atomicity, not custom rollback code). Deviation from strict per-behavior TDD: `replaceAll` and `countCards` were both added to the port and implemented together (the `implements CardRepository` clause on the class requires every port method to compile), so only `countCards` had a dedicated RED (`repository.countCards is not a function`) before implementation; `replaceAll`'s test scenarios were added afterward and passed immediately since the implementation already existed. Authored changed lines: 367 (`git show --stat 6821ed4`). |
| T3 | done | `733badb` | `pnpm check` -> 13 files, 78 tests passed | `pnpm build` OK; `H=$(mktemp -d); time YUGI_CLI_HOME=$H node dist/main.js sync --json` -> `{"status":"synced","version":{"version":"147.17","updatedAt":"2026-09-26 04:02:10"},"cardCount":14586,"durationMs":1125}` (1.18s wall, one real `checkDBVer.php` + one real `cardinfo.php?misc=yes` call); `YUGI_CLI_HOME=$H node dist/main.js sync` -> stdout `Catalog 147.17 (2026-09-26 04:02:10): already up to date (14586 cards). Use --force to re-download.`, stderr `Checking catalog version...` (verified separately with `2>/dev/null` / `1>/dev/null`); `ls -la $H/cards.db` -> 11,952,128 bytes (~11.4 MB) | Extracted `CatalogSourceError` into its own `catalog-source-error.ts` module to avoid a circular import between `ygoprodeck-catalog-source.ts` (which now calls `parseCatalogCard`) and `parse-catalog-card.ts` (which throws `CatalogSourceError`); re-exported from `ygoprodeck-catalog-source.ts` for backward compatibility. `SyncCatalog`'s `onProgress` callback additionally passes the resolved `CatalogVersion` as an optional second argument (not in the original design snippet) so the CLI can print "Downloading catalog `<version>`..."; the documented single-argument type still satisfies existing callers since TypeScript allows a callback declared with fewer parameters. Widening `CardCatalogSource`/`CardRepository` (adding `fetchCatalog`/already-added `replaceAll`+`countCards`) required updating pre-existing bootstrap-era fakes in `program.test.ts`, `status.test.ts`, `get-catalog-status.test.ts` to add `fetchCatalog`. `run.test.ts` got one new integration test (`sync --json` with a URL-routing fake fetch serving the fixture) verifying `cards.db` is created and populated end to end. Authored changed lines: 943 (`git show --stat 733badb`), exceeding the ~400 heuristic as anticipated (adapter + use case + CLI + docs are one behavior). |
| T4 | done | `1caac7b` | `pnpm check` -> 13 files, 80 tests passed | reused the T3 temp home (`$H`, no new download): `YUGI_CLI_HOME=$H node dist/main.js status --json` -> `{"remote":{"version":"147.17","updatedAt":"2026-09-26 04:02:10"},"local":{"version":{"version":"147.17","updatedAt":"2026-09-26 04:02:10"},"cardCount":14586},"state":"up-to-date"}`; `YUGI_CLI_HOME=$H node dist/main.js status` -> `remote: 147.17 (...)`, `local: 147.17 (...), 14586 cards`, `state: up-to-date`; `$H` removed afterward (`ls $H` -> No such file or directory) and `~/.yugi-cli` confirmed never created (`ls ~/.yugi-cli` -> No such file or directory) | `GetCatalogStatus` only calls `repository.countCards()` when a stored version exists (test asserts zero calls when never synced), avoiding an unnecessary query on the `not-synced` path. |

Running authored line count (excluding pnpm-lock.yaml): 1776 (T1) + 367 (T2) + 943 (T3) + 130 (T4) = 3216 as summed per commit (doc-evidence amends double-count churn). Cumulative reconciliation: `git diff --stat 8692fbc..HEAD -- . ':!pnpm-lock.yaml'` -> 3101 insertions, 83 deletions, 29 files = **3184 authored lines**, the accurate net total.

Verification tier (RDD off): `gentle-ai review assess --base-ref 8692fbc --committed-only` → risk **medium** (`executable_change` at `AGENTS.md`), 29 paths, 3184 lines, `review_due_reason: slice_budget_reached`. Per contract for medium with a default-effort sonnet writer: writer self-verification + parent spot check, no independent verifier. Parent spot check on `9501642`: `pnpm check` → Biome 38 files clean, tsc clean, vitest 13 files / 80 tests; real `sync --json` into a temp home → `synced`, 14,586 cards, 0.95 s wall; second `sync` → already up to date with one `checkDBVer` call; `status --json` → `up-to-date`, `local.cardCount` 14586; `cards.db` 11,952,128 bytes, `PRAGMA user_version` 2; direct SQL: frame_type distribution matches the catalog analysis (effect 5982, spell 2892, trap 2087, normal 685, xyz 592), link markers JSON and null def/level round-trip for id 4731783, banlist values present, pendulum scale/description for id 15308295, `has_effect` 13816, meta version stored; layer import rules hold; no dependency changes; no AI attribution; no `~/.yugi-cli` leak. Parent code read of `parse-catalog-card.ts` and `sync-catalog.ts`: no findings. Writer-disclosed TDD deviation: T2 `replaceAll` tests were written after its implementation because the widened port forced both methods to compile together; `countCards` had its RED.

## Next step

Feature complete: T1–T4 implemented, tested, verified, and committed on
`feat/catalog-sync` (task commits `7ecf71c`, `6821ed4`, `733badb`, `1caac7b`;
docs `9501642` and this closing commit). Delivery (merge, push, PR, chain
strategy) is the user's decision under ordinary repository policy; the branch
stacks on `feat/bootstrap-typescript-cli`, which is also unmerged.

Next feature document: search primitives and `question`: migration v3 with an
FTS5 index over `cards` (name, description, pendulum description, archetype,
race, type) rebuilt from existing rows, structured filters (type, frame,
level, attribute, race, archetype, format, banlist), `search` command, then
embeddings (multilingual model via @huggingface/transformers, sqlite-vec
table) and `question` hybrid retrieval with RRF, then the MCP server adapter.
