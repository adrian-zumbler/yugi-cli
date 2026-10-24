# Feature: path-material-sets

Locator: `odd/tasks/path-material-sets.md` (Engram mirror topic: `odd/path-material-sets/tasks`)

Status: **implemented, T1–T3 done** (feature complete, delivery pending the user's PR decision) (started 2026-10-24 on branch `feat/path-material-sets`, stacked on `feat/combo-path-search` head `95c59ef`; T1 commit `5cf2cba`, T2 commit `83a5bf1`, T3 commit `f0da01d`).

## Objective

Make `FindPaths` reason the way a player does about an Extra Deck target: a path accumulates a *board* (monsters put on the field along the line), and the final step into a Fusion/Synchro/Xyz/Link target is accepted only when that board satisfies the target's **complete** material requirement (every fragment covered by a distinct monster, exact Level sum for a Synchro), naming the materials used. Then use the target's material decomposition to prune the search, and close the recall gaps in the effect grammar that keep Fusion engines (Branded Fusion, Albion) out of the graph.

## Problem and why

- Manual test 2026-10-23/24 (catalog 147.37, 237,261 edges, extractor v1). The user's real line `Dark Magician of Destruction` → searches `Magician's Rod` (Level 3, Normal Summon) → Rod searches `Dark Magical Curtain` → Curtain Special Summons `Svartalf of the Nordic Alfar` (the only DARK Spellcaster Tuner Level 5) → Rod 3 + Svartalf 5 = `Ecclesia and the Dark Dragon` (Synchro Level 8). Every edge exists; `--via "Magician's Rod" --via "Dark Magical Curtain" --via "Svartalf of the Nordic Alfar" --max-steps 4` returns it at 0.397. Unaided, the top 50 are `DM → Magician Navigation → <any Tuner> → Ecclesia` at 0.49: the generic final step (`matchGenericRequirement`, `find-paths.ts:176-215`) tests only the frontier card against **one** fragment (`1 Tuner`), so every one of the catalog's Tuners is a 0.7 step into every Synchro, and hub Tuners crowd out the coherent line.
- Worse, a fragment with no structured field (`non-Tuner monsters`, `{ raw }` only) makes `matchesSpec` return true for any card: `Dark Magic Attack` (a Spell) is accepted as a non-Tuner material for Ecclesia at 0.5 = `DEFAULT_MIN_CONFIDENCE`, so it is never filtered (fail-open).
- `Fusion Summon 1 … from your Extra Deck` is not a summon verb (`SUMMON_PATTERN`, `outgoing-effects.ts:199`, only `Special Summon`): `Branded Fusion`, `Albion the Branded Dragon`, `Blazing Cartesia` have zero outgoing `summons` edges; `path "Branded Fusion" <anything>` is `0 found` with no truncation. The `<kind> that mentions "X"` grammar also fails when a zone sits between them (`Fusion Monster from your Extra Deck to the GY that mentions "Fallen of Albaz"`, Mirrorjade): the spec degrades to `frames: Fusion`, 500 truncated hits.
- The project's point is reaching lines like the user's without the user supplying the waypoints. The gap is modelling: a path is a chain of single cards, but an Extra Deck summon consumes a *set*.

## Verified facts

- `Partial` (`find-paths.ts:260-265`) is `{ currentId, steps, score, visited }`: ids only, no cards, no board. `targetSpecs = parseRequirements(to)` once per segment (455). `pickFinalStep` (222-241) prefers a stored edge into `to` only when strictly more confident than the generic match. `rankPaths`: score desc, fewer steps, then `steps[i].to.id`. `topPerLength` keeps `limit` per step count. Via mode runs `searchSegment` per segment and combines prefixes × tails, skipping repeats via `to.id`; boards/visited do not carry across segments today.
- `parseRequirements` (`requirement-specs.ts:172-181`): the Extra Deck material line (first line, Extra Deck typeline, starts with a count or `"`, no "Summon") is split on ` + `, each part's leading count (`1`, `1+`, `2`, `up to 2`) **stripped and discarded**, each part → `{ action: 'material', spec: parseTargetSpec(part), sentence: <whole line> }`. `1 Tuner + 1+ non-Tuner monsters` → `[{ frames: ['Tuner'], kind: 'monster' }, { raw: 'non-Tuner monsters' }]`. In-text cost clauses (`by banishing 1 … you control as material`) and `you control` conditions come from the same function with other `sentence`s.
- Tuner = `typeline.includes('Tuner')` (the only signal the code uses; `frameType` is never `tuner`; `type` is `"Tuner Monster"` etc.). Extra Deck = `typeline` includes `Fusion`/`Synchro`/`Xyz`/`Link`. `level` is null for Spells/Traps/Links; Rank for Xyz. `matchesSpec`: every present field must hold; `kind: 'monster'` ⇒ `attribute !== null`; no fields ⇒ true.
- `PathStep` is mirrored by `pathStepSchema` (`mcp/schemas.ts:378-386`) with the `findPathsResultSchema: z.ZodType<FindPathsResult>` drift check; `formatPath` (`cli/commands/path.ts:28-37`) prints `from --(kind conf)--> to: "evidence"` only.
- Fixtures (`outgoing-effects-sample.json`) hold no Tuner and no Synchro with a numeric Level line other than Stardust Dragon; Svartalf, Ecclesia and the Dark Dragon, Dark Magician of Destruction, Magician's Rod, Dark Magical Curtain must be sampled raw from the API for the acceptance test.
- Baseline at `95c59ef`: `pnpm test` 44 files, 518 tests green.
- RDD: off (global), read 2026-10-24.

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Board semantics (T1) | `from` is on the board if it is a monster. A `summons` edge puts its destination on the board. A `searches` edge puts a Main Deck monster of Level ≤ 4 on the board **once per path** (the one Normal Summon); Level ≥ 5 searched monsters stay in hand (not material). A `material_for` edge puts its destination on the board and removes its source (consumed). `enables`, `mentions`, `sets` leave the board unchanged. | Mirrors how the user plays the line (Rod is Normal Summoned, Curtain's Svartalf is Special Summoned). Tribute Summons, hand traps and "already in hand" assumptions are out of scope; a later `--assume <card>` can seed the board. |
| Final step into an Extra Deck target | Accepted only when the board satisfies the full material line: distinct monsters per fragment, fragment counts honoured (`1`, `2`, `1+` = at least one, `up to N` = at most N), `non-Tuner` = monster without `Tuner` in `typeline`, Synchro ⇒ chosen materials' Levels sum exactly to the target's Level, Xyz ⇒ count only (Rank is a Level filter on each fragment already), Link ⇒ count only (Link rating arithmetic out of scope), Fusion ⇒ fragments only. Confidence stays `0.7` structured / `0.5` when any used fragment is bare; the step gains `materials: PathCardRef[]`. No partial credit: an unsatisfied board yields **no** generic step. | Strict satisfaction is what removes both the fail-open (`Dark Magic Attack`) and the Tuner hub noise in one rule; the user's thesis is "reason like me", and a player never counts a line as a summon with half the materials. Recall lost (e.g. `Fallen of Albaz` alone → `Dark Magician the Dragon Knight`) is correct under the new meaning. |
| Non-Extra-Deck targets and in-text clauses | A target whose `parseRequirements` has no material line keeps the current single-card generic check over its `material`/`condition` clauses (cost clauses: `by banishing 1 Level 6 or higher DARK Spellcaster you control`), still skipping Spell/Trap cost kinds, but **never** for a spec with no structured field and no `kind` (fail closed). | Keeps `Diabellstar → Dark Magician of Destruction` (cost clause) while closing the bare-spec hole. |
| Material parsing | New pure domain module `src/domain/material-requirements.ts`: `parseMaterialRequirement(card): MaterialRequirement \| null` (`{ summonKind: 'fusion'\|'synchro'\|'xyz'\|'link', level: number \| null, fragments: [{ spec, min, max, nonTuner }] }`) reusing `parseTargetSpec`; `requirement-specs.ts`'s `parseMaterialLine` is refactored to share the line detection/splitting so the two never disagree, and `parseRequirements`' output shape is unchanged. `satisfyMaterials(board: Card[], req): Card[] \| null` does the assignment (board ≤ `maxSteps + 1` cards, exhaustive assignment is fine). | Keeps `OutgoingEffect`/`TargetSpec` and their MCP mirrors untouched; domain-only, testable as pure functions. |
| Via mode | Intermediate segments unchanged (stored edges only, prefixes combined as today). The last segment's beam is **seeded** with one partial per combined prefix (its own steps, score, visited, board, remaining step budget) instead of a single start partial, so the full board reaches the generic check; the prefix × tail combine step disappears for the last segment. | The current combine cannot see the prefix's board; re-running the last segment per prefix would be unbounded. Seeding is one frontier of ≤ 500 × lengths partials under the same `BEAM_WIDTH`. |
| Scoring | Unchanged in T1 (product of step confidences). Revisit only if T1 runtime evidence shows coherent lines still losing to noise. | Strict satisfaction already removes the noise that motivated a coverage term. |
| Pruning (T2) | Backward decomposition of the target's material requirement into concrete fragment constraints (e.g. Synchro 8: a Tuner and non-Tuners whose Levels can still sum to 8 given the current board) used to skip expansions that cannot complete, before the beam cut. Shape decided after T1 evidence. | This is the user's own reasoning ("I need a Tuner that sums to 8 with what I have"). |
| Grammar recall (T3) | `Fusion\|Synchro\|Xyz\|Link Summon <count> <spec> from your Extra Deck` as a `summon` verb; `<kind> (from your <zones> (to the GY)?)? that mentions "X"` tolerated; `EDGE_EXTRACTOR_VERSION` bump; graph rebuild; precision check on the Branded motivating line. | Needed for `Branded Fusion → Albion the Sanctifire Dragon` and the Mahad bridge to show without `--via`. |
| Branch | `feat/path-material-sets` stacked on `feat/combo-path-search` `95c59ef`. | The previous feature is unmerged; stacking keeps history linear. Delivery stays the user's call. |

## Scope

In scope: `src/domain/material-requirements.ts` (+ `requirement-specs.ts` refactor), `FindPaths` board state, generic final step, via seeding, `PathStep.materials`, MCP `pathStepSchema`, CLI `formatPath`, new raw fixture(s), tests, README/AGENTS updates; later the pruning and the grammar recall.

Out of scope (non-goals): a game-state simulator (once-per-turn, hand size, activation order, costs other than materials), Tribute Summons, Link rating arithmetic, Pendulum Summons, `treated_as` alternate names, `--assume` board seeding (follow-up), scoring changes before evidence.

## Constraints

- Strict TDD, behavior-first, one test → red → green → refactor. Domain modules as pure functions; use cases with the in-memory fakes already in `find-paths.test.ts`; CLI through `buildProgram(deps)`; MCP through a real `Client` over `InMemoryTransport`.
- Real card texts in tests come from `src/adapters/ygoprodeck/fixtures/*.json` (raw, unmodified API bodies). New cards needed for the acceptance line go in a new raw fixture file sampled from `https://db.ygoprodeck.com/api/v7/cardinfo.php` (one request per card or a `name=A|B|C` batch), never hand-written.
- Layer rules from `AGENTS.md`; `.js` extensions on relative imports; reuse existing errors; never build SQL/FTS in the use case.
- Existing `find-paths.test.ts` expectations that encode the old any-fragment semantics (`Magician's Rod` alone → `Cyberse Contract Witch`, `Fallen of Albaz`-style single-card material) are updated to the new semantics with a one-line reason in the test name; every other existing test stays green unchanged.
- Never run the CLI against the real home during verification; `YUGI_CLI_HOME=$(mktemp -d)` for runtime checks. Runtime evidence on the real catalog (`~/.yugi-cli`, read-only `path` runs) is allowed and expected for the acceptance line.
- Artifacts in English; Conventional Commits; no AI attribution; ~400 authored changed lines per task is a heuristic only.

## TDD configuration

- Mode: **on** (strict). Source: user global `CLAUDE.md`. Runner: `pnpm test` (`vitest run`); focused `pnpm vitest run <path>`. Full gate: `pnpm check` (biome lint + `tsc --noEmit` + vitest).

## Delivery strategy

- `ask-on-risk`. Forecast: ~1,400 authored changed lines (T1 ≈ 700, T2 ≈ 300, T3 ≈ 400) ≫ 400. Chain strategy deferred to PR time, as in previous features. Commits linear on `feat/path-material-sets`.
- RDD: off (global). Verification per task follows the RDD-off tier from `gentle-ai review assess`.

## Design contract (T1)

- `FindPaths` partial state gains `board: number[]` (card ids on the field, order irrelevant) and `normalSummonUsed: boolean`. Board transitions per edge kind are the ones in Decisions. Cards are looked up in the segment's `cards` map (already loaded for every reached id).
- Final step selection: `pickFinalStep` unchanged in shape; the generic candidate comes from `matchMaterialRequirement(board cards, to, req)` when `parseMaterialRequirement(to)` is non-null (returns `{ confidence, evidence: <material line>, materials }` or null), else from the existing single-card clause check restricted to specs with a `kind` or a structured field.
- `PathStep.materials?: PathCardRef[]` present only on a generic step into an Extra Deck target; `pathStepSchema` adds `materials: z.array(pathCardRefSchema).optional()`; `formatPath` appends ` [materials: A + B]` when present.
- Via: `searchSegment` accepts optional `seeds: Partial[]`; `execute` builds the seeds for the last segment from the combined prefixes (`currentId` = last waypoint id, `steps`, `score`, `visited` = `from` + every `to.id`, board derived by replaying the prefix steps with the same transition function, remaining budget `maxSteps - steps.length`). Partials whose budget is exhausted do not expand but may still close with a final step. The combined prefixes' per-length trimming (`topPerLength`, 500) stays.
- Acceptance tests (use case, fixture-driven): (a) the user's line found **without** `via`: `Dark Magician of Destruction` → `Ecclesia and the Dark Dragon`, `maxSteps 4`, graph edges extracted from the fixture cards with `extractEdges` (Rod/Curtain/Svartalf/DMoD/Ecclesia + the existing fixture set), final step `materials` = Rod + Svartalf, evidence `1 Tuner + 1+ non-Tuners`; (b) the same with `--via "Magician's Rod" --via "Dark Magical Curtain"` (board must survive the segment boundary); (c) a Tuner reached without a Level-compatible non-Tuner on the board yields no path; (d) a Spell never satisfies a `non-Tuner` fragment; (e) the existing Diabellstar → Cyberse Contract Witch golden lines still hold with `materials` = two Spellcasters.
- Runtime evidence to record: `path "Dark Magician of Destruction" "Ecclesia and the Dark Dragon" --max-steps 4` on the real catalog (unaided) lists the Rod/Curtain/Svartalf line; `path "Dark Magician of Destruction" "Ecclesia and the Dark Dragon"` no longer returns `Dark Magic Attack` lines; `path "Diabellstar the Black Witch" "Cyberse Contract Witch" --via "Dark Magical Curtain" --max-steps 5` still returns the golden line.

## Tasks

Route per task is recorded with its trigger evidence.

- [x] **T1** `feat(graph): check Extra Deck materials against the path board` — `material-requirements.ts`, `requirement-specs.ts` refactor, `find-paths.ts` board/seeds/materials, MCP schema, CLI print, raw fixture, tests, README/AGENTS. Route: delegated (writer trigger: 7+ non-trivial files; preparation reading belongs to the writer).
- [x] **T2** `perf(graph): prune expansions that cannot complete the target's materials` — `missingMaterials` lower bound, goal-directed drop of partials that cannot complete within budget, last-level final check on arrival (never beam-ranked), `incoming` index for stored edges into the target, `non-Tuner` counted as structured. Route: delegated (writer trigger: domain + use case + tests + docs).
- [x] **T3** `feat(interactions): parse Extra Deck summon verbs and tighten zone precision` — `outgoing-effects.ts` grammar, `EDGE_EXTRACTOR_VERSION` bump, rebuild, Branded motivating line evidence, docs. Also: a `search`/`summon` spec whose zones are `hand`/`Deck`/`GY` must never match an Extra Deck monster (T1 runtime evidence: `Familiar-Possessed - Dharc`'s `add 1 Level 3 or 4 LIGHT Spellcaster from your Deck` produces a stored `searches` edge into `Ecclesia and the Dark Dragon`, a Synchro, and tops the unaided ranking at 0.49). Route: delegated.

## Verification gate (RDD off)

After each writer returns: `gentle-ai review assess --cwd <repo> --json` over the diff → passive: structural readback; medium: writer self-verification; high: writer self-verification + independent verifier. Parent spot check re-runs `pnpm check` before every commit.

## Progress and evidence

| Task | Status | Commit | Checks | Notes |
|---|---|---|---|---|
| T1 | done | `5cf2cba` | `pnpm check` green: biome clean, tsc clean, 45 files / 537 tests (baseline 518); `gentle-ai review assess` → `medium` (reason: `.gitignore` executable_change, a pre-existing untracked user edit, not part of the commit); RDD off → writer self-verification + parent spot check `pnpm check` | Authored ≈ 1,080 lines (fixture excluded), over the heuristic because the task spans domain, use case, CLI, MCP, fixture, docs and ~20 tests. Acceptance tests (a)–(e) green in `find-paths.test.ts` (50 tests) and `material-requirements.test.ts` (10). Runtime evidence below. |
| T2 | done | `83a5bf1` | `pnpm check` green: 45 files / 544 tests (537 after T1); parent spot check `pnpm check` + rebuilt CLI and read the unaided top 12 on the real catalog | Authored ≈ 320 lines. Writer disclosed the hub fan-out use-case test reached its final form after the implementation (RED then proven against the stashed base: `expected undefined to deeply equal [ 'Magician's Rod', … ]`); `missingMaterials` unit tests and the no-expansion test were RED first. |
| T3 | done | `f0da01d` | `pnpm check` green: 45 files / 553 tests (544 after T2); parent spot check `pnpm check` | Authored ≈ 400 lines (fixture excluded). RED first for the Branded Fusion summon verb, the Mirrorjade `mentions`, and both zone-precision edges; the Albion/Cartesia verb tests, the `effectAllowsCard` zone matrix and the Albion control test were characterisation tests written after the code. |

## Notes from T1

- Deviation accepted: stored `material_for` edges whose `evidence` equals the target's material line are dropped as final steps into `to`, because at 0.7–0.9 they beat the generic step in `pickFinalStep` and restored single-card partial credit (acceptance test (a) returned `kind: material_for` without `materials`). In-text cost-clause edges (Diabellstar → Dark Magician of Destruction) still compete by confidence.
- Honest TDD disclosure from the writer: RED observed for the module import, `splitMaterialLine` (`1+` read as `1`), `satisfyMaterials`, acceptance (a) twice, and the CLI `[materials: …]` print; the remaining domain cases (Level-sum mismatch, no Tuner, Spell rejected, two Tuners, Link count, Fusion, `up to N`, confidence), acceptance (b)–(e), the Normal Summon test and the MCP `materials` test were written after the implementation as characterisation/regression tests.
- Existing tests rewritten to the new semantics: Rod alone → Cyberse Contract Witch now yields no path (split into a no-path test and a `rod → Dark Magician` board test with `materials`, score 0.45); the stored-vs-generic tie test now builds a two-monster board; the `minConfidence` drop test gained a `rod → DM` edge.
- Runtime (real catalog 147.37, extractor v1, read-only):
  - `path "Dark Magician of Destruction" "Ecclesia and the Dark Dragon" --via "Magician's Rod" --via "Dark Magical Curtain" --max-steps 4`: #2 at 0.283 is the user's line, `DMoD > Rod > Curtain > Svartalf > Ecclesia [materials: Magician's Rod + Svartalf of the Nordic Alfar]`. #1 (0.397) goes through `Familiar-Possessed - Dharc --(searches 0.7)--> Ecclesia`, an extractor false positive (moved to T3).
  - Unaided `--max-steps 4 --limit 50`: only 7 paths exist, none is the Rod/Curtain/Svartalf line (beam-truncated before the last step), no Spell material, no `Dark Magic Attack`; #4/#5 are honest generic lines (`[materials: Harmonizing Magician + Dragonpulse Magician]`). **Unaided discovery is T2's acceptance now.**
  - `path "Diabellstar the Black Witch" "Cyberse Contract Witch" --via "Dark Magical Curtain" --max-steps 5`: #1 is a 4-step 0.284 line `Diabellstar > DMoD > Rod > Curtain > generic [materials: Dark Magician of Destruction + Magician's Rod]`; the 5-step golden line (0.198) remains covered by its unit test.
  - `path "Dark Magical Curtain" "Dark Magician the Dragon Knight"`: 3 paths at 0.81 ending in a stored `searches` edge from DMoD (not a board check), so not the predicted 0 paths.
- Open: Cyberse Contract Witch's `same Type` qualifier is still not enforced (monsters counted only); `up to N` parses as `min 0, max N`.

## Notes from T2

- Real catalog (147.37, extractor v1), `path "Dark Magician of Destruction" "Ecclesia and the Dark Dragon" --max-steps 4`: explored 50,000 / truncated before → 1,916 / exhaustive after (0.94 s). The user's line `DMoD > Magician's Rod > Dark Magical Curtain > Svartalf > Ecclesia [materials: Magician's Rod + Svartalf of the Nordic Alfar]` is found **without waypoints** at 0.397 (0.9 × 0.9 × 0.7 × 0.7), tied with the other Level-8 Tuner/non-Tuner pairs the engine can put on the board (Harmonizing Magician + a Level-4 "Magician" Pendulum, Skilled Red Magician + Weiss, Merlin + Infernoble Knight Captain Roland …), so it sits around rank 30 at `--limit 50`; ties break by step ids. Those ties are real lines, not noise.
- Remaining noise in the top 10 is extractor precision, not search: #1/#2 `… --(summons 0.7)--> Familiar-Possessed - Dharc --(searches 0.7)--> Ecclesia` (a Deck search can never add a Synchro), and `Magician Navigation --(summons 0.7)--> El Shaddoll Apkallone` (a Fusion cannot be Special Summoned from the Deck). Both are the same rule: a `search`/`summon` spec whose zones are only `hand`/`Deck` must never match a Fusion/Synchro/Xyz/Link monster. Moved into T3.
- `path "Dark Magical Curtain" "Dark Magician the Dragon Knight"`: 50,000 / truncated → 769 / exhaustive; two direct 0.63 lines plus a 0.24 line with `[materials: Dark Magician + Albion]`. `path "Diabellstar the Black Witch" "Cyberse Contract Witch" --max-steps 5`: unchanged (still hits `MAX_EXPLORED`; the Link target's `2 monsters with the same Type` gives a weak bound).
- Deviation accepted: pruning looks only at materials, so a stored non-material edge into the target from a pruned partial can no longer close a path (documented in AGENTS.md); this is what removed the old 0.49 Dharc line.

## Notes from T3

- Runtime in a temp `YUGI_CLI_HOME` (catalog synced as 147.58, 14,642 cards): `graph` built 248,131 edges in 9.5 s with extractor v2 (searches 38,281, summons 76,915, sets 740, material_for 110,859, enables 17,935, mentions 3,401). The real `~/.yugi-cli` graph is still v1 until the user runs `graph` again (the skip check sees the version mismatch and rebuilds).
- `interactions "Branded Fusion"`: `it_summons` 12 (was 0) — Alba System Dogmatikalamity, Alba-Lenatus, Albion the Branded Dragon, Albion the Sanctifire Dragon, Brigrand, Despian Quaeritis … `path "Branded Fusion" "Albion the Branded Dragon"`: 1 step at 0.9. `path "Branded Fusion" "Dark Magician the Dragon Knight" --max-steps 4`: #1/#2 at 0.63 `Branded Fusion > Lubellion | Albion the Branded Dragon > Dragon Knight` (Albion's own `Fusion Summon 1 Level 8 or lower Fusion Monster` is a stored edge, under the broad threshold), which is the user's Branded → Dark Magician bridge.
- `interactions "Mirrorjade the Iceblade Dragon"`: `it_requires` 12 untruncated (was 500 truncated), spec `{ kind: 'monster', frames: ['Fusion'], mentions: 'Fallen of Albaz' }`.
- `path "Dark Magician of Destruction" "Ecclesia and the Dark Dragon" --max-steps 4 --limit 50`: explored 1,847, exhaustive, no Dharc → Ecclesia and no El Shaddoll Apkallone anywhere; the top 10 are all real 0.397 Tuner + non-Tuner board lines; the user's Rod > Curtain > Svartalf line ranks 21 (its Magician Navigation twin 20).
- `path "Dark Magician of Destruction" "Albion the Sanctifire Dragon"` still 0 found at 3–4 steps: the Mahad bridge needs Mahad (searched, Level 7) on the board, which the board model's one Normal Summon (Level ≤ 4) does not grant; `--assume` or a Tribute Summon rule would (follow-up).
- Found, not fixed (outside T3): `splitCompoundSpecText` splits `Level 3 or 4 LIGHT Spellcaster-Type monster` on `or <digit>` into `Level 3` and `LIGHT Spellcaster-Type monster`, losing the Level window; this is why Dharc still searches Rucia/Silvy-style LIGHT Spellcasters of any Level. Follow-up: do not split when `or N` continues a Level window.

## Closing summary

- Baseline `95c59ef`: 518 tests → head `f0da01d`: 553 tests, `pnpm check` green at every commit.
- Acceptance: the user's line `Dark Magician of Destruction > Magician's Rod > Dark Magical Curtain > Svartalf of the Nordic Alfar > Ecclesia and the Dark Dragon [materials: Magician's Rod + Svartalf of the Nordic Alfar]` is found without waypoints (explored 50,000 truncated → 1,847 exhaustive), a Spell can no longer stand in as a non-Tuner, Deck searches/summons no longer yield Extra Deck monsters, and Branded Fusion has outgoing edges.
- Delivery: four work-unit commits (`5cf2cba`, `83a5bf1`, `f0da01d` + docs) on `feat/path-material-sets`, stacked on `feat/combo-path-search`; ≈ 1,800 authored lines, so the chain strategy (`stacked-to-main` vs `feature-branch-chain`) is the user's call at PR time.

## Next step

User decisions: run `yugi-cli graph` on the real home to rebuild with extractor v2; choose the PR chain strategy. Candidate follow-ups: `--assume <card>` (unlocks the Mahad → Albion the Sanctifire Dragon bridge), the `Level 3 or 4` split bug, Witch's `same Type`, Link rating arithmetic, tie-breaking among equal-score lines.

## Superseded planning note (T1 → T2)

T2: decide the pruning shape from the T1 evidence. The unaided search must surface the Rod/Curtain/Svartalf line at `--max-steps 4` on the real catalog; candidate approach: when the target has a material requirement, skip expanding a partial whose board plus one more monster cannot still satisfy it (Synchro: a Tuner is needed and the remaining Level gap must be reachable), and prefer partials that already hold a fragment, before the beam cut. Measure `explored`/`truncated` before and after.

## Open follow-ups (not blocking)

- `splitCompoundSpecText` loses a `Level 3 or 4` window (see Notes from T3).
- `--assume <card>` (seed the board/hand with cards the player already holds) — would restore single-card lines like `Fallen of Albaz → Dark Magician the Dragon Knight` under an explicit assumption.
- Link rating arithmetic and Tribute Summons in the board model.
- Scoring coverage term, only if T1 evidence shows coherent lines still ranked under noise.
