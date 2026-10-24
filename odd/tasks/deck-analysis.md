# Feature: deck-analysis

Locator: `odd/tasks/deck-analysis.md` (Engram mirror topic: `odd/deck-analysis/tasks`)

Status: **in progress, phase 1 (CLI core)** (started 2026-10-24 on branch `feat/deck-analysis`, stacked on `feat/path-material-sets` head `6671501`).

## Objective

Analyze a whole deck the way a player does: import it (a `.ydk` file, a plain card list, or a `https://ygoprodeck.com/deck/<slug>-<id>` page), resolve every card against the local catalog, and report (1) deck statistics (sections, monster/spell/trap split, Levels, Attributes, Races, archetypes, banlist legality), (2) card roles (starter, extender, hand trap, non-engine) with opening-hand probabilities, and (3) the intra-deck interaction graph: which deck card searches/summons/sets/enables which, and which sets of deck monsters satisfy each Extra Deck card's material line. Phase 1 exposes it as CLI `deck` and MCP `deck_analyze`; phase 2 serves it as a local web portal (`serve`); phase 3 adds a 3D force-graph viewer with card images.

## Problem and why

- `PRODUCT.md` names deck-file analysis as the stated next feature; today every use case is single-card (`card`, `interactions`, `path`).
- The user's example: `Elfnote Lucina` ("add 1 'Elfnote' monster from your Deck to your hand, except 'Elfnote Lucina'") must list the deck's other Elfnote monsters as its search targets, not catalog-wide hits.
- Deck-scoped extraction gives *better* recall than the stored catalog graph: `extractEdges` skips specs matching more than `BROAD_SPEC_THRESHOLD` (500) cards catalog-wide, but inside a ~55-card deck such a spec matches a handful of cards and materializes normally.

## Verified facts

- ygoprodeck deck pages are server-rendered: `<div class="deck-output" id="main_deck|extra_deck|side_deck">` each holding one `<a class="ygodeckcard" href="/card/?search=<id>">` per copy (deck 739740: 42 + 15 + 15 = 72 links); deck name in `<h1 class="mt-5 text-break">`. Export links (YDK/YDKE/JSON) are JS placeholders; `api/decks/getDeck.php?id=` returns 404. Card ids match local `cards.id` (`13597785 Elfnote Lucina`, `12375297 Elfnote Power Patron` (Tuner), `5559570 Elfnote June Pride` (Synchro) all resolve on catalog 147.58).
- `Card.imageUrl` is already stored (`card_images[0].image_url`).
- `extractEdges(cards)` (`domain/card-edges.ts:272`) is pure and sync; candidates come only from the passed array, so edges are strictly intra-deck. Input is NOT deduped: pass unique cards (by id) or `cardCount`/spec counters double-count.
- `parseMaterialRequirement(card)` / `matchMaterials(board: Card[], req)` / `missingMaterials` (`domain/material-requirements.ts:56/140/216`) are pure and reusable; `matchMaterials` is an exponential subset search, so pre-filter the board to fragment candidates before calling it. Board-advance logic in `find-paths.ts` is private (not reused here).
- `CardRepository`: `findById`, `findByName` (exact, case-insensitive), `search({ ids, limit ≤ 200, offset })`, `listAll`.
- `YgoprodeckCatalogSource` injects `fetch` via options; errors are `CatalogSourceError`. Deck page fetching needs its own port/adapter with the same seam.
- CLI pattern: `registerXCommand(program, useCase)`, `--json`, `program.error(message, { exitCode: 1 })`, tests through `buildProgram(deps)` with `exitOverride` + `configureOutput`. MCP pattern: `registerTool` + `textResult`, zod raw shapes with `z.ZodType<Result>` drift checks. `BuildProgramDeps`, `BuildMcpServerDeps`, `Container`, `program.test.ts`'s `testDeps()`, and `server.test.ts`'s `baseDeps()` all grow one field per new use case.
- Baseline at `6671501`: see T1 evidence once recorded. RDD: off (global), read 2026-10-24.

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Deck model | Domain `DeckList { name: string \| null; main: DeckRef[]; extra: DeckRef[]; side: DeckRef[] }` with `DeckRef = { id: number } \| { name: string }` and `copies`. Resolution to `Card`s happens in the use case (`ResolvedDeck { main/extra/side: DeckCard[] }`, `DeckCard { card: Card; copies: number }`). | Keeps parsers pure and the repository behind the use case. |
| Inputs | `.ydk` text (`#main`/`#extra`/`!side`, numeric ids, `#` comments); plain list (`3 Name`, `3x Name`, `Name x3`, bare `Name`, optional `#main`/`#extra`/`#side` headers; a card with an Extra Deck frame and no header goes to `extra`); ygoprodeck deck URL (HTML, by id). File reading and URL detection live in the CLI adapter; HTML parsing is an adapter behind a `DeckSource` port. | Each is a thin pure parser; the URL one is the only I/O. |
| Side deck | Excluded from stats, roles, probabilities, and the graph by default; `--include-side` adds it as the pool for graph/materials only. Always listed. | Side cards are not in the opening hand or the starting field. |
| Intra-deck graph | `extractEdges(uniqueMainAndExtraCards)` unchanged, reported per card as `outgoing`/`incoming` with evidence; no confidence floor (deck scale makes the 0.3 `mentions` edges useful). Plus `materialOptions` per Extra Deck card: for each fragment of `parseMaterialRequirement`, the deck monsters satisfying it (`matchesSpec` + `nonTuner`), and one example full set via `matchMaterials` over the fragment candidates (Synchro Level sum honoured). | Per-fragment candidates answer "with these two monsters you make this Xyz" without enumerating every combination. |
| Roles | Heuristics over the deck graph and PSCT, in this precedence: `hand_trap` (text has `(Quick Effect)` or `during your opponent's` with `from your hand`/`discard this card`/`send this card from your hand`), `starter` (main-deck card with an outgoing `searches`/`summons` edge into the deck, not a hand trap), `extender` (main-deck monster with `Special Summon this card` or an outgoing `summons`-only edge, not a starter), `non_engine` (everything else). `--tag "<name>=<role>"` overrides one card. Reported with the evidence sentence. | Honest heuristic, visible evidence, manual escape hatch. |
| Probabilities | Hypergeometric over the main deck: P(≥1 starter), P(≥1 hand trap), P(≥1 starter and no brick) for 5 (going first) and 6 (going second) cards; `brick` = user-tagged only. Pure `domain/deck-probabilities.ts`. | Standard deck-building numbers; exact, no simulation. |
| Legality | Per format (`--format tcg\|ocg`, default `tcg`): copies above the banlist cap (Forbidden 0, Limited 1, Semi-Limited 2, else 3), cards not legal in the format (`Card.formats`), and section size bounds (main 40–60, extra ≤ 15, side ≤ 15) reported as `violations`, never thrown. | Legality is information, not an error. |
| Web (phase 2) | New driving adapter `adapters/web`: `node:http` server, static files from `web/`, `GET /api/deck?...`/`POST /api/deck`; command `serve`. Vanilla ES modules; `three` + `3d-force-graph` vendored via npm and served from `node_modules`. No Vite/React. | No second toolchain; runs offline after install (card images still come from `images.ygoprodeck.com`). |
| Branch | `feat/deck-analysis` stacked on `feat/path-material-sets` `6671501`. Delivery strategy `ask-on-risk`; forecast exceeds 400 lines, chain strategy question deferred to delivery, as with the previous two features. | History stays linear; delivery is the user's call. |

## Scope

In scope (phase 1): `domain/deck.ts` (model + `parseYdk` + `parseDeckText`), `application/ports/deck-source.ts`, `adapters/ygoprodeck/ygoprodeck-deck-source.ts` (+ raw HTML fixture), `application/use-cases/analyze-deck.ts`, `domain/deck-stats.ts`, `domain/deck-graph.ts`, `domain/deck-roles.ts`, `domain/deck-probabilities.ts`, CLI `deck`, MCP `deck_analyze` + schemas, container/run wiring, README/AGENTS docs. Phases 2–3 get tasks appended here after phase 1 closes.

Out of scope (non-goals): combo simulation / full path search inside the deck (use `path`), prices, card sets, YDKE strings, Master Duel/other formats' legality beyond `Card.formats`, image caching.

## Constraints

- Strict TDD, behavior-first: one test → red → green → refactor. Domain modules pure; use case with in-memory fakes; CLI through `buildProgram(deps)`; MCP through a real `Client` over `InMemoryTransport`; the deck-page adapter with an injected fake `fetch` and the raw saved page as fixture.
- Fixtures are raw, unmodified samples: the deck page HTML saved as fetched; card bodies for the Elfnote acceptance cards sampled from `cardinfo.php` into a new raw JSON fixture, never hand-written. `.ydk`/text inputs are trivial formats and may be written inline in tests.
- Layer rules from `AGENTS.md`; `.js` relative imports; `import type`; `noUncheckedIndexedAccess`; biome recommended (no non-null assertions). Reuse `CardNotFoundError`, `CatalogEmptyError`; never build SQL/FTS in the use case.
- Never run the CLI against the real home during verification (`YUGI_CLI_HOME=$(mktemp -d)`); read-only runs on `~/.yugi-cli` are allowed for acceptance evidence.
- Artifacts in English; Conventional Commits; no AI attribution; ~400 authored changed lines per task is a heuristic only.

## TDD configuration

- Mode: **on** (strict). Source: user global `CLAUDE.md`. Runner: `pnpm test` (`vitest run`); focused `pnpm vitest run <path>`. Full gate: `pnpm check` (biome lint + `tsc --noEmit` + vitest).

## Tasks (phase 1)

- [x] **T1** `domain/deck.ts`: `DeckList`/`DeckRef`/`DeckSection` types, `parseYdk(text)`, `parseDeckText(text)`, `deckRefKey`. Route: delegated writer. Checks: `pnpm vitest run src/domain/deck.test.ts`, `pnpm check`.
- [x] **T2** `DeckSource` port + `YgoprodeckDeckSource` adapter (fake `fetch`, raw page fixture `src/adapters/ygoprodeck/fixtures/deck-page-739740.html`, `DeckSourceError`, URL validation). Route: delegated writer. Checks: adapter test, `pnpm check`.
- [x] **T3** `AnalyzeDeck` use case (resolve refs → `ResolvedDeck`, `CardNotFoundError`, `CatalogEmptyError`, auto-move Extra Deck frames from text lists) + `domain/deck-stats.ts` (counts, splits, legality violations). Route: delegated writer. Checks: use case + domain tests, `pnpm check`.
- [x] **T4** `domain/deck-graph.ts`: per-card `outgoing`/`incoming` from `extractEdges`, `materialOptions` per Extra Deck card; wired into `AnalyzeDeck`. Route: delegated writer. Checks: tests, `pnpm check`.
- [x] **T5** `domain/deck-roles.ts` + `domain/deck-probabilities.ts` (hypergeometric) + `tags` overrides; wired into `AnalyzeDeck`. Route: delegated writer. Checks: tests, `pnpm check`.
- [x] **T6** CLI `deck <file|url>` (`--json`, `--format`, `--include-side`, `--tag`), text formatter, container + `run` wiring, `program.test.ts`/`run.test.ts` updates. Route: delegated writer. Checks: command test, `run` test, `pnpm check`, acceptance run on the Elfnote deck against `~/.yugi-cli` (read-only).
- [x] **T6b** Alternate-art ids: `Card.alternateIds` from `card_images[].id`, schema v6 table `card_alternate_ids`, `findById` fallback, `cardShape` mirror, docs. Route: delegated writer. Checks: parser/repository/use-case tests, `pnpm check`, acceptance run on the real URL after a forced re-sync into a temp home.
- [ ] **T7** MCP `deck_analyze` tool + zod shapes with drift check, `baseDeps` update, README/AGENTS docs. Route: delegated writer. Checks: server test, `pnpm check`.

## Acceptance criteria

- `yugi-cli deck https://ygoprodeck.com/deck/ars-magna-elfnote-739740 --json` resolves 24/15/11 unique cards (42/15/15 copies), lists `Elfnote Lucina` with `searches` edges to the deck's other Elfnote monsters and not to itself, lists `Elfnote June Pride`'s material options from deck monsters, reports roles with evidence and the 5/6-card probabilities, exit 0.
- The same deck as a `.ydk` and as a name list produces the same analysis.
- `pnpm check` green; no network in tests.

## Progress and evidence

(Per task: route, commit, checks observed.)

- Baseline at `6671501`: `pnpm test` 45 files / 569 tests green (observed before T1 as 46/590 including T1's 21).
- Fixtures commit `77fd8d5`: raw `deck-page-739740.html` (as fetched) and `deck-739740-cards.json` (`cardinfo.php?id=<50 ids>&misc=yes`, pretty-printed by biome, bytes otherwise unmodified); `biome.json` excludes `src/**/fixtures/*.html`.
- **T1** route: delegated writer (sonnet). Commit `6247cbd` (`feat(deck): parse ydk and plain-text deck lists`), +293/-0. Checks: `pnpm vitest run src/domain/deck.test.ts` 21 passed; `pnpm check` exit 0 after the fixture exclusion (the writer saw lint fail only on the then-unexcluded fixtures). Writer disclosed a coarse red→green (whole test file first, then implementation); red was observed (module missing). Known ambiguity: `7 Colored Fish` parses as 7 copies of `Colored Fish` (inherent to the `N Name` syntax; a quoted-name escape can be added if it bites).

- **T2** route: delegated writer (sonnet). Commit `766ed6f` (`feat(deck): import deck lists from ygoprodeck deck pages`), +317/-0 across the port, `DeckSourceError`, the adapter (exported pure `parseDeckPage(html, location)`), and its test. Checks: adapter test 19 passed (red observed: module missing); `pnpm check` exit 0, 47 files / 609 tests. Parent spot check re-ran the adapter test: 19 passed. URL guard `^https?://(www\.)?ygoprodeck.com/deck/\S+$` runs before any fetch; lookalike hosts rejected.

- **T3** route: delegated writer (sonnet). Commit `15ebfe8` (`feat(deck): resolve deck lists and compute deck statistics`), +906/-0 (`deck-stats.ts` 283, its test 294, `analyze-deck.ts` 96, its test 233). Checks: 2 files / 19 tests passed; `pnpm check` exit 0, 49 files / 628 tests. Parent spot check re-ran both test files: 19 passed. TDD disclosure: the writer wrote the implementation before the tests (not strict red→green); tests were then written and run, one failed on its own setup and was fixed. Acceptance numbers on the real fixture: main 42/24, extra 15/15, side 15/11, `extra.byFrame.synchro` 10, and six TCG violations (the deck is OCG-era: Called by the Grave, Elfnote Tinia, F.A. Dawn Dragster, Crystal Wing, Triple Tactics Talent Forbidden; Droll & Lock Bird 2 copies over Limited). Decisions: one `byMonsterKind` per monster (pendulum > ritual > tuner > flip > normal > effect); copy cap summed across sections; Extra Deck cards listed in `main` move to `extra`; duplicates merge by id.

- **T4** route: delegated writer (sonnet). Commit `dfc739e` (`feat(deck): build the intra-deck interaction graph and material options`), +490/-1. Checks: 2 files / 13 tests passed; `pnpm check` exit 0, 50 files / 633 tests (5 biome warnings are in the untracked `docs/index.html`, not ours). Parent spot check re-ran `deck-graph.test.ts`: passed. TDD: red observed for the pool/edges, material options, and `includeSide` wiring; the side-dedupe, `report`, and real-fixture acceptance tests were added green (disclosed). Real fixture (24 main + 15 extra): 149 edges, 39 structured specs, 0 broad skipped, 21 unresolved. Lucina `searches` → Junoldo, Power Patron, Regina, Tinia, Fortuna (never itself); Regina `summons` → the same set minus itself; June Pride fragment 1 = the 4 Tuners (Power Patron, Ash, Ogre, Pluto), fragment 2 = 28 non-Tuner Spellcasters, `example` = Power Patron (L1) + Kusanagi (L9) because no main-deck pair sums to 10; Number 90 `example` = two Ars Magna L8s; Artmage Diactorus fragment 2 has no candidates → `example: null`. Bound `MAX_EXAMPLE_ASSIGNMENTS = 5000`. Possible refinement (not done): prefer main-deck monsters in `example` when both work.

- **T5** route: delegated writer (sonnet). Commit `a6b3979` (`feat(deck): classify card roles and compute opening-hand odds`), +519/-2 (`deck-roles.ts` 115, test 163, `deck-probabilities.ts` 74, test 71, use case +43, its test +55). Checks: 3 files / 22 tests passed; `pnpm check` exit 0, 52 files / 646 tests. Parent spot check re-ran the two domain test files: passed. TDD: red observed for both domain modules (module missing) and for the use-case wiring (3 failed → wired → green). Real fixture (42 main): starter 17, extender 7, hand_trap 15 (Fuwalos ×3, Purulia ×3, Nibiru ×2, Ash ×3, Ogre ×2, Droll ×2), non_engine 3, brick 0; P(≥1 hand trap | 5) = 0.9051, (| 6) = 0.9436; P(≥1 starter | 5) = 0.9375. The brief's 0.8360 reference was my arithmetic slip; the writer asserted the exact 0.8506. Decisions: `normalizeTagKey` exported and reused for validation; evidence sentences lose the trailing period; `RangeError` when role counts exceed the deck size.
- **Parser gaps found by T5 (follow-up candidates, not in phase 1):** `Medius the Pure` ("add to your hand, or Special Summon, 1 "Power Patron" monster from your Deck", comma-interrupted verb) and `Ars Magna the Finite and the Infinite` ("add 1 non-Warrior "Ars Magna" monster from your Deck to your hand", `non-<Race>` qualifier) produce no `searches` edge in `outgoing-effects.ts`, so they classify as `extender` instead of `starter`. A grammar fix there needs an `EDGE_EXTRACTOR_VERSION` bump; the acceptance test asserts the current behavior with a comment.

- **T6** route: delegated writer (sonnet). Commit `9b23334` (`feat(cli): add the deck command`), +685/-0 across 16 files (`commands/deck.ts` 177, its test 395, `program.ts` +12, `container.ts` +9, `run.test.ts` +70 end-to-end case: `sync` fed with `deck-739740-cards.json`, then `deck <url> --json` → main 24 / extra 15; placeholder deps in 11 existing test files). Checks: 2 files / 24 tests passed; `pnpm check` exit 0 (53 files / 657 tests). Parent spot check re-ran the two test files: passed. TDD disclosure: the command test was written first but not run red before the implementation; the multi-line-evidence case was observed red then fixed (`oneLine` helper). Decisions: evidence collapsed to one line; `--tag` needs non-empty card and role (role validated by the use case); tagged roles print ` (tagged)`.
- **T6 acceptance on the real URL FAILED, by design gap, not T6 code:** `Card not found: 14558128`. The deck page lists Ash Blossom under its alternate-art id `14558128`; the bulk catalog stores the card as `14558127` with `card_images: [{id: 14558127}, {id: 14558128}]` (verified on the live API and on `~/.yugi-cli`, read-only). `parseCatalogCard` keeps only `card_images[0].image_url`, so alternate ids are lost at sync time. Added **T6b** before T7: persist alternate ids and let `findById` fall back to them (needs a re-sync to backfill; a migration cannot, since the ids were never stored). The writer verified every other section on a `.ydk` with `14558127` against a freshly synced temp home: 149 edges, roles 17/7/15/3/0, 5-card odds 93.8% / 90.5%.

- **T6b** route: delegated writer (sonnet). Commit `7d53798` (`feat(catalog): resolve alternate-art card ids`), 35 files, ≈+190/-12 (26 of them one `alternateIds: []` line in `makeCard` helpers). `Card.alternateIds` from `card_images[].id` (primary excluded, deduped); migration v6 adds `cards.alternate_ids` JSON column (round-trip) + `card_alternate_ids(alternate_id PK, card_id)` index table; `replaceAll` rewrites the rows in its transaction; `findById` tries the exact id, then the alternate table; `cardShape` mirrors the field; AGENTS/README note the `sync --force` backfill requirement. Checks: 3 files / 62 tests passed; `pnpm check` exit 0, 53 files / 663 tests. Parent spot check: repository + use-case tests passed; commit contains no `.gitignore`/`biome.json` hunk. TDD: red observed for the parser (2 failed), the repository fallback, the version bumps, and the use case; the "drops stale alt rows" test is a regression guard added green (disclosed). Acceptance in a temp home after `sync`: `card 14558128` → `{"id":14558127,"name":"Ash Blossom & Joyous Spring",...}`; `deck https://ygoprodeck.com/deck/ars-magna-elfnote-739740` exit 0 with the T5 numbers. Decision: an alternate id equal to another card's primary id is never indexed (exact id wins). `~/.yugi-cli` still needs one `sync --force` to gain alternate ids (not run; user's call).

## Next step

T7.
