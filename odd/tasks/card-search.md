# Feature: card-search

Locator: `odd/tasks/card-search.md` (Engram mirror topic: `odd/card-search/tasks`)

## Objective

Deterministic search primitives over the local catalog: `yugi-cli search` combines full-text search (FTS5, BM25) over card text with structured filters (type, frame, race, attribute, archetype, level/ATK/DEF/link/scale ranges, format, banlist), and `yugi-cli card <id|name>` shows one card in full. Both support `--json`. These are the tools the `question` command and the MCP server will compose later.

## Problem and why

- The user's target query, "cards that can search a Level 8 Ritual Monster to the hand", is answerable today with text terms (`ritual monster`, `hand`, `"Level 8"`) once card text is indexed; embeddings come later for fuzzier phrasing.
- Agents need precise, composable primitives with structured output rather than one opaque "ask" command. Structured filters give exact answers where embeddings are weak (numbers, types).

## Verified facts (2026-09-26, bundled SQLite 3.53.4 via better-sqlite3)

- FTS5 is available with `tokenize='porter unicode61 remove_diacritics 2'` (stemming verified: `summoning` matches `Summon`).
- `bm25(cards_fts, w1, w2, ...)` column weights work; `{name} : "term"` column filters work; `"multi word"` phrases work.
- Unsanitized input such as `AND OR "` raises `fts5: syntax error near "AND"`: every user term must be emitted as a quoted FTS string.
- `json_each(c.formats)` works for "formats contains X" filters (JSON1 is built in).
- Pendulum cards' `desc` already contains both the Pendulum Effect and Monster Effect text, so indexing `description` covers them.
- External-content FTS tables are refreshed with `INSERT INTO cards_fts(cards_fts) VALUES('rebuild')`; `replaceAll` is the only writer, so a rebuild inside its transaction keeps the index consistent without triggers.

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Index | Migration v3: `cards_fts` FTS5 external-content table over `cards` columns `name`, `description`, `archetype`, `race`, `type`; rebuilt at migration time and at the end of every `replaceAll` transaction | One writer, no triggers, index always consistent with the catalog |
| Ranking | `bm25(cards_fts, 10.0, 1.0, 5.0, 2.0, 2.0)` (name, description, archetype, race, type), then name | Name and archetype hits outrank incidental description hits |
| Query language | User terms are tokenized (quoted phrases kept), each emitted as a quoted FTS string; trailing `*` on a term becomes a prefix query; all terms must match (implicit AND); `--name` restricts to the `name` column with `{name} : (...)` | Safe by construction; enough expressiveness for agents |
| Ordering without text | `name COLLATE NOCASE, id` | Deterministic pages |
| Validation | `limit` 1..200 (default 20), `offset` ≥ 0, ranges `min ≤ max`; empty catalog is an error, not an empty page | Agents get actionable failures |
| `card` lookup | Numeric argument → `findById`; otherwise exact case-insensitive name; not found → exit 1 with a hint to use `search --name` | Deterministic; no fuzzy magic in a lookup primitive |
| Output | Text: one line per card plus a `Showing a-b of N` footer; `--json`: `{ total, offset, count, cards: Card[] }` with full `Card` objects | Full objects are what agents need; text stays scannable |
| Not in scope | Embeddings, `question`, MCP, secondary B-tree indexes | 14.6k rows scan in milliseconds; add indexes only if measured |
| Branch | `feat/card-search` from `feat/catalog-sync` head `7b41607` | Previous features are still unmerged; delivery is the user's decision |

## Scope

In scope: migration v3 + rebuild in `replaceAll`; `SearchQuery`/`SearchResult` domain types; `CardRepository.search`/`findById`/`findByName`; FTS match builder and SQL builder in the sqlite adapter; `SearchCards` and `GetCard` use cases; `search` and `card` commands with `--json`; README/AGENTS updates.

Out of scope (next features): embeddings + sqlite-vec vectors and `question` hybrid retrieval (feature 3), MCP server (feature 4), fuzzy name matching, deck files.

## Constraints

- Strict TDD, behavior-first tests (fakes for ports, real SQLite in temp dirs seeded through `replaceAll` with the parsed fixture, CLI through `buildProgram`/`run()`), no network in tests.
- Artifacts in English; Conventional Commits; no AI attribution; never shrink diffs cosmetically; ~400 lines per task is a heuristic only.
- All SQL is parameterized; user input never lands in SQL or FTS syntax unquoted.
- Layer rules from AGENTS.md hold. No new dependencies.
- Runtime verification: one real `sync` into a temp home (2 requests), then local-only commands. Always `YUGI_CLI_HOME=$(mktemp -d)`.

## TDD configuration

- Mode: **on** (strict). Source: user global `CLAUDE.md`. Runner: `pnpm test` (`vitest run`); focused `pnpm vitest run <path>`.

## Delivery strategy

- `ask-on-risk`. Forecast: ~1,500 authored changed lines > 400. Slices if PRs are opened: one per task commit. Chain strategy pending the user's decision, deferred to PR time. Commits linear on `feat/card-search`.
- Running authored line count (excluding pnpm-lock.yaml): per-commit sum 2597 (doc-evidence amends double-count churn); cumulative `git diff --stat 7b41607..c4d9c6b -- . ':!pnpm-lock.yaml'` → 32 files, 2574 insertions, 5 deletions = **2579 authored lines** net, well over the 400-per-task heuristic as forecast (T2/T3 bundle port + adapter + use case + CLI + docs as one behavior each).

## Design contract

### Domain (`src/domain/search-query.ts`)

```ts
export interface NumericRange { min?: number; max?: number }

export interface SearchQuery {
  text?: string;          // full-text terms and "phrases"; all must match
  name?: string;          // full-text restricted to the name column
  type?: string[];        // any of, exact Card.type
  frameType?: string[];   // any of
  race?: string[];        // any of
  attribute?: string[];   // any of
  archetype?: string;     // exact, case-insensitive
  level?: NumericRange;
  atk?: NumericRange;
  def?: NumericRange;
  linkValue?: NumericRange;
  pendulumScale?: NumericRange;
  format?: string;        // Card.formats includes
  banTcg?: string;        // exact: Forbidden | Limited | Semi-Limited
  banOcg?: string;
  hasEffect?: boolean;
  limit: number;          // 1..200
  offset: number;         // >= 0
}

export interface SearchResult { total: number; cards: Card[] }
```

### Ports (`src/application/ports/card-repository.ts`)

Add `search(query: SearchQuery): Promise<SearchResult>`, `findById(id: number): Promise<Card | null>`, `findByName(name: string): Promise<Card | null>` (exact, case-insensitive).

### Use cases

- `SearchCards.execute(input: Partial<SearchQuery>)`: defaults `limit 20`, `offset 0`; validation → `InvalidSearchQueryError` (message names the field); `countCards() === 0` → `CatalogEmptyError` (`Catalog is empty. Run "yugi-cli sync" first.`); returns `SearchResult`.
- `GetCard.execute({ id } | { name })`: returns `Card`; `CardNotFoundError` when absent. The CLI decides id vs name (`/^\d+$/`).

### Adapters

- `src/adapters/sqlite/fts-match.ts`: `buildFtsMatch(input: string, column?: 'name'): string | null`. Tokenize on whitespace, keep `"..."` phrases; drop empty tokens; each token/phrase → `"..."` with inner `"` doubled; trailing `*` on a bare term → `"term"*`; join with spaces; when `column` is given wrap as `{name} : (…)`; return `null` when nothing usable remains. Pure function, unit-tested including the crash cases (`AND OR "`, `*`, `NOT`, unbalanced quotes).
- `src/adapters/sqlite/search-sql.ts`: builds `{ sql, params }` for the count and page statements from a `SearchQuery` and an optional match expression. With text/name: `FROM cards_fts f JOIN cards c ON c.id = f.rowid WHERE cards_fts MATCH ? …` ordered by `bm25(cards_fts, 10.0, 1.0, 5.0, 2.0, 2.0), c.name COLLATE NOCASE, c.id`; without: `FROM cards c WHERE … ORDER BY c.name COLLATE NOCASE, c.id`. Filters: `IN (?,…)` for arrays, `>= ? / <= ?` for ranges, `c.archetype = ? COLLATE NOCASE`, `EXISTS (SELECT 1 FROM json_each(c.formats) WHERE value = ?)`, `c.ban_tcg = ?`, `c.has_effect = ?`. `LIMIT ? OFFSET ?`.
- `schema.ts` migration v3: `CREATE VIRTUAL TABLE cards_fts USING fts5(name, description, archetype, race, type, content='cards', content_rowid='id', tokenize='porter unicode61 remove_diacritics 2'); INSERT INTO cards_fts(cards_fts) VALUES('rebuild');`. `SqliteCardRepository.replaceAll` runs the same rebuild statement as the last step of its transaction.
- CLI `src/adapters/cli/commands/search.ts`: `search [terms...]` with options `--name <text>`, repeatable `--type`, `--frame`, `--race`, `--attribute`; `--archetype <name>`; `--level`, `--atk`, `--def`, `--link`, `--scale` accepting `n`, `min-max`, `min-`, `-max` (pure `parseRange` helper, unit-tested; invalid → exit 1); `--format <name>`; `--ban-tcg`, `--ban-ocg`; `--effect` / `--no-effect`; `--limit`, `--offset`; `--json`. Text line: `<id>  <name> — <type> · <race>[ · <attribute>][ · Level n][ · LINK-n][ · Scale n][ · ATK n[ / DEF n]]`; footer `Showing <offset+1>-<offset+count> of <total>` or `No cards match.`; JSON `{ "total", "offset", "count", "cards" }`. Errors follow the existing contract (one stderr line, exit 1, empty stdout).
- CLI `src/adapters/cli/commands/card.ts`: `card <id|name> [--json]`. Text: name, id, type/frame, race, attribute, level/link/scale, ATK/DEF, archetype, formats, banlist, dates, rarity, image URL, then the description on its own paragraph. JSON: the `Card`.
- `composition/container.ts`: expose `searchCards`, `getCard`.

## Tasks

Route legend: `inline` = parent edits directly; `delegated` = one bounded writer (Agent, model sonnet).

- [x] **T1** `feat(search): index card text with FTS5` — migration v3, rebuild at the end of `replaceAll`, `fts-match.ts` builder with unit tests. Tests: a v2 database with existing rows upgraded to v3 has them indexed (query `cards_fts` directly in the test); after `replaceAll`, a description word matches; after a second `replaceAll` with different cards the old ones no longer match; `buildFtsMatch` behaviors (phrases, prefix, quoting, column restriction, null on empty, crash-safe inputs verified by actually running the produced expression against the FTS table).
  - Route: delegated (writer trigger: 2+ non-trivial files).
  - Checks: `pnpm check`.
- [x] **T2** `feat(search): search cards by text and filters` — `search-query.ts`, port methods, `search-sql.ts`, `SqliteCardRepository.search`/`findById`/`findByName`, `SearchCards` use case with errors. Repository tests seeded with the fixture through `replaceAll`: description match (`ritual summon` → Nekroz Kaleidoscope), `name` restriction, name outranks description for the same term, each filter kind at least once (type array, level range incl. open-ended, attribute, archetype case-insensitive, format via JSON, ban status, hasEffect), `total` vs page with `limit`/`offset`, ordering by name without text, `findById`/`findByName` hit and miss. Use-case tests with a fake: defaults applied, validation messages, empty catalog error passes through without querying.
  - Route: delegated (same writer).
  - Checks: `pnpm check`.
- [x] **T3** `feat(search): add the search command` — `parseRange` + tests, `search` command wired end to end, container, `run()` integration test (sync the fixture through an injected fetch into a temp home, then `search ritual --json` returns Nekroz Kaleidoscope and `search --type "Link Monster" --json` returns the Link card), README (`search` usage, query syntax, examples including the Level 8 Ritual searcher query), AGENTS.md (search primitives contract).
  - Route: delegated (same writer).
  - Checks: `pnpm check`; runtime: `H=$(mktemp -d); YUGI_CLI_HOME=$H node dist/main.js sync` (the one real download; record wall time, it now includes the FTS rebuild), then local only: `search ritual monster hand --level` is not valid (level filters the card itself) so run `search "ritual monster" hand --type "Spell Card" --limit 10` and `search --name nekroz --json | head -c 400`, `search --type "Link Monster" --attribute DARK --link 4 --limit 5`, `search --format "Master Duel" --ban-tcg Forbidden --limit 5`, `search --level 8- --atk 3000- --type "Normal Monster"`; record outputs.
- [x] **T4** `feat(card): show a single card by id or name` — `GetCard` use case, `card` command, container, tests (use case hit/miss, CLI text/JSON/not-found), README. Runtime on the same temp home: `card 4731783`, `card "Nekroz Kaleidoscope" --json | head -c 300`, `card "no such card"` → exit 1.
  - Route: delegated (same writer).
  - Checks: `pnpm check`; then `rm -rf $H` and confirm `~/.yugi-cli` absent.
- [x] **T5** `fix(search): keep multi-word arguments as phrases` — reopened by the parent spot check. Defect: `search.ts` joins argv terms with spaces, so a shell-quoted phrase (`search "ritual monster" hand`) or an agent-supplied term containing whitespace is re-tokenized into bare AND terms; phrases only work with double-escaped quotes. Verified: `search "ritual monster" "to your hand" --type "Spell Card"` returned 121 results led by generic Ritual Spells. Fix: in the CLI, every `terms` element containing whitespace becomes a quoted phrase in the query text (inner double quotes removed first, since FTS ignores punctuation and the tokenizer does not support escaped quotes); elements without whitespace pass through unchanged (so `nekr*` prefix and pre-quoted `'"a b"'` keep working, the latter left as is); `--name` values containing whitespace are treated as one phrase the same way. Tests at CLI level assert the exact `text`/`name` the fake use case receives; `run()` integration test for a phrase query; README query-syntax section updated (shell quoting is enough; note the `--name` phrase rule).
  - Route: delegated (same writer).
  - Checks: `pnpm check`; runtime on a fresh real sync: `search "ritual monster" "to your hand" --type "Spell Card" --limit 10` and `search "Level 8" "ritual monster" hand --limit 10` (record totals and top results; Preparation of Rites expected near the top of the first), `search --name "nekroz of" --limit 3`, `search nekr* --limit 3`.

## Acceptance criteria

- `pnpm check` green on the branch head.
- After a real sync, `search "ritual monster" hand --type "Spell Card"` lists Ritual searchers such as Preparation of Rites and Nekroz Kaleidoscope; `search --name nekroz --json` returns only cards whose name contains Nekroz; filters combine with AND semantics; `--json` is valid JSON with `total`, `offset`, `count`, `cards`.
- Malicious or malformed FTS input never produces a syntax error (tested).
- `card` resolves by id and by exact name, exit 1 when not found.
- Empty catalog → exit 1 with the sync hint.
- Layer rules hold; one Conventional Commit per task with tests and docs; hashes recorded below.

## Progress and evidence

| Task | Status | Commit | Tests (command → result) | Runtime (command → result) | Notes |
|---|---|---|---|---|---|
| T1 | done | `69c9405` | `pnpm check` -> 14 files, 99 tests passed | n/a (no runtime check for T1) | Migration v3 adds `cards_fts` exactly per the SQL contract, rebuilt at migration time and at the end of `replaceAll`'s transaction. `fts-match.ts`'s `buildFtsMatch` unit-tested including crash cases (`AND OR "`, lone `*`, lone `NOT`, unbalanced opening quote, bare `:`) verified by actually running the produced expression with `MATCH` against a real in-memory FTS5 table, not just inspecting the string. Pre-existing `user_version` assertions in `database.test.ts` and the v1-on-v2 migration test in `sqlite-card-repository.test.ts` updated from 2 to 3 (mechanical consequence of adding migration v3, no other behavior change). Added a v2-to-v3 upgrade test seeding a real row before the migration runs and asserting it is indexed by the rebuild. Authored changed lines: 448 (`git show --stat 69c9405`). |
| T2 | done | `76704b7` | `pnpm check` -> 15 files, 120 tests passed | n/a (no runtime check for T2) | `search-query.ts`, widened `CardRepository` (`search`/`findById`/`findByName`), `search-sql.ts` builder, `SqliteCardRepository` implementation, `SearchCards` use case with `InvalidSearchQueryError`/`CatalogEmptyError`. Repository tests seeded through `replaceAll` with the parsed fixture cover: description match, `--name` restriction, name-outranks-description ranking (`gear` -> Ancient Gear Token before Ancient Fusion), type array filter, level range (exact and open-ended), attribute array filter, case-insensitive archetype, JSON `formats` filter, TCG banlist filter, `hasEffect` filter, name ordering with pagination, total-vs-page-size, `findById`/`findByName` hit and miss. Deviation from strict per-behavior TDD (same pattern as catalog-sync T2): widening `CardRepository` with 3 new methods at once forced pre-existing fakes in `program.test.ts`, `status.test.ts`, `sync.test.ts`, `get-catalog-status.test.ts`, `sync-catalog.test.ts` to add stub `search`/`findById`/`findByName` implementations to keep compiling; only the first scenario (`"ritual summon"` description match) had a dedicated RED before the port/implementation existed, all 11 remaining repository scenarios plus the 7 `SearchCards` use-case scenarios were added after and passed on the first run (no further implementation changes were needed for those). Authored changed lines: 770 (`git show --stat 76704b7`). |
| T3 | done | `895e358` | `pnpm check` -> 17 files, 139 tests passed | `pnpm build` OK; `H=$(mktemp -d); time YUGI_CLI_HOME=$H node dist/main.js sync` -> `Catalog 147.17 (2026-09-26 04:02:10): synced 14586 cards in 1.1s` (1.156s wall, one real `checkDBVer.php` + one real `cardinfo.php?misc=yes` call, now including the FTS rebuild); `search "ritual monster" hand --type "Spell Card" --limit 10` -> 10 Ritual-race/Normal-race Spell cards, footer `Showing 1-10 of 135` (Preparation of Rites id 96729612 and Nekroz Kaleidoscope id 51124303 both present in the 135, confirmed with `--limit 200`, though not in the top 10 — the query's implicit AND of "ritual"/"monster"/"hand" matches broadly since race=Ritual + description text alone satisfy all three terms for many Ritual Spells; acceptance criteria only requires them to be listed, not top-ranked); `search --name nekroz --json \| head -c 400` -> `{"total":24,"offset":0,"count":20,"cards":[{"id":53180020,"name":"Exa, Enforcer of the Nekroz",...` (all names contain "Nekroz"); `search --type "Link Monster" --attribute DARK --link 4 --limit 5` -> 5 DARK LINK-4 cards, `Showing 1-5 of 20`; `search --format "Master Duel" --ban-tcg Forbidden --limit 5` -> 5 Forbidden cards, `Showing 1-5 of 120`; `search --level 8- --atk 3000- --type "Normal Monster"` -> exactly `89631139  Blue-Eyes White Dragon — Normal Monster · Dragon · LIGHT · Level 8 · ATK 3000 / DEF 2500`, `Showing 1-1 of 1`; `search 'AND OR "'` -> exit 0, no `fts5: syntax error`, matched cards whose text literally contains "and"/"or" (e.g. "Fish and Kicks"), `Showing 1-20 of 3441`; `YUGI_CLI_HOME=$(mktemp -d) node dist/main.js search dragon` -> stdout empty, stderr `Catalog is empty. Run "yugi-cli sync" first.`, exit 1 | `parse-range.ts` (pure, unit-tested per the exact 4 forms plus 4 error cases), `search` command wired end to end (repeatable `--type`/`--frame`/`--race`/`--attribute`, `--level`/`--atk`/`--def`/`--link`/`--scale` ranges via `parseRange`, `--effect`/`--no-effect`, `--limit`/`--offset`, `--json`), container + program wiring, one `run()` integration test syncing the fixture then searching by text and by type. README: `search` command usage, query syntax, safety guarantee, and the Level 8 Ritual searcher example; AGENTS.md: new "Search primitives" section (FTS rebuild discipline, safe-quoting rule, `search-sql.ts` filter contract). Pre-existing CLI/program test fakes (`status.test.ts`, `sync.test.ts`, `program.test.ts`) updated with a `searchCards` stub/instance to satisfy the widened `BuildProgramDeps`. Authored changed lines: 705 code+tests (`git diff --cached --stat` before the doc update). |
| T4 | done | `11d0c73` | `pnpm check` -> 19 files, 148 tests passed | reused the T3 temp home (`$H`, no new download): `card 4731783` -> full text card for A Bao A Qu, the Lightless Shadow (Link Monster, DARK, LINK-4, ATK 2800, Formats TCG/OCG/Master Duel, Released TCG 2025-01-23/OCG 2024-10-26, Rarity Ultra Rare, Image URL, then the description paragraph), matching the fixture exactly; `card "Nekroz Kaleidoscope" --json \| head -c 300` -> `{"id":51124303,"name":"Nekroz Kaleidoscope","type":"Spell Card",...}`; `card "no such card"` -> stdout empty, stderr `Card not found: no such card`, exit 1; `$H` removed afterward (`ls $H` -> No such file or directory) and `~/.yugi-cli` confirmed never created (`ls ~/.yugi-cli` -> No such file or directory) | `GetCard` use case (`{id}` \| `{name}` input, `CardNotFoundError`), `card <identifier> [--json]` command (numeric identifier -> `findById`, otherwise -> `findByName`), container + program wiring. Text formatter omits every optional line group (level/link/scale, ATK/DEF, archetype, formats, banlist, dates, rarity, image) when the card has none of that field, verified with both a fully-populated card and a minimal one. README: `card` command usage and examples; AGENTS.md: `GetCard`/`CardNotFoundError` added to the search-primitives contract. All new test scenarios (use case hit/miss by id and name, CLI text/JSON/not-found/minimal-card) had a dedicated RED before implementation existed (single new port surface, no widening this time). Authored changed lines: 496 code+tests+docs (`git diff --cached --stat` before this doc update). |
| T5 | done | `46a736a` | `pnpm check` -> 20 files, 158 tests passed | `H=$(mktemp -d); YUGI_CLI_HOME=$H node dist/main.js sync` -> `synced 14586 cards in 0.7s`; `search "ritual monster" "to your hand" --type "Spell Card" --limit 10` -> `Showing 1-10 of 28` with **Preparation of Rites (96729612) now ranked #1** (previously 121 results with generic Ritual Spells on top); `search "Level 8" "ritual monster" hand --limit 10` -> `No cards match.` (a real, narrow AND-of-phrases result, not a bug: no card's text has the literal adjacent phrase "Level 8" together with the literal phrase "ritual monster" and the bare word "hand"); `search --name "nekroz of" --limit 3` -> 3 cards, all named "Nekroz of ...", `Showing 1-3 of 11`; `search 'nekr*' --limit 3` -> prefix search still works (`Showing 1-3 of 25`; the shell's own glob expansion rejected an unquoted `nekr*` argument on the command line — a zsh artifact unrelated to the CLI, resolved by quoting as any shell requires for a literal `*`); `search 'AND OR "'; echo exit=$?` -> exit 0, 488 results, no `fts5: syntax error` (the whole quoted argv element becomes one phrase term since it doesn't start with `"`, then buildFtsMatch treats the now-explicitly-quoted string as a phrase literal); `$H` removed afterward, `~/.yugi-cli` confirmed absent | Added `src/adapters/cli/phrase-argument.ts`'s pure `phraseArgument` (single word or already-quoted -> unchanged; otherwise strip inner `"` and wrap in `"..."`), unit-tested (5 cases: single word, multi-word, already-quoted, inner-quote-stripping, single-word-with-embedded-quote). Wired into `search.ts`'s `buildQuery` for both `terms` and `--name`. `fts-match.ts`/`search-sql.ts` untouched, as scoped (the fix is CLI-argument shaping only). New CLI-level tests assert the exact `text`/`name` the fake use case receives for 4 scenarios (multi-word terms, multi-word `--name`, single-word unchanged incl. `nekr*` prefix, inner-quote stripping); one new `run()` integration test proves phrase word order matters (`"Ritual Summon"` finds Nekroz Kaleidoscope, `"Summon Ritual"` finds nothing). README query-syntax section updated with the shell-quoting-is-enough rule and the `--name` phrase rule; no prior escaped-quote advice existed to remove. Every new scenario had a dedicated RED (`phrase-argument.test.ts` failed on "Cannot find module" before the file existed; the 3 new `search.test.ts` phrase assertions failed with the old joined-and-unwrapped text before `search.ts` was patched) before its implementation. Authored changed lines: 154 code+tests+README (`git diff --cached --stat` before this doc update; excludes this row's own edit). |

Verification tier (RDD off): `gentle-ai review assess --base-ref 7b41607 --committed-only` → risk **medium** (`executable_change` at `AGENTS.md`), 30 paths, 2425 lines at `fee8b04`, `review_due_reason: slice_budget_reached`. Per contract for medium with a default-effort sonnet writer: writer self-verification + parent spot check, no independent verifier. Writer self-verification: `pnpm check` green at each commit, real `sync` once per task that needed it (T3, T5), runtime commands per task produced the expected output, layer rules respected, no new dependencies, no AI attribution, `~/.yugi-cli` never created. Parent spot check round 1 (`fee8b04`): `pnpm check` 19 files / 148 tests; real sync with FTS rebuild 1.07 s; injection-style inputs (`'; DROP TABLE cards; --`, `--archetype "x' OR 1=1 --"`, `AND OR "`) harmless; limit/range validation exit 1 with clear messages; `card` by id and by name; `cards_fts` 14,586 rows at `user_version` 3; SQL builder interpolates only internal column constants, user values only through parameters; finding: argv phrases lost by `terms.join(' ')` → T5. Parent spot check round 2 (`c4d9c6b`): `pnpm check` 20 files / 158 tests; real sync 1.1 s; `search "ritual monster" "to your hand" --type "Spell Card"` → 28 results, Preparation of Rites #1, Pre-Preparation of Rites #5 (was 121 generic Ritual Spells); `search "Level 8" ritual hand` → 4 results incl. Nekroz of Valkyrus; phrase order honored (`"Ritual Summon"` 323 vs `"Summon Ritual"` 6); `--name "nekroz of"` → 11; `nekr*` → 25; no `~/.yugi-cli` leak. Writer-disclosed TDD deviation: T2 widened the port with three methods at once, so only the first repository scenario had a dedicated RED.

## Next step

Feature complete: T1–T5 implemented, tested, verified, and committed on
`feat/card-search` (task commits `69c9405`, `76704b7`, `895e358`, `11d0c73`,
`46a736a`; docs `fee8b04`, `c4d9c6b`, and this closing commit). T5 fixed a
phrase-handling defect found by the parent spot check. Delivery (merge, push,
PR, chain strategy) is the user's decision; the branch stacks on
`feat/catalog-sync` and `feat/bootstrap-typescript-cli`, both unmerged.

Next feature document (feature 3): `question` hybrid retrieval. Embeddings of
card text with a multilingual model through @huggingface/transformers (ONNX,
local, no API key), stored in a sqlite-vec `vec0` table built by a separate
`index` step (model download + ~14.6k embeddings), vector kNN fused with the
FTS5 results via reciprocal rank fusion, optional structured filters, `--json`.
FTS5 stays the precision anchor for numbers and card types; vectors add
paraphrase and cross-language tolerance (Spanish questions over English text).
Feature 4: MCP server adapter exposing search, card, status, sync, question.
