# Feature: combo-path-search

Locator: `odd/tasks/combo-path-search.md` (Engram mirror topic: `odd/combo-path-search/tasks`)

Status: **implemented, T1–T8 done** (2026-10-21; feature complete, delivery pending the user's PR decision; started 2026-09-27 on branch `feat/combo-path-search`, stacked on `feat/mcp-server` head `f0399ba`; handoff commit `8b0e2dc`).

## Objective

Deterministic tooling that answers "what interacts with this card, and how do I get from card A to card B" over the local catalog: an `interactions` primitive (Stage A) that derives property- and text-based interaction queries for one card and returns grouped hits with evidence, then an enabler graph and bounded path search (Stage B) with format legality and confidence, both exposed to agents through MCP.

## Problem and why

- The motivating case (fully verified, see below): `Diabellstar the Black Witch` → `Dark Magician of Destruction` is a **property-based** connection (DARK, Spellcaster, Level 6 or higher, "you control", "as material", "during the turn a Spell Card or effect is activated"). Name/archetype search (`search diabellstar`, 9 hits) never surfaces it; property-derived phrase queries surface exactly it. The agent missed the user's better line because exploration was name-bounded.
- The existing primitives (`search` phrases through `buildFtsMatch`, structured filters, `card`) are sufficient. What is missing is a deterministic tool that derives the right queries from a card's properties and text, keeps the evidence, and a path search over the resulting enabler graph.
- The user chose the graph/path-search direction (option 3) over a single `interactions` primitive or documentation-only.

## Verified facts

Catalog 147.17 (14,586 cards), FTS phrase counts, all terms must match:

| Pattern | Cards |
|---|---|
| "from your Deck to your hand" | 1,512 |
| "add 1" + "from your Deck" | 1,643 |
| "Special Summon 1" + "from your Deck" | 966 |
| "Special Summon 1" + "from your hand" | 1,161 |
| "from your Extra Deck" | 784 |
| "as material" | 537 |
| "you control" + "as material" | 294 |
| "you control" + "Level 6 or higher" | 7 |
| "Fusion Summon" / "Synchro Summon" / "Xyz Summon" / "Link Summon" / "Ritual Summon" | 568 / 404 / 351 / 304 / 323 |
| "Tribute 1" / "banish 1" | 614 / 574 |
| "Spell Card or effect is activated" | 4 |
| "monsters with the same Type" | 34 (13 Link monsters) |
| Link monsters with "2 monsters" | 126 |
| "or higher" / "or lower" | 499 / 799 |

- Card text is English only, consistent PSCT wording. Card names inside text are always double-quoted (`"Dark Magician"`), archetype references too (`"Sinful Spoils" card`). Pendulum `description` contains both effects.
- Property-derived queries that each return exactly `Dark Magician of Destruction`:
  `search "DARK Spellcaster" "you control" --frame fusion`, `search "Level 6 or higher" "DARK Spellcaster"`, `search "as material" "DARK Spellcaster"`.
- The golden line (TCG-legal, verified against card texts): Diabellstar (sets `Deception of the Sinful Spoils`; activating it counts as a Spell activation) → `Dark Magician of Destruction` (banish Diabellstar as material; adds `Magician's Rod`) → Normal Summon Rod (adds `Dark Magical Curtain`) → Curtain (Special Summons `Dark Magician` from Deck) → Rod + Dark Magician (both Spellcasters) → `Cyberse Contract Witch`.
- `cards_fts` (FTS5 external content over `name`, `description`, `archetype`, `race`, `type`; unicode61, no stemming: "monster" ≠ "monsters"). `SearchQuery.text` is parsed by `buildFtsMatch` (quoted segments become phrases; everything is quoted safely). `CardRepository.search` does not validate `limit`; use cases do.
- Baseline at `8b0e2dc`: `pnpm check` green, 32 files, 283 tests.

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Branch base | `feat/combo-path-search` stacked on `feat/mcp-server` `f0399ba` (already created with the handoff) | Keeps momentum; merging the stack stays the user's delivery decision |
| Scope order | Stage A first (T1–T4: `interactions` + MCP + spec parser extension), then Stage B (T5–T7: graph + `path` + MCP). Stage A is a shippable slice on its own | Stage A is the deterministic edge generator Stage B reuses; runtime evidence from A shapes B's confidence tiers |
| Candidate + predicate | FTS phrase queries generate candidates (superset); a pure domain predicate confirms the match on the candidate's `description` and extracts the evidence sentence | FTS has no stemming and cannot check `Level N or higher` windows; the predicate keeps precision and gives evidence |
| Groups in Stage A | `mentioned_by_name`, `mentioned_by_archetype`, `enabled_by_properties` (T1); `it_searches`, `it_summons`, `it_sets` (T2). Generic Extra Deck material partners (`2 monsters`, `monsters with the same Type`) are **not** an `interactions` group (too noisy for humans); they become `material_for` edges in Stage B | Human-facing output stays precise; the graph needs the generic edges for the golden line's last step |
| Graph build | Separate `graph` command (like `index`), not a `sync` hook. **Assumption**, revisit at T4 if the user prefers automatic rebuild | Precedent: `sync` stays ~1 s; explicit rebuilds are observable |
| `treated_as` alternate names | Out of scope for this feature (142 cards, needs schema column + `sync` change); tracked as follow-up | Keeps Stage A schema-free |
| Precision sample | Evaluation set chosen by the agent from the motivating line plus staples; the user may replace it with ~50 cards from their decks later | Unblocks T4 without waiting |
| Output stance | Every result carries evidence text; `path` results are "candidate lines for human verification", never "this combo works" | No rules engine; false positives are the main risk |

## Scope

In scope: domain modules for interaction queries, evidence matching, and outgoing-effect parsing; `FindInteractions` use case; `interactions` command; MCP `card_interactions`; schema v4 `card_edges`; `graph` command and `BuildCardGraph` use case; `FindPaths` use case and `path` command; MCP `card_paths`; README and AGENTS.md sections.

Out of scope: rules engine or simulation; automatic deck building; Spanish query translation; `treated_as`; LLM-assisted annotation; npm publishing; HTTP MCP transport.

## Constraints

- Strict TDD, behavior-first, one test → red → green → refactor. Domain modules tested as pure functions; use cases with in-memory fakes of ports; SQLite adapters against a real temp database; CLI through `buildProgram(deps)` with `exitOverride()` and captured output; MCP through a real `Client` over `InMemoryTransport`.
- Real card texts in tests come from `src/adapters/ygoprodeck/fixtures/catalog-sample.json` or from new raw API samples added under the same `fixtures/` directory (unmodified API bodies). Never hand-write approximations of card text for fixtures; short inline texts are fine for unit tests of the parser as long as they use real PSCT wording.
- Layer rules from `AGENTS.md`: domain imports nothing; use cases import domain + ports; adapters import application/domain only; `composition` wires. `.js` extensions on relative imports.
- All user or card text destined for FTS goes through `SearchQuery.text` (→ `buildFtsMatch`); never interpolate into SQL.
- Reuse `CardNotFoundError` (`get-card.ts`) and `CatalogEmptyError` (`search-cards.ts`); never redefine.
- Never run the CLI against the real home during verification; use `YUGI_CLI_HOME=$(mktemp -d)`. A real `sync` into a temp home is allowed for runtime evidence (network, ~1 s).
- Artifacts in English; Conventional Commits; no AI attribution; ~400 authored changed lines per task is a heuristic only, never a reason to shrink diffs cosmetically.

## TDD configuration

- Mode: **on** (strict). Source: user global `CLAUDE.md`. Runner: `pnpm test` (`vitest run`); focused `pnpm vitest run <path>`. Full gate: `pnpm check` (biome lint + `tsc --noEmit` + vitest).

## Delivery strategy

- `ask-on-risk`. Forecast: ~2,900 authored changed lines (T1 ≈ 600, T2 ≈ 500, T3 ≈ 250, T4 ≈ 700, T5 ≈ 600, T6 ≈ 250) ≫ 400. Slices if PRs are opened: one per task commit. Chain strategy (`stacked-to-main` vs `feature-branch-chain`) pending the user's decision, deferred to PR time as in previous features. Commits linear on `feat/combo-path-search`.
- RDD: off (global), read 2026-09-27. Verification per task follows the RDD-off tier from `gentle-ai review assess`.
- Running authored line count: updated per task in the evidence table (T1: 2,117 = `git show --stat bdce0e4`, 2,116 insertions + 1 deletion).

## Design contract

### Stage A

#### `src/domain/interaction-queries.ts` (T1, pure)

```ts
export type InteractionGroup =
  | 'mentioned_by_name'
  | 'mentioned_by_archetype'
  | 'enabled_by_properties';

export interface InteractionQuery {
  group: InteractionGroup;
  /** Human-readable label, e.g. 'phrase "DARK Spellcaster"' */
  label: string;
  /** Phrases that must all appear (AND); each becomes a quoted phrase in SearchQuery.text */
  phrases: string[];
}

export function deriveInteractionQueries(card: Card): InteractionQuery[];
```

- `mentioned_by_name`: one query, phrase = the card's name.
- `mentioned_by_archetype`: one query when `archetype !== null`, phrase = the archetype.
- `enabled_by_properties` (monsters only, i.e. `attribute !== null` or `race` is a monster Type; Spells/Traps yield none): phrases
  `"<ATTRIBUTE> <Race>"`, `"<Race> monster"`, `"<Race> monsters"`, `"<ATTRIBUTE> monster"`, `"<ATTRIBUTE> monsters"`, and when `level !== null`: `"Level <N>"` (Xyz frames use `"Rank <N>"`), `"or higher"`, `"or lower"`. Frame words when applicable: `"Fusion Monster"`, `"Synchro Monster"`, `"Xyz Monster"`, `"Link Monster"`, `"Ritual Monster"`, `"Pendulum Monster"`, `"Tuner"` (from `typeline`). Generic "or higher"/"or lower" phrases are cheap candidates; the predicate below does the real filtering.

#### `src/domain/interaction-evidence.ts` (T1, pure)

```ts
export interface InteractionEvidence {
  /** The sentence of `candidate.description` that proves the interaction */
  sentence: string;
  /** Which properties of `source` the sentence references, e.g. ['DARK', 'Spellcaster', 'Level 6 or higher'] */
  matchedProperties: string[];
}

export function findInteractionEvidence(
  source: Card,
  candidate: Card,
  group: InteractionGroup,
): InteractionEvidence | null;
```

- Sentences: split `candidate.description` on sentence boundaries (`.`, `!`, `?`, `;`? no — only `.`/`!`/`?` followed by whitespace, and on line breaks `\r\n`/`\n`).
- `mentioned_by_name`: a sentence containing the exact quoted name `"<name>"` (double quotes included, case-sensitive). `candidate.id === source.id` is never a hit (self "once per turn" clauses).
- `mentioned_by_archetype`: a sentence containing the exact quoted archetype `"<archetype>"`. Excludes self.
- `enabled_by_properties`: a sentence that references at least one property of `source`: the `<ATTRIBUTE> <Race>` pair, `<Race> monster(s)`, `<ATTRIBUTE> monster(s)`, a frame word matching `frameType`/`typeline`, or a Level/Rank clause `Level N`, `Level N or higher`, `Level N or lower` (same for `Rank`) satisfied by `source.level`. Excludes self. `matchedProperties` lists every property the sentence satisfies; a sentence with a Level window that the source does **not** satisfy contributes nothing. Pick the sentence with the most matched properties.
- Not in T1: negation/opponent detection (`except`, `cannot`, `your opponent`); the sentence itself is the evidence a human or agent reads. Stage B adds confidence and caveats.

#### `src/application/use-cases/find-interactions.ts` (T1)

```ts
export interface FindInteractionsInput {
  id?: number;
  name?: string;
  limit?: number;             // hits per group, 1..200, default 20
  filters?: Partial<SearchQuery>; // structured filters applied to every query (format, frameType, ...)
}

export interface InteractionHit {
  card: Card;
  evidence: InteractionEvidence;
}

export interface InteractionGroupResult {
  group: InteractionGroup;
  queries: InteractionQuery[]; // the queries actually run, for transparency
  total: number;               // confirmed hits before `limit`
  hits: InteractionHit[];      // sorted by matchedProperties.length desc, then name asc
}

export interface FindInteractionsResult {
  card: Card;
  groups: InteractionGroupResult[];
}
```

- Deps: `{ repository: CardRepository }`. Resolves the source card like `GetCard` (exactly one of `id`/`name`, `CardNotFoundError` from `get-card.ts`); throws `CatalogEmptyError` (from `search-cards.ts`) when `countCards() === 0`; validates `limit` (`InvalidSearchQueryError`-style message, reuse the existing error class if it fits).
- For every derived query: `repository.search({ text: phrases quoted and joined, ...filters, limit: 500, offset: 0 })`, then `findInteractionEvidence` on each returned card; dedupe by card id per group keeping the evidence with the most matched properties; sort; slice to `limit`. Groups with zero queries (e.g. no archetype) still appear with `queries: []`, `total: 0`.

#### `src/adapters/cli/commands/interactions.ts` (T1)

- `interactions <identifier> [--json] [--limit <n>] + addFilterOptions` (shared `--type/--frame/--race/--attribute/--archetype/…/--format/--ban-tcg/--ban-ocg/--effect`). Identifier resolution as in `card` (numeric → id, else name).
- Text output: header `Interactions for <name> (<id>)`, then per group `== <group> (<shown>/<total>) ==`, each hit as `<name> (<id>) · <type> · <Race>[ · <ATTR>][ · Level N]` and an indented `evidence: <sentence>` line; empty groups print `(none)`. `--json` prints `FindInteractionsResult` on one line.
- Registered in `program.ts`, wired in `container.ts`; README command section.

#### `src/domain/outgoing-effects.ts` (T2, pure)

- `parseOutgoingEffects(card: Card): OutgoingEffect[]` over PSCT sentences: `add 1 <spec> from your Deck to your hand` → `search`; `Special Summon 1 <spec> from your <hand|Deck|GY|Extra Deck>` → `summon` with `from`; `Set 1 <spec> from your Deck` → `set`. `<spec>` resolves to a `TargetSpec` (exact quoted name, quoted archetype + card kind, `<ATTRIBUTE> <Race> monster`, `Level N [or higher|or lower]`, card type words) and `toSearchQuery(spec): Partial<SearchQuery> & { text?: string }`. Fixture-backed tests on Magician's Rod, Dark Magician of Destruction, Dark Magical Curtain, Deception of the Sinful Spoils, Snake-Eye Ash (raw API bodies added to `fixtures/`).
- `FindInteractions` gains groups `it_searches`, `it_summons`, `it_sets`: each parsed effect becomes a query with its own evidence sentence (the effect's sentence) and `matchedProperties` = the spec's constraints.

#### MCP `card_interactions` (T3)

- `src/adapters/mcp/server.ts` registers `card_interactions` with input shape `{ id?, name?, limit?, ...searchFiltersShape }` and an output shape mirroring `FindInteractionsResult` (compile-time drift check like `cardSchema`). Description written for agents as an exploration recipe: start from the card, read `enabled_by_properties` and `it_*` groups, follow hits with further `card_interactions` calls, verify with `get_card`. AGENTS.md documents the recipe and the candidate + predicate rule.

### Stage B (outline, refined at T4 with Stage A runtime evidence)

- Schema v4 `card_edges(src_id, dst_id, kind, evidence, confidence, PRIMARY KEY(src_id, dst_id, kind))`; edge kinds `searches`, `summons`, `sets`, `material_for`, `enables`, `mentions`; confidence by extraction path (exact name 1.0, archetype 0.9, structured spec 0.7, generic material 0.5, free mention 0.3). Built by `BuildCardGraph` from `listAll()` + the Stage A domain functions, replaced atomically per build, `meta` keys `graph_catalog_version`, `graph_edge_count`; `graph` command with coverage report (share of cards with ≥1 outgoing edge).
- `FindPaths` bounded BFS over `card_edges` with `--max-steps` (default 4), `--format`, `--min-confidence`, ranking by product of confidences then step count; `path <from> <to>` command; golden lines (a) Diabellstar → Cyberse Contract Witch via Dark Magician of Destruction, (b) via Azamina, (c) no path through a Forbidden card under `--format TCG`.
- MCP `card_paths`.

## Tasks

Route legend: `inline` = parent edits directly; `delegated` = one bounded writer (Agent, model sonnet) with the verification gate below. Trigger evidence recorded per task.

- [x] **T1** `feat(interactions): derive property queries and evidence for a card` — `interaction-queries.ts`, `interaction-evidence.ts`, `FindInteractions`, `interactions` command, wiring, README. Route: delegated (writer trigger: 6+ non-trivial files; preparation reading belongs to the writer).
- [x] **T2** `feat(interactions): parse outgoing searches, summons, and sets` — `outgoing-effects.ts`, new raw fixtures, `it_*` groups in `FindInteractions`, CLI/README update. Route: delegated.
- [x] **T3** `feat(mcp): expose card_interactions` — MCP tool + schemas, AGENTS.md recipe, README agent section. Route: delegated.
- [x] **T4** `feat(interactions): resolve mention and requirement specs` — `mentions` target specs (`card that mentions it`, `Spell/Trap that mentions "X"`), `parseRequirements(card)` for Extra Deck material lines, in-text material/cost clauses, and `you control` conditions (`action: 'material' | 'condition'`), new `it_requires` group, MCP schema enums, docs. Route: delegated. (Inserted after Stage A evidence: without these specs the golden line's DMoD → Rod and Rod → Curtain steps are `unresolved`, and the graph has no `material_for`/`enables` source.)
- [x] **T5** `feat(graph): extract card edges into SQLite` — domain `extractEdges`, `CardGraphStore` port, schema v4 `card_edges`, `SqliteCardGraphStore`, `BuildCardGraph`, `graph` command, coverage report, runtime numbers. Route: delegated.
- [x] **T6** `feat(graph): search paths between cards` — `FindPaths`, `path` command, golden-line tests. Route: delegated (writer trigger: 4 new files + program/container wiring + README/AGENTS; a prior untested 547-line draft of `find-paths.ts` was set aside and the use case rebuilt test-first).
- [x] **T7** `feat(mcp): expose card_paths and catalog_graph` — MCP tools, docs. Route: delegated (writer trigger: server/schemas/tests/smoke/README/AGENTS, 8 files).
- [x] **T8** `feat(graph): search paths through waypoints` — `FindPathsInput.via` (ordered card refs), segmented search (from → via1 → … → to, each segment its own bounded search, `maxSteps` shared), CLI `--via <card>` repeatable, MCP `card_paths.via`, golden line (a) 5-step as a runtime acceptance with `--via "Dark Magical Curtain"`, docs. Route: delegated (writer trigger: use case + test + CLI + MCP server/schemas + docs). Accepted by the user 2026-10-21 after the T6 product decision (option ii).

Acceptance criteria per task: strict TDD evidence (red → green), `pnpm check` green, one Conventional Commit with tests and docs, evidence row below. Feature acceptance: `interactions "Diabellstar the Black Witch"` lists `Dark Magician of Destruction` under `enabled_by_properties` with the "Level 6 or higher DARK Spellcaster" sentence as evidence; the three golden lines hold in T5.

## Verification gate (RDD off)

After each writer returns: `gentle-ai review assess --cwd <repo> --json` over the diff → passive: structural readback; medium: writer self-verification; high: writer self-verification + independent verifier. Parent spot check re-runs `pnpm check` before every commit.

## Progress and evidence

| Task | Commit | Tests (files/tests) | Assess tier | Verification | Authored lines (cumulative) |
|---|---|---|---|---|---|
| baseline | `8b0e2dc` | 32 / 283 | — | `pnpm check` green 2026-09-27 | 0 |
| T1 | `bdce0e4` | 36 / 330 | medium (`executable_change`); RDD off → writer self-verification + parent spot check + parent readback of the domain modules and use case; one scoped correction (level window counted once per sentence; word-bounded race/Tuner matches so `Winged Beast`, `Beast-Warrior`, `non-Tuner` never match a Beast/Warrior/Tuner source) | `pnpm check` green (parent rerun). Runtime in a temp home, catalog 147.20 (14,590 cards): `interactions "Diabellstar the Black Witch"` → `mentioned_by_name` 0, `mentioned_by_archetype` 5, `enabled_by_properties` 870; **Dark Magician of Destruction rank 1** with evidence "…by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material." and `matchedProperties` [DARK, Spellcaster, Level 6 or higher]; `--frame fusion` → 89 total, still rank 1; Advance Force (level-window-only) rank 57 after the correction; `interactions "Deception of the Sinful Spoils"` → `mentioned_by_archetype` 17 (includes Diabellstar via `Set 1 "Sinful Spoils" Spell/Trap`); unknown id → one stderr line, exit 1; wall time 0.36 s | 2,117 |
| T2 | `fc17dc7` | 37 / 382 | medium (`executable_change`); RDD off → writer self-verification + parent spot check + parent readback of `outgoing-effects.ts`; one scoped correction (bare-kind specs such as `Spell/Trap` alone go to `unresolved` instead of a fake 500-hit group; `truncated` flag on every group when a candidate query reached the 500-candidate pool) | `pnpm check` green (parent rerun). Runtime, temp home, catalog 147.20: Diabellstar → `it_sets` 12/12 (`"Sinful Spoils"` Spell/Traps, labels [Sinful Spoils, spell/trap]); Dark Magician of Destruction → `it_searches` 1/1 (`Dark Magician` by name) + `unresolved` [card that mentions it]; Magician's Rod → `unresolved` [Spell/Trap]; Dark Magical Curtain → `it_summons` 318 (DARK Spellcaster monster, `their hand or Deck`), `unresolved` [Spell/Trap that mentions "Dark Magician"]; Snake-Eye Ash → `it_searches` 53 (Level 1 FIRE monster), `it_summons` 5/5. Full-catalog parse (14,590 cards): 3,567 cards with ≥1 effect (24.4%); 1,632 search / 2,282 summon / 218 set specs; 93.0% of specs carry ≥1 structured field; top unresolved: `card`, `Field Spell`, `face-up Pendulum Monster`, `Flip monster`, `card that mentions it`, `Continuous Trap`, `Equip Spell`, `Gemini monster` | 4,096 (T2: 1,979 = 3,071 + 49 − 1,141 fixture lines) |
| T3 | `ab3c603` | 37 / 390 | medium (`executable_change` on AGENTS.md); RDD off → writer self-verification + parent spot check + parent readback of the handler, wiring, and AGENTS.md diff; no correction | `pnpm check` green (parent rerun). `pnpm build` + stdio client over `node dist/main.js mcp` in a temp home (catalog 147.20): 7 tools listed; `card_interactions({ name: 'Diabellstar the Black Witch', limit: 3, frameType: ['fusion'] })` → `enabled_by_properties` total 89, top hit Dark Magician of Destruction (59400890) with the Level 6 or higher DARK Spellcaster sentence and [DARK, Spellcaster, Level 6 or higher]; client closed cleanly, exit 0; `grep -rn "adapters/mcp" src/adapters/cli` empty | 4,759 (T3: 663) |
| T4 | `a4d227b` | 38 / 410 | medium (`executable_change` on AGENTS.md); RDD off → writer self-verification + parent spot check + parent readback of `requirement-specs.ts`; one scoped correction (attribute/race alternations `A or B`, `A, B, or C`; `TargetSpec.attribute` → array; noun-reached rule: an unquoted spec that never reaches a noun keyword is `raw`-only) | `pnpm check` green (parent rerun). Runtime, temp home, catalog 147.20: Magician's Rod → `it_searches` 29/29 (all `mentions "Dark Magician"`, Dark Magical Curtain among them); Curtain → `it_searches` 28/28; Dark Magician of Destruction → `it_searches` 62/62 (Dark Magician + every card that mentions him), `it_requires` 589 (truncated; the material line's `1 LIGHT or DARK monster` is broad), Diabellstar the Black Witch a hit with [DARK, Spellcaster, Level 6 or higher]; Cyberse Contract Witch → `it_requires` `unresolved` [monsters with the same Type, Spell]; Deception → `it_searches` 12/12 (Azamina), `unresolved` [monster]. Full catalog: outgoing specs structured 80.8% (3,339/4,132) after the noun-reached rule moved 268 wrong partial parses to unresolved; requirements: 4,107 cards with ≥1 (28.1%), 4,341 material / 1,250 condition, 61.8% structured; top unresolved: `non-Tuner monsters` 209, `or more non-Tuner monsters` 106, `card` 103, `monster` 71, `LIGHT and 1 DARK monster` 15 | 6,110 (T4: 1,351 = 1,018 + 333 tracked, + 453 new module/test, − 453 fixture re-fetch lines counted as data) |
| T5 | `2d41680` | 42 / 453 | medium (`executable_change` on AGENTS.md); RDD off → writer self-verification + parent spot check + parent readback of `card-edges.ts` and migration v4; no correction | `pnpm check` green (parent rerun). Runtime, temp home, catalog 147.20 (14,590 cards): `graph` built in 2.5 s → 235,942 edges (searches 40,838 · summons 64,167 · sets 729 · material_for 109,020 · enables 17,802 · mentions 3,386); coverage 10,789 cards (73.9%) with outgoing, 11,640 (79.8%) with incoming; skipped 1,569 broad specs, 2,929 unresolved; second run `Graph up to date`; `--force --json` identical. Spot-checked rows: Diabellstar → DMoD `material_for` 0.7 (banish sentence); DMoD → Rod `searches` 0.9; Rod → Curtain `searches` 0.9; Curtain → Dark Magician `summons` 0.7; Diabellstar → Deception `sets` 0.9; Dark Magician → Rod `mentions` 0.3. Top incoming: Cyberse Clock Dragon 966, Beast-Eyes Pendulum Dragon 754; top outgoing: Double Dai 680 | 8,197 (T5: 2,087) |
| T6 | `aa24775` | 44 / 490 | medium (`executable_change` on AGENTS.md); RDD off → writer self-verification + parent spot check + parent readback of `find-paths.ts` and the README `path` section; no correction | `pnpm check` green (parent rerun: 44 files, 490 tests). Runtime, temp home, catalog 147.37 (14,618 cards): `graph` 237,261 edges in 2.7 s; `path "Diabellstar the Black Witch" "Cyberse Contract Witch"` → 10 paths in ~1.0 s, `explored` 50,000, `truncated: true`; rank 1 is the 1-step generic Diabellstar → CCW (0.5); ranks 4–10 (0.405) are golden (b) Diabellstar →sets 0.9→ Deception of the Sinful Spoils →searches 0.9→ Azamina card →generic 0.5→ CCW (7 Azamina variants). Golden (a) 3-step (Diabellstar →material_for 0.7→ DMoD →searches 0.9→ Magician's Rod →generic 0.5→ CCW, score 0.315) appears at rank 34 with `--max-steps 5 --limit 50`, not within the default `--limit 10`. Golden (a) 5-step (via Dark Magical Curtain and Dark Magician, score 0.198) is **not** found at the default bounds (`BEAM_WIDTH` 2000 / `MAX_EXPLORED` 50,000, budget spent level by level); with scratch bounds 20,000 / 5M (3.0 s) it is rank 4,643 of 22,814, so no score-ranked top 50 can show it — recorded as an open product decision below. Golden (c) holds as a fake-graph test (zero paths when the only route crosses a TCG-Forbidden card). Unknown card → one stderr line, exit 1 | 9,672 (T6: 1,478 = 1,475 + 3) |
| T7 | `89177d5` | 44 / 504 | medium (`executable_change` on AGENTS.md); RDD off → writer self-verification + parent spot check + parent readback of `server.ts`, `card-edges.ts`, and the README MCP section; one scoped parent correction (README `card_paths` example rewritten to the observed top path instead of an illustrative one) | Parent spot check: `pnpm typecheck` clean, `pnpm test` 44 files / 504 tests green, `biome check src scripts README.md AGENTS.md package.json` clean. **Known environmental failure:** the full `pnpm check` (`biome check .`) fails only on untracked files foreign to this feature (`.claude/skills/impeccable/scripts/*.js`, `docs/index.html`; `PRODUCT.md` also appeared untracked during T7) — none committed. Writer runtime, temp home, catalog 147.37: `pnpm build` ok; `node scripts/mcp-smoke.mjs --no-index` exit 0 in 3.6 s; nine tools listed; `catalog_graph` → progress `loading`/`extracting`/`storing` (1/3..3/3), `built=true edges=237261 elapsedMs=2797`, second call `built=false elapsedMs=4`; `card_paths` Diabellstar → CCW `limit: 3` → 3 paths, `explored=50000`, `truncated=true`, top path the 1-step generic 0.5; `card_paths({ fromName: 'Nope', ... })` → `isError` `Card not found: Nope`; `grep -rn "adapters/mcp" src/adapters/cli` empty | 10,353 (T7: 681) |
| T8 | `9e6c037` | 44 / 518 | medium (`executable_change` on AGENTS.md); RDD off → writer self-verification + parent spot check + parent readback of the segmented search in `find-paths.ts`; no correction | Parent spot check: `pnpm typecheck` clean, `pnpm test` 44 files / 518 tests, `biome check src scripts README.md AGENTS.md package.json` clean (full `pnpm lint` still subject to the foreign untracked files noted in T7). Writer runtime, temp home, catalog 147.37 (237,261 edges), all runs `truncated: true` (50k explored per segment), ~0.8–1.0 s: `--via "Dark Magical Curtain" --max-steps 5` → top results are 0.284 five-step lines; golden (a) 5-step (0.198) is found but ranks ~519 of 816, outside `--limit 50`. `--via DMoD --via "Magician's Rod" --via "Dark Magical Curtain" --max-steps 5 --limit 5` → 0.198 lines through the golden prefix, tied on the penultimate card (Gagaga Sister, Summoner Monk, Dark Magician). Adding `--via "Dark Magician"` → **the golden line is the only result** (Diabellstar →material_for 0.7→ DMoD →searches 0.9→ Rod →searches 0.9→ Curtain →summons 0.7→ Dark Magician →generic 0.5→ CCW). `--via DMoD` (default 4 steps) → top 3: 0.35 DMoD → CCW, 0.35 DMoD → Dark Magician → CCW, 0.315 via Dark Magician the Magician of Black Magic. `--via Nope` → one stderr line, exit 1. `pnpm build && node scripts/mcp-smoke.mjs --no-index` ok, via call returns 3 paths | 10,891 (T8: 538 = 520 + 18) |

## Notes from T1

- Process: after the first observed RED per module, the writer added later tests in batches of 2–4 (each batch observed green before the next); recorded as a deviation from one-test-at-a-time. The correction round was strict (4 new tests observed RED first; 2 regression guards passed pre-fix and are labeled as such).
- Data: Diabellstar's own `archetype` is `"Diabellstar"`; `"Sinful Spoils"` is the archetype of `Deception of the Sinful Spoils` and of the Spell/Trap support. No card quotes her full name, which is why `mentioned_by_name` is empty for her; `search diabellstar` hits come from the token, not from a quoted mention.
- Precision: level-window-only hits (e.g. `Advance Force`) are inherent to the cheap `"or higher"`/`"or lower"` candidates and now sit at the bottom of the property ranking; Stage B should give level-only edges the lowest structured confidence.
- Frame words come from `typeline` (PSCT casing, `Xyz`), not from `card.type` (`XYZ Monster`).

## Notes from T2

- Grammar: `parseOutgoingEffects` handles `add|Special Summon|Set <count> <spec> from your|their <zones>`; compound `1 X or 1 Y` specs split into fragments; `-Type` suffixes consumed; a quoted archetype may be followed by frame words (`"Nouvelles" Ritual Monster`, `"Crystron" Tuner`). Unparsed vocabulary left as follow-up: subtype+kind compounds (`Field Spell`, `Continuous Trap`, `Equip Spell`), leading `face-up`, subtype words `Flip`/`Gemini`/`Union`/`Toon`; all fail closed into `unresolved`.
- Only name/archetype/attribute/race/level/frames count as structured constraints; `kind` alone never does. `it_*` labels include `kind` only for spell/trap/spell-trap.
- Four parser tests use short constructed sentences built from real PSCT vocabulary (`up to N`, `A or B` race alternative, `Level N or lower`, back-reference); flagged in the test file.
- Candidate pool cap (500 per query) can drop valid hits in `enabled_by_properties` for common properties (Diabellstar and Snake-Eye Ash report `truncated: true`); FTS rank keeps the most relevant candidates. Stage B must build edges from `listAll()` with the pure predicates, never through the capped search, so the graph stays complete.

## Notes from T3

- Writer batched the 8 tests in one edit and manufactured RED for two later behaviors by temporarily breaking them; recorded as a deviation from one-test-at-a-time.
- `pnpm mcp:smoke` still calls `ask_question`, so it needs a vector index; T3 verification used a throwaway stdio client instead. Consider a `--no-index` mode for the smoke script when T7 touches it.

## Stage B refinement (after Stage A evidence)

- Edge kinds stored: `searches`, `summons`, `sets` (from `parseOutgoingEffects`), `material_for` (src satisfies dst's Extra Deck material line or an in-text material/cost clause), `enables` (src satisfies a `you control` condition of dst), `mentions` (dst's text quotes src's exact name; low confidence). Direction is always "src leads to dst".
- Only STRUCTURED specs become stored edges. A generic spec (`2 monsters`, `monsters with the same Type`, a bare kind) or a broad one (more than 500 matching cards) is not materialized: `FindPaths` re-parses the target card's requirement specs at query time with the pure domain functions and tests the current card against them, so the golden line's last step (Rod or Dark Magician → Cyberse Contract Witch, "2 monsters with the same Type") is found without storing a million edges.
- Confidence: exact name 1.0; archetype 0.9; other structured spec 0.7; `mentions` 0.3. A spec's evidence is the source sentence.
- `enables` is stored only for structured `you control` conditions (e.g. `If you control a "Diabellstar" monster`). A generic activation condition such as DMoD's "during the turn a Spell Card or effect is activated" is not an edge; it stays visible as the step's evidence sentence in `path` output.
- The graph is built from `listAll()` with the pure predicates (indexes by name/archetype/attribute in memory), never through the capped `search`.
- Golden line (a) as graph steps: Diabellstar →(material_for, Level 6 or higher DARK Spellcaster you control) DMoD →(searches, card that mentions "Dark Magician") Magician's Rod →(searches, Spell/Trap that mentions "Dark Magician") Dark Magical Curtain →(summons, DARK Spellcaster monster) Dark Magician →(generic material, query-time) Cyberse Contract Witch; the 3-step variant Diabellstar → DMoD → Rod → CCW must also be found.

## Notes from T4

- Grammar follow-ups (fail closed into `unresolved` today): `1 LIGHT and 1 DARK monster` material lines (joined with `and`, not `+`), `non-Tuner`/`Tuners` vocabulary, `Token`, `monsters with different names`, `other card`; a three-way `or` in a `you control` condition splits only at the first `or`.
- `it_requires` merges `material` and `condition` hits; T5 must call `parseRequirements` directly to keep the action for `material_for` vs `enables` edge kinds.
- Confidence guidance for T5: name 1.0; archetype or `mentions` 0.9; property-based structured spec 0.7; name-quote `mentions` edge 0.3.
- `mcp:smoke` still needs a vector index.

## Notes from T5

- Design addition: same-confidence edges keep the more specific spec's evidence (`specificityOf`, count of structured fields), so Diabellstar → DMoD carries the banish clause rather than the material line's `1 LIGHT or DARK monster`.
- `GraphStatus.catalogVersion` is the same JSON string the vector store persists (`{version, updatedAt}`); `BuildCardGraph` encodes/compares it, the CLI decodes it for display.
- Progress events are per stage (`loading`, `extracting`, `storing`), like `SyncCatalog`, not per batch.
- Writer wrote each module's suite up front, observed RED on the missing module, then proved seven behaviors by targeted breaks; recorded as a deviation from one-test-at-a-time. The `IN (...)` chunking test cannot RED on this SQLite build (limit far above 999) and is kept as a functional test.
- Generic and broad specs never become edges; `FindPaths` must re-evaluate the target's requirement specs at query time.

## Notes from T6

- TDD: 16 red/green items; deviations recorded by the writer: items 7, 8, 13, 14 batched (RED observed together), items 12 (golden (a) on the fixture graph) and 16 (CLI error line) passed first run as characterization tests.
- Generic last step: a `material` spec whose kind is Spell/Trap is skipped (Cyberse Contract Witch's own "send 1 Spell" cost clause parses as a `material` Spell spec and would otherwise let a Spell satisfy it). When a stored edge and a generic match both reach `to` from one partial path, only the higher-confidence one is kept.
- Format legality is per card on the path (`Card.formats` + `Card.banlist.tcg/ocg`), not via `SearchQuery`, because every intermediate card must be legal, endpoints included.
- `BEAM_WIDTH`/`MAX_EXPLORED` are overridable through `FindPathsDeps` (tests use it); the budget is consumed level by level, so deep levels starve around hubs such as Dark Magician — a best-first expansion would avoid that.
- An unrelated untracked `docs/index.html` (and `.claude/`) appeared in the worktree during T6; neither was created by this feature and neither is committed.

## Notes from T7

- TDD: `catalog_graph` result and `card_paths` happy path were RED-first; progress notifications, the "exactly one of" validation, and the tool-list assertion passed on arrival because they were implemented together with the tool in the same cycle (writer-recorded deviation). One fixture artifact (`undefined` key) was fixed in the test, not the code.
- `EDGE_KINDS` is now a domain const (`card-edges.ts`) and `EdgeKind` derives from it, so zod enums never retype the list.
- `mcp:smoke` runs `catalog_graph` twice, `card_paths` with `onprogress`, and the not-found error case in both modes; `--no-index` (or `YUGI_SMOKE_NO_INDEX=1`) skips only `ask_question` (the script never called `catalog_index`).
- The writer ran `pnpm format`/`biome --write` repo-wide once; the untracked foreign files (`docs/`, `.claude/`) may have been reformatted by it and that cannot be verified from git. Reported to the user.

## Notes from T8

- TDD: the 11-test `via` block was written as one batch (writer-recorded deviation); 7 observed RED (via silently ignored), 4 negative tests passed trivially. CLI and MCP tests observed RED with the implementation stashed. `SEGMENT_PATH_LIMIT` (500) and the per-step-count cut (`topPerLength`) were tuned on a real-catalog measurement, not a test: with 50 per segment ranked by score alone, long high-confidence tails filled the segment and no golden-line combination survived.
- Semantics: segment `i` gets `maxSteps - (segments remaining after it)` steps; combined paths over `maxSteps` or repeating a card are dropped; `explored` sums segments; `truncated` is true if any segment truncated; `--format` applies to waypoints; `from === to` with no via still returns empty, with via it is `InvalidSearchQueryError`.
- Honest outcome: `--via` is a constraint, not a re-ranking. Score-product ranking still prefers short, high-confidence lines, so a single waypoint narrows the space but does not lift a 0.198 line into the top 50. Naming the full prefix (or all intermediates) is what isolates it. A "prefer paths that use more waypoints" or length-normalized ranking would be a separate product change.
- Foreign activity in the worktree during T8: another session (Impeccable skill) modified `.gitignore` and `biome.json` and added `.impeccable/`, `DESIGN.md`; none committed by this feature.

## Next step

Feature complete (T1–T8). Delivery is the user's decision: branch `feat/combo-path-search` holds 8 feature commits plus docs commits (~10,900 authored lines, far over the 400-line slice budget); chain strategy (`stacked-to-main` vs `feature-branch-chain`) pending at PR time. Candidate follow-up (not scheduled): length-normalized or waypoint-aware ranking for `path`.

## Open follow-ups (not blocking)

1. `treated_as` alternate names for name-mention edges (schema column + `sync`).
2. User-provided ~50-card precision sample to replace the agent-chosen evaluation set.
3. Automatic graph rebuild after `sync` if the separate `graph` command proves annoying.
4. Negation/opponent-side caveats (`except`, `your opponent`) as confidence penalties in Stage B.

## Non-goals

Rules engine or full simulation; automatic deck building; Spanish query translation (tracked in `odd/tasks/question-hybrid.md`); publishing to npm; HTTP MCP transport.
