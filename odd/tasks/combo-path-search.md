# Feature: combo-path-search (HANDOFF, not started)

Locator: `odd/tasks/combo-path-search.md` (Engram mirror topic: `odd/combo-path-search/tasks`)

Status: **handoff only**. The user chose this direction on 2026-09-27 and asked for a handoff document so the next session can take it. No code, tests, or branch work exists for this feature yet. Everything below is verified context, a proposed design, and a task sketch to be confirmed before implementation.

## How to resume (next session)

1. `mem_context`, then `mem_search` scoped to project `yugi-cli` for `combo-path-search`, `property-based-search-gap`, `mcp-server`, `question-quality`; `mem_get_observation` on the mirror of this document.
2. Read this file, then `AGENTS.md`, then the previous feature documents for conventions and gotchas: `odd/tasks/mcp-server.md`, `odd/tasks/question-hybrid.md`, `odd/tasks/card-search.md`, `odd/tasks/catalog-sync.md`, `odd/tasks/bootstrap-typescript-cli.md`.
3. Confirm the open decisions listed at the end with the user (one question at a time), then create the feature branch and start T1.

## Repository state at handoff

- Branches, all unmerged, stacked on an empty `main` (root `ee2d833`): `feat/bootstrap-typescript-cli` → `feat/catalog-sync` → `feat/card-search` → `feat/question-hybrid` → `feat/mcp-server` (head `f0399ba`, clean tree). Delivery (merge, push, PR, chain strategy) remains the user's decision.
- Toolchain: Node 22, pnpm 10, TypeScript 5.9 (NodeNext, strict), vitest 5, Biome 2.5. `pnpm check` = lint + typecheck + tests: 32 files, 283 tests green at `f0399ba`. Build: `pnpm build` → `dist/main.js`.
- Commands: `sync`, `status`, `search`, `card`, `index`, `question`, `mcp`. Every command has `--json`; errors are one stderr line with exit 1. See `README.md`.
- Architecture: hexagonal (`domain` → `application` use cases + ports → `adapters` ygoprodeck/sqlite/embeddings/cli/mcp → `composition`). Layer rules in `AGENTS.md`. Heavy dependencies (`@huggingface/transformers`, `@modelcontextprotocol/sdk`) are loaded with dynamic `import()` only by the commands that need them; `--version` stays at ~0.04 s.
- Storage: `~/.yugi-cli/cards.db` (SQLite, schema v3: `meta`, `cards`, `cards_fts` FTS5 external content, `card_vectors` vec0 owned by the vector store). The user's real home is already synced (catalog 147.17, 14,586 cards) and indexed (multilingual-e5-small, 384 dims); the model cache lives at `~/.yugi-cli/models` (129 MB), so `index` will not download again. The session scratchpad used previously will not exist in the next session.
- Strict TDD is on (user global `CLAUDE.md`); runner `pnpm test`. Conventional Commits, no AI attribution lines, artifacts in English. Never run the CLI against the real home during verification unless the user asks; use `YUGI_CLI_HOME=$(mktemp -d)`.

## Why this feature (the motivating case, fully verified against the catalog)

The user asked for a way to reach `Cyberse Contract Witch` (Link-2, "2 monsters with the same Type") from `Diabellstar the Black Witch` alone (plus one card as her summon cost), TCG-legal. The agent (this session) explored by name and archetype only and proposed the Azamina line. The user's own line is better and the agent missed it:

1. Diabellstar (Spellcaster, DARK, Level 7) Special Summons herself and Sets `Deception of the Sinful Spoils`; activating `Deception` counts as a Spell Card activation.
2. `Dark Magician of Destruction` (Fusion, Spellcaster DARK Level 8, TCG 2026-02-19): "Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material" → banish Diabellstar. On summon: "add 1 'Dark Magician' or 1 card that mentions it" → `Magician's Rod`.
3. Normal Summon `Magician's Rod` → "add 1 Spell/Trap that specifically lists Dark Magician" → `Dark Magical Curtain` (Quick-Play, TCG 2026-09-04): each player Special Summons 1 DARK Spellcaster from hand or Deck → `Dark Magician` from Deck, then add another Spell/Trap mentioning Dark Magician.
4. Rod + Dark Magician (or Rod + Destruction), both Spellcasters → `Cyberse Contract Witch`; its cost sends the face-up `Deception`, which re-Sets itself in the End Phase; a Ritual Monster is added.

Why the agent missed it: the connection Diabellstar → Destruction is **property-based** (DARK, Spellcaster, Level ≥ 6, "you control", "as material", "Spell activated this turn"), not name-based. `search diabellstar` returns 9 cards that mention her by name; Destruction is not among them. Property-derived queries find it deterministically, each returning exactly that card:

```
yugi-cli search "DARK Spellcaster" "you control" --frame fusion
yugi-cli search "Level 6 or higher" "DARK Spellcaster"
yugi-cli search "as material" "DARK Spellcaster"
```

`question` in English close to card wording ranked it #1 (`"fusion monster that can be special summoned using a DARK Spellcaster on the field as material without a fusion spell" --frame fusion`); Spanish phrasing did not surface it (known model limit, see `odd/tasks/question-hybrid.md`).

Conclusion: the primitives are sufficient; the missing piece is a deterministic tool that derives interaction queries from a card's properties and text, and a path search over the resulting enabler graph. The user explicitly chose the graph/path-search direction (option 3) over a single `interactions` primitive or documentation-only.

## Verified facts about card text (catalog 147.17, FTS phrase counts, all terms must match)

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

Card text is English only, consistent PSCT wording (Problem-Solving Card Text), which makes regex extraction feasible for the common patterns. Card names inside text are always double-quoted (e.g., `"Dark Magician"`), archetype references too (e.g., `"Sinful Spoils" card`). Pendulum `desc` contains both effects. Data fields available per card: type, frameType, race (Type), attribute, level, atk, def, linkValue, linkMarkers, pendulumScale, archetype, typeline, formats, banlist (tcg/ocg/goat), dates.

## Proposed design (to be confirmed, then refined in the design contract)

### Stage A: deterministic interaction queries (edge generator for one card)

`yugi-cli interactions <id|name> [--json] [--format TCG|OCG] [--limit]`: given a card, derive queries from its properties and text, run them through the existing `SearchCards` use case, and return grouped hits with the evidence snippet (the matched phrase) per hit. Groups:

- `mentioned_by_name`: cards whose text contains `"<Name>"` (also alternate quoted name if `treated_as` exists in API misc_info; not stored today, evaluate adding it in a schema v4 since only 142 cards have it).
- `mentioned_by_archetype`: `"<Archetype>"` in text, when the card has one.
- `enabled_by_properties`: phrase queries built from `<Attribute> <Type>`, `<Type> monster`, `Level <N>`, `Level <N> or higher/lower` windows around N, `<card type words>` (Fusion/Synchro/Xyz/Link/Ritual/Pendulum), combined with role words: `you control`, `as material`, `Tribute`, `banish`, `from your hand`, `from your Deck`, `from your GY`. Each query is a set of quoted phrases (safe by construction through `buildFtsMatch`).
- `generic_material_partners`: for Link/Xyz/Synchro/Fusion monsters whose material text is generic (`2 monsters with the same Type`, `2 Level 4 monsters`, `1 Tuner + 1 or more non-Tuner monsters`), the card's own Type/Level/Attribute make it a valid partner; report the candidate Extra Deck monsters.
- `it_searches` / `it_summons` (outgoing): parse the card's own text for `add 1 <spec> from your Deck to your hand` and `Special Summon 1 <spec> from your <hand|Deck|GY|Extra Deck>` and resolve `<spec>` into a structured filter (name, archetype, Type, Attribute, Level range, card type) → run `search` with that filter → candidate targets.

Expose as MCP tool `card_interactions` with the same grouping and evidence, and document the exploration recipe in the tool description and `AGENTS.md`.

### Stage B: enabler graph and path search

- `index-graph` step (or part of `sync`): extract typed edges for all cards into a new table `card_edges(src_id, dst_id, kind, evidence TEXT, confidence REAL, PRIMARY KEY(src_id, dst_id, kind))` (schema v4). Edge kinds: `searches` (adds to hand), `summons` (Special Summons from hand/Deck/GY/Extra Deck), `sets` (Sets a Spell/Trap from Deck), `material_for` (src satisfies dst's material/condition by properties or name), `enables` (src activation satisfies a condition such as "during the turn a Spell Card is activated"), `mentions` (fallback, low confidence). Confidence by extraction path: exact quoted name 1.0; archetype 0.9; structured property spec 0.7; generic material 0.5; free mention 0.3.
- `path <from> <to> [--max-steps 4] [--format TCG] [--min-confidence 0.5] [--json]`: bounded BFS/DFS over `card_edges`, ranked by product of confidences and step count, returning candidate lines with each step's evidence snippet. Constraints: legal in the chosen format (banlist not Forbidden, present in `formats`), optional resource accounting (Normal Summon count, once-per-turn names) as annotations, not hard rules. Output is explicitly "candidate lines for human verification", never "this combo works".
- MCP tool `card_paths` with the same options.
- Acceptance golden lines (must be found within 4–5 steps in TCG): (a) Diabellstar → Deception → Dark Magician of Destruction → Magician's Rod → Dark Magical Curtain → Cyberse Contract Witch (edges: sets, enables + material_for, searches, searches, summons, material_for generic); (b) Diabellstar → Deception → The Hallowed Azamina/Azamina Debtors → Azamina Mu Rcielago → Elzette → Cyberse Contract Witch; (c) a negative: no path through `Original Sinful Spoils - Snake-Eye` when `--format TCG` (Forbidden).

### Precision strategy and risks

- Regex over PSCT is the deterministic core; start with the top patterns by frequency above and measure coverage (percentage of cards with at least one outgoing edge) and precision on a hand-labeled sample of ~50 cards from the user's decks.
- False positives are the main risk (generic mentions, "except" clauses, opponent-side effects such as `Dark Magical Curtain` letting the opponent summon). Mitigations: confidence tiers, negative-clause detection (`except`, `cannot`, `your opponent`), evidence snippets in every result, and `--min-confidence`.
- Optional later: an LLM-assisted offline annotation pass to label ambiguous edges, stored with `confidence` and `source = 'llm'`, never in the default path. Keep the core deterministic and offline.
- Do not attempt full rules simulation; resource accounting stays advisory.

## Task sketch (confirm before creating the branch)

Route legend: `inline` = parent edits directly; `delegated` = one bounded writer (Agent, model sonnet).

- **T1** `feat(interactions): derive property queries for a card` — domain `interaction-queries.ts` (pure: card → list of `{ group, phrases[], filters }`), unit tests including Diabellstar → the three queries above; use case `FindInteractions` running them through `CardRepository.search` and deduplicating hits with evidence; `interactions` command with `--json`. Delegated.
- **T2** `feat(interactions): parse outgoing searches and summons` — PSCT spec parser (`add 1 … from your Deck to your hand`, `Special Summon 1 … from …`) → structured filters; tests on real fixture texts (Magician's Rod, Dark Magician of Destruction, Dark Magical Curtain, Snake-Eye Ash, Deception). Delegated.
- **T3** `feat(mcp): expose card_interactions` — MCP tool with grouped output and recipe in the description; AGENTS.md exploration recipe. Delegated.
- **T4** `feat(graph): extract card edges into SQLite` — schema v4 `card_edges`, `index-graph` command (or `sync` hook), coverage/precision report command output; tests on fixtures; runtime coverage numbers recorded. Delegated.
- **T5** `feat(graph): search paths between cards` — bounded path search with format legality and confidence threshold, `path` command, golden-line tests (a, b, c above). Delegated.
- **T6** `feat(mcp): expose card_paths` and docs. Delegated.
- Each task: strict TDD, one Conventional Commit, docs alongside, `pnpm check` green, evidence row in this document. Delivery strategy `ask-on-risk`; forecast well above 400 lines, so slice per task if PRs are opened; chain strategy still pending the user.

## Open decisions for the user (ask one at a time, at the start of the next session)

1. Branch base: stack on `feat/mcp-server` (`f0399ba`) or first merge the five branches into `main`? Stacking keeps momentum; merging simplifies history. The user has not decided delivery yet.
2. Scope order: Stage A alone first (interactions primitive, quick win) or straight into Stage B with Stage A as its first tasks (as sketched)?
3. `index-graph` as a separate command versus automatic after `sync`. Separate keeps `sync` fast (~1 s) and makes graph rebuilds explicit; automatic keeps the graph always current.
4. Whether to store `treated_as` (API `misc_info.treated_as`, 142 cards) and alternate names for name-mention edges (needs schema v4 columns and a `sync` change).
5. Hand-labeled precision sample: does the user want to provide ~50 cards from their decks as the evaluation set?

## Non-goals

Rules engine or full simulation; automatic deck building; Spanish query translation (tracked separately in `odd/tasks/question-hybrid.md`); publishing to npm; HTTP MCP transport.
