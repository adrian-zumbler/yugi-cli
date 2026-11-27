# yugi-cli

A TypeScript CLI to analyze Yu-Gi-Oh! decks.

`yugi-cli` mirrors the [YGOPRODeck](https://db.ygoprodeck.com/api-guide/) card
catalog locally and answers questions about it, from the command line and
from AI agents (Claude Code, Codex, ...) over MCP — see
["Use with AI agents (MCP)"](#use-with-ai-agents-mcp) below.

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
        │  cli/       mcp/          ygoprodeck/     sqlite/           │
        │  (commander) (MCP server   (HTTP catalog  (better-sqlite3   │
        │               over stdio)   source)        + sqlite-vec)    │
        │  embeddings/ (transformers.js embedder)  config/ (env paths)│
        └──────────────┬────────────────────────────────────────────┘
                        │ implements ports, calls use cases
                        ▼
        ┌───────────────────────────────────────────────────────────┐
        │                       application                          │
        │   ports/ (interfaces)            use-cases/ (orchestration) │
        │   CardCatalogSource               GetCatalogStatus          │
        │   CardRepository                  SyncCatalog                │
        │   CardVectorStore                  SearchCards, GetCard       │
        │   CardGraphStore                    IndexCatalog, AskQuestion  │
        │   Embedder                         FindInteractions            │
        │                                     BuildCardGraph              │
        └──────────────┬────────────────────────────────────────────┘
                        │ depends only on
                        ▼
        ┌───────────────────────────────────────────────────────────┐
        │                          domain                             │
        │  CatalogVersion, Card, SearchQuery, rank-fusion,              │
        │  interaction-queries, interaction-evidence, card-edges         │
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
dependencies and is fully testable with in-memory fakes; the CLI and the MCP
server (`yugi-cli mcp`, see below) are two adapters over the same use cases.

## Commands

- `yugi-cli --version` — print the installed version.
- `yugi-cli --help` — list available commands.
- `yugi-cli status` — report the remote YGOPRODeck catalog version and
  compare it with the local SQLite copy. Prints:
  ```
  remote: <version> (<updatedAt>)
  local: not synced                          # or: local: <version> (<updatedAt>), <n> cards
  state: not-synced                          # or: up-to-date | outdated
  index: not built                           # or: index: <model>, <n> vectors (catalog <version>)
  ```
- `yugi-cli status --json` — same result as structured JSON:
  ```json
  {"remote":{"version":"...","updatedAt":"..."},"local":null,"state":"not-synced","vectors":null}
  ```
  or, once the catalog has been synced and indexed:
  ```json
  {"remote":{"version":"...","updatedAt":"..."},"local":{"version":{"version":"...","updatedAt":"..."},"cardCount":14586},"state":"up-to-date","vectors":{"modelId":"Xenova/multilingual-e5-small","dimensions":384,"count":14586,"catalogVersion":{"version":"...","updatedAt":"..."}}}
  ```
- `yugi-cli sync [--force]` — mirrors the complete YGOPRODeck card catalog
  (~14.6k cards, one `cardinfo.php?misc=yes` request) into the local SQLite
  database. Skips the download when the local catalog is already at the
  remote version; pass `--force` to re-download anyway. Progress
  (`Checking catalog version...`, `Downloading catalog <version>...`,
  `Storing cards...`) is written to stderr. Alternate-art ids (used by deck
  pages and `.ydk` files) are stored from schema v6 on, so databases synced
  earlier need one `sync --force` for `card <alt-id>`/`deck` to resolve them. The result line goes to stdout:
  ```
  Catalog <version> (<updatedAt>): synced <n> cards in <duration>s
  ```
  or, when skipped:
  ```
  Catalog <version> (<updatedAt>): already up to date (<n> cards). Use --force to re-download.
  ```
  When a sync changes the catalog version and a vector index already exists
  for the previous one, a hint is also written to stderr:
  ```
  Vector index is now stale. Run "yugi-cli index".
  ```
- `yugi-cli sync --json` — same result as structured JSON on stdout only (no
  progress lines in JSON mode):
  ```json
  {"status":"synced","version":{"version":"...","updatedAt":"..."},"cardCount":14586,"durationMs":3200,"indexStale":false}
  ```
- `yugi-cli index [--force]` — embeds every locally-stored card with a local,
  multilingual model
  ([`Xenova/multilingual-e5-small`](https://huggingface.co/Xenova/multilingual-e5-small)
  via [`@huggingface/transformers`](https://github.com/huggingface/transformers.js),
  ONNX, CPU, no API key, no network calls beyond the one-time model
  download) and stores the resulting vectors in a local `sqlite-vec` index,
  ready for `yugi-cli question` (below). Skips re-embedding when the model,
  its output dimensions, the local catalog version, and the stored vector
  count all already match the current state; pass `--force` to rebuild
  anyway. Progress goes to stderr (`Loading model...`, periodic
  `Embedding <done>/<total> cards...`); the result line goes to stdout:
  ```
  Indexed <n> cards with <model> (<dims> dims) in <duration>s
  ```
  or, when skipped:
  ```
  Vector index already up to date (<n> cards, <model>). Use --force to rebuild.
  ```
  `yugi-cli index --json`:
  ```json
  {"status":"indexed","modelId":"Xenova/multilingual-e5-small","dimensions":384,"cardCount":14586,"durationMs":152300}
  ```
  The model (~144 MB, quantized) is cached under
  `$YUGI_CLI_HOME/models` after its first download, so later runs (and
  `--force` rebuilds) never re-download it. Indexing the full catalog takes
  a few minutes on CPU; an empty catalog is an error (run `yugi-cli sync`
  first).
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
  - `--generic-material` / `--no-generic-material` — only Extra Deck monsters
    whose material line constrains nothing but counts, Level/Rank windows, and
    the Synchro Tuner/non-Tuner split (no name, archetype, Attribute, Type, or
    other frame); `--no-generic-material` excludes them. A qualifier the parser
    does not model (e.g. `with the same Type`, `including a Fiend monster`)
    still counts as generic.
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
- `yugi-cli interactions <id|name>` — find cards that interact with one card,
  with evidence. This is a candidate + predicate primitive: broad full-text
  phrase queries derived from the card's own name, archetype, and properties
  (attribute, race, level/rank window, extra-deck/Tuner frame) generate
  high-recall candidates, then a pure predicate re-checks each candidate's own
  description and keeps only the sentence that actually proves the
  interaction — this is what lets it find connections name/archetype search
  misses entirely. Identifier resolution is the same as `card`. Accepts the
  same structured filter options as `search` (`--type`, `--frame`, `--race`,
  `--attribute`, `--archetype`, `--level`, `--atk`, `--def`, `--link`,
  `--scale`, `--format`, `--ban-tcg`, `--ban-ocg`, `--effect`/`--no-effect`,
  `--generic-material`/`--no-generic-material`),
  applied to every derived query. `--limit <n>` (1..200, default 20) caps hits
  per group.

  Results are grouped into seven groups, always in this order:
  `mentioned_by_name` and `mentioned_by_archetype` are direct quoted
  references to the card's own name/archetype in another card's text;
  `enabled_by_properties` (monsters only) are cards whose text references the
  source's attribute, race, a satisfied Level/Rank window, or an applicable
  extra-deck/Tuner frame (e.g. "DARK Spellcaster", "Level 6 or higher");
  `it_searches`, `it_summons`, and `it_sets` are cards the source card itself
  can add to the hand, Special Summon, or Set, parsed from its own PSCT text
  (`add ... from your <zone> to your hand`, `Special Summon ... from your
  <zone>`, `Set ... from your <zone>`; `Fusion/Synchro/Xyz/Link/Ritual Summon
  ... from your <zone>` also counts as a summon). A search/summon/set from
  only the hand and/or Deck never yields a Fusion/Synchro/Xyz/Link monster;
  `it_requires` are cards satisfying the
  source card's own requirements — an Extra Deck material line, an in-text
  material/cost clause (`by banishing/Tributing/... <spec> you control/as
  material`), or a `you control` condition. Every group is always present,
  even empty (`queries: []`, `total: 0`).

  For the first three groups, `evidence.sentence` is the sentence in the
  **candidate's own text** that references the source. For `it_searches`,
  `it_summons`, `it_sets`, and `it_requires`, `evidence.sentence` is the
  **source card's own** sentence that names the candidate as a target or a
  requirement (a candidate's own text is never consulted for these four);
  `matchedProperties` lists the spec's resolved constraints as labels (e.g.
  `["Sinful Spoils", "spell/trap"]`, `["DARK", "Spellcaster", "Level 4 or
  lower"]`, `["Dark Magician"]` for a quoted-name target, or `["spell/trap",
  "mentions \"Dark Magician\""]` for a spec whose target must itself quote a
  given card name). A target spec the parser cannot resolve to any
  structured field (name/archetype/attribute/race/level/frame/mentions) never
  becomes a hit; its raw text is instead listed under that group's
  `unresolved` array, so nothing the parser saw is silently dropped, only
  left unclassified. **A bare card kind (`monster`, `spell`, `trap`,
  `spell/trap`, or `card`) with no other field never counts as resolved
  either** — it is exactly as unconstrained as no field at all (`Spell/Trap`
  alone still matches every Spell and every Trap in the whole catalog), so it
  is never searched and always ends up in `unresolved` instead of
  manufacturing a group of hundreds of low-value hits. `Cyberse Contract
  Witch`'s own Extra Deck material line (`2 monsters with the same Type`) is
  exactly this case under `it_requires`: `unresolved: ["monsters with the
  same Type"]` with zero hits, rather than a group of every monster in the
  catalog. `effects` on the group result carries every parsed effect for that
  action (`[]` for the first three groups), independent of whether it
  produced a hit — this and `unresolved` are what let a caller tell "the card
  searches for something, but not something this parser could classify"
  apart from "the card doesn't search at all".

  A target spec whose text quotes a card name a matching candidate's own
  text must itself contain (`Spell/Trap that mentions "X"`, or the
  back-reference form `card that mentions it`, resolved against the same
  compound spec's earlier quoted name) resolves via `mentions`: `Magician's
  Rod` (`"...add 1 Spell/Trap from your Deck to your hand, that specifically
  lists the card 'Dark Magician' in its text."`) and `Dark Magical Curtain`
  (`"...add 1 Spell/Trap that mentions 'Dark Magician' from your Deck to your
  hand..."`) both resolve to `mentions: "Dark Magician"` under `it_searches`
  instead of the bare, unresolved `Spell/Trap` kind.

  Text output:
  ```
  Interactions for <name> (<id>)

  == <group> (<shown>/<total>) ==
  <name> (<id>) · <type> · <race>[ · <attribute>][ · Level n]
    evidence: <sentence>
    unresolved: <raw>; <raw>
  ```
  `(none)` when a group has no hits; the `unresolved` line only appears when
  the group has at least one unparsed spec. `--json` prints the full
  `FindInteractionsResult` (now including every group's `effects` and
  `unresolved`) on one line.

  Example — the connection name/archetype search on Diabellstar the Black
  Witch never surfaces (she doesn't mention Dark Magician of Destruction by
  name, and they don't share an archetype), because it's purely
  property-based:
  ```
  yugi-cli interactions "Diabellstar the Black Witch"
  ```
  finds `Dark Magician of Destruction` under `enabled_by_properties`, with
  evidence: "Must be either Fusion Summoned, or Special Summoned (from your
  Extra Deck) during the turn a Spell Card or effect is activated, by
  banishing 1 Level 6 or higher DARK Spellcaster monster you control as
  material." (matched properties: `DARK`, `Spellcaster`, `Level 6 or
  higher` — Diabellstar is a Level 7 DARK Spellcaster).

  Example — outgoing effects. Diabellstar's own text ("You can Set 1 "Sinful
  Spoils" Spell/Trap directly from your Deck.") puts every Spell/Trap card of
  the `Sinful Spoils` archetype (e.g. `Deception of the Sinful Spoils`) under
  her `it_sets` group, with that exact sentence as evidence and matched
  properties `["Sinful Spoils", "spell/trap"]`. Dark Magician of
  Destruction's text ("You can add 1 "Dark Magician" or 1 card that mentions
  it from your Deck to your hand.") is a compound spec: the quoted-name half
  resolves to `Dark Magician` under `it_searches`, and the second half ("card
  that mentions it") resolves too, via `mentions: "Dark Magician"` (the
  back-reference "it" is the previous fragment's quoted name), so both
  `Dark Magician` himself and every card whose own text quotes him (e.g.
  `Magician's Rod`, `Dark Magical Curtain`) end up under `it_searches`.

  Example — requirements. `Dark Magician of Destruction` requires "1 Level 6
  or higher DARK Spellcaster monster you control" as material (an in-text
  cost clause on its own text, not the Fusion Summon itself):
  ```
  yugi-cli interactions "Dark Magician of Destruction"
  ```
  lists `Diabellstar the Black Witch` under `it_requires` (she is a Level 7
  DARK Spellcaster), with that exact clause as evidence and matched
  properties `["DARK", "Spellcaster", "Level 6 or higher"]` — the reverse
  direction of the `enabled_by_properties` example above, from the same pair
  of cards.
- `yugi-cli graph [--force]` — extracts a directed card interaction graph
  from every locally-stored card's text and stores it in SQLite
  (`card_edges`, schema v4), ready for path search over combos (see `path`
  below). Each edge is `src -> dst` with a `kind`, an evidence
  sentence, and a confidence:
  - `searches`/`summons`/`sets` — `src`'s own text fetches/Special
    Summons/Sets `dst` (parsed by `parseOutgoingEffects`).
  - `sends` — `src`'s own text sends `dst` from the Deck or Extra Deck to the
    GY (parsed by `parseSendEffects`; a send from only the hand or field is a
    cost, never an edge).
  - `material_for` — `src` satisfies `dst`'s Extra Deck material line or an
    in-text material/cost clause (parsed by `parseRequirements`).
  - `enables` — `src` satisfies a `you control` condition of `dst` (also
    from `parseRequirements`).
  - `mentions` — `dst`'s text quotes `src`'s exact name (independent of any
    parsed effect); the weakest signal.

  Confidence tiers by extraction path: an exact quoted card name is `1.0`;
  an exact archetype quote or a target that must itself quote a given name
  (`mentions: "X"` on the spec) is `0.9`; every other structured field
  (attribute/race/level/frame, alone or combined) is `0.7`; a bare
  name-quote `mentions` edge is `0.3`. Only a **structured** spec (one with
  at least one resolved field beyond a bare kind) is materialized into a
  stored edge — a generic spec such as `2 monsters with the same Type` or
  `1 LIGHT or DARK monster` either has no structured field at all (dropped,
  counted as `unresolvedSpecs`) or, when structured but too generic (e.g. an
  attribute-only spec matching thousands of cards), matches more than 500
  cards and is skipped (counted as `broadSpecsSkipped`) rather than
  materializing a near-useless, enormous edge set. The graph is built from
  every stored card (`CardRepository.listAll()`), never through the
  capped `search`, so it stays complete regardless of FTS ranking. Extractor
  v2 adds `Fusion/Synchro/Xyz/Link/Ritual Summon` as `summons` edges, keeps a
  `that mentions "X"` qualifier across a zone in a cost clause (`send 1 Fusion
  Monster from your Extra Deck to the GY that mentions "X"`), and drops
  hand/Deck-only edges into Extra Deck monsters.

  Skips rebuilding when the local catalog version, the extractor version,
  and the stored edge count all already match (`--force` bypasses this).
  Progress (`Loading cards...`, `Extracting edges...`, `Storing graph...`)
  goes to stderr; the result goes to stdout:
  ```
  Built graph: <n> cards, <m> edges in <duration>s
  edges: searches <a> · summons <b> · sets <c> · sends <g> · material_for <d> · enables <e> · mentions <f>
  coverage: <x> cards (<p>%) with outgoing edges, <y> (<q>%) with incoming
  skipped: <n> broad specs (> 500 matches), <m> unresolved specs
  ```
  or, when skipped:
  ```
  Graph up to date: catalog <version>, <n> edges (extractor v<k>)
  ```
  `yugi-cli graph --json` prints the full result object (`built`, `status`,
  and, only when a rebuild actually ran, `report` and `elapsedMs`). An empty
  catalog is an error (run `yugi-cli sync` first).
- `yugi-cli path <from> <to> [--max-steps <n>] [--min-confidence <x>] [--limit <n>] [--format <name>] [--via <card>]... [--json]`
  — finds candidate lines from one card to another over the stored graph
  (run `yugi-cli sync` then `yugi-cli graph` first). `<from>`/`<to>` are exact
  card names (case-insensitive) or numeric ids. It is a bounded forward
  search: at most `--max-steps` edges (1..6, default 4), dropping steps below
  `--min-confidence` (0..1, default 0.5, which excludes the `0.3` name-quote
  `mentions` edges), never repeating a card within a path. A path's score is
  the product of its steps' confidences; paths rank by score descending, then
  fewer steps, then card ids, and at most `--limit` (1..50, default 10) are
  returned. `--format tcg` (or any play format in `Card.formats`,
  case-insensitive) keeps every card on a path legal in that format, and
  under `tcg`/`ocg` a card that is Forbidden on that banlist is never used.

  Besides stored edges, the last step into `<to>` can be a **generic** step,
  computed at query time from `<to>`'s own requirement text, which the graph
  never stores (too broad). A path accumulates a **board** of the monsters it
  puts on the field: the start card (if a monster); the destination of every
  `summons` step; the destination of a `searches` step when it is a Main Deck
  monster of Level 4 or lower, once per path (the one Normal Summon; a Level 5+
  search stays in hand); the destination of a `material_for` step, which also
  consumes its source. `enables`, `mentions` and `sets` leave the board alone.
  - Into a Fusion/Synchro/Xyz/Link target the generic step is accepted only
    when the board satisfies the target's **complete** material line: every
    fragment covered by distinct monsters (`1`, `2`, `1+` = at least one, `up
    to N` = at most N; `non-Tuner` = a monster without Tuner; Spells and
    Traps never count), and for a Synchro the chosen Levels sum exactly to the
    target's Level. Xyz and Link check counts and per-fragment filters only.
    There is no partial credit: half of a line yields no generic step. The
    step lists the monsters it uses in `materials`, its evidence is the
    material line, and its confidence is `0.7` when every used fragment has a
    resolved constraint (a structured field or `non-Tuner`) and `0.5` when one
    is a bare "a monster".
  - Into any other target, the target's own in-text material/condition
    clauses (e.g. `by banishing 1 Level 6 or higher DARK Spellcaster you
    control`) are tested against the card the path reaches, as a single-card
    check; a spec with neither a kind nor a structured field never matches,
    and Spell/Trap kinds in a clause are ignored (cost clauses, not material).
  - A stored `material_for` edge taken from `<to>`'s own material line is not
    used as a final step (it names one fragment; the board check owns the
    whole line). Where a stored edge of another kind and a generic match both
    reach `<to>`, the higher-confidence one wins.
  - Pruning: for an Extra Deck target, a partial path is dropped (and not
    counted in `explored`) as soon as its board is missing more monsters than
    the steps left can add (`missingMaterials`; the last step adds none). A
    partial with one step left can only close, so it is checked against the
    target on arrival and never takes a beam slot: hub fan-out at the last
    level can no longer push a coherent line out of the search.
  - Playing the line from your own turn:
    - A step whose effect Tributes or sends its own card from the field as a
      cost (`You can Tribute this card; ...`) takes that card off the board.
    - A stored `material_for` step needs its source on the board, and one
      taken from the destination's material line needs the whole line.
    - A search/summon/set whose trigger needs the opponent (an attack, their
      summon or activation, the Battle Phase, their turn) is never an edge; a
      board condition (`while a Synchro Monster is on the field`, `If you
      control a "Fabled" monster`) must hold on the board; a trigger the
      parser cannot classify costs the step 20% of its confidence.
    - A searched monster that Special Summons itself from the hand, or is
      discarded by the same effect and summons itself from the GY (Fabled
      Lurrie via Fiendsmith's Tract), enters the board without spending the
      Normal Summon. Other searched monsters that cannot be Normal Summoned
      stay in hand, and a Fusion effect `using monsters from your hand or
      field` may use them.
    - An effect that pays its own card from the hand (`You can discard this
      card; ...`, `send this card from your hand to the GY; ...`) is activated
      from the hand: a monster an effect put on the field cannot use it, a
      searched monster the path Normal Summoned is taken to be still in hand
      (the Normal Summon is free again), and afterwards the card is in the GY,
      never a material.
    - The path keeps the cards it put in the GY (sent by a `sends` step,
      Tributed or discarded as a cost, used as a non-Xyz material). A monster
      a `sends` step puts there that Special Summons itself from the GY
      (`If this card is in your GY: You can shuffle 1 other LIGHT Fiend
      monster from your GY into the Deck/Extra Deck; Special Summon this
      card`, Fiendsmith Engraver) enters the board when another monster of
      that GY can pay its cost. A card left in the GY acts only through
      a GY effect (for a monster: one about being in, or sent to, the GY).
    - A Spell/Trap already used by the line can still activate its
      `banish this card from your GY` effect once, later in the line
      (Fiendsmith's Tract's own Fusion Summon).
    - On a score tie, the line leaving more monsters on the field wins, then
      the one that still has its Normal Summon.
    - Not modeled: costs paid from the hand, GY, or Extra Deck (Weiss, Lord of
      the Missing Barrows), and resolution side effects (Berserk Archfiend
      destroying its targets).
  - Non-goals: Tribute Summons, Link rating arithmetic, hand traps or cards
    assumed to be already in hand (no `--assume`), Pendulum Summons, and any
    once-per-turn/hand-size simulation. The board is a heuristic for "could
    these monsters plausibly be on the field", not a rules engine.
  ```
  $ yugi-cli path "Diabellstar the Black Witch" "Cyberse Contract Witch" --via "Dark Magical Curtain" --max-steps 5
  ...
  #1 score 0.284 (4 steps)
    1. Diabellstar the Black Witch --(material_for 0.7)--> Dark Magician of Destruction: "..."
    2. Dark Magician of Destruction --(searches 0.9)--> Magician's Rod: "..."
    3. Magician's Rod --(searches 0.9)--> Dark Magical Curtain: "..."
    4. Dark Magical Curtain --(generic 0.5)--> Cyberse Contract Witch: "2 monsters with the same Type" [materials: Dark Magician of Destruction + Magician's Rod]
  ```
  **Waypoints (`--via`).** A long, low-score line can fall out of the search
  beam (and sit far below the top 50 by score even when found). `--via <card>`
  (repeatable, name or numeric id, in path order) forces the path through
  those cards: the search runs once per segment (`from -> via1`, `via1 ->
  via2`, ..., `viaN -> to`), each segment small enough for the beam, and the
  segment paths are combined in order. `--max-steps` is the total budget of
  the combined path, so each segment gets what is left after reserving one
  step for every later segment, and a combination that repeats a card or
  exceeds the budget is dropped; at most `--max-steps - 1` waypoints, none
  equal to `<from>`/`<to>` or repeated (error, exit 1). Waypoints are
  reached through stored edges only; the generic step applies only to the
  final step into `<to>`. The last segment is **seeded** with every combined
  prefix (its steps, score, visited cards and the board it built), so the
  final material check sees every monster played before the last waypoint.
  `--format` also applies to every waypoint. Ranking and scoring are
  unchanged. Each segment keeps its best 500 paths per step count, so ties at
  the cut can still drop a line; add a waypoint to narrow it. For example, the 5-step line through Dark Magical Curtain is
  now found (with all four hops named it is the only result):
  ```
  $ yugi-cli path "Diabellstar the Black Witch" "Cyberse Contract Witch" \
      --via "Dark Magician of Destruction" --via "Magician's Rod" \
      --via "Dark Magical Curtain" --via "Dark Magician" --max-steps 5
  Paths from Diabellstar the Black Witch (72270339) to Cyberse Contract Witch (37458564): 1 found

  #1 score 0.198 (5 steps)
    1. Diabellstar the Black Witch --(material_for 0.7)--> Dark Magician of Destruction: "..."
    2. Dark Magician of Destruction --(searches 0.9)--> Magician's Rod: "..."
    3. Magician's Rod --(searches 0.9)--> Dark Magical Curtain: "..."
    4. Dark Magical Curtain --(summons 0.7)--> Dark Magician: "..."
    5. Dark Magician --(generic 0.5)--> Cyberse Contract Witch: "2 monsters with the same Type"
  ```
  With a single `--via "Dark Magical Curtain"` the line is found but ranks
  hundreds of places down (many 5-step lines score 0.284), so it falls
  outside `--limit 50`; name more waypoints to surface it.

  Text output is one block per path (`#<rank> score <s> (<n> steps)`, then
  numbered `A --(<kind> <confidence>)--> B: "<evidence>"` lines, a generic
  step ending in `[materials: X + Y]`); if a search
  bound cut the search (`truncated`), a final line says better paths may
  exist. `--json` prints the full result (`from`, `to`, `paths`, `explored`,
  `truncated`). Zero paths is a successful run (exit 0). Results are
  candidate lines for a human to verify, not a ruling. Errors (exit 1, one
  stderr line): unknown card, an empty catalog, no graph built yet (`Run
  "yugi-cli graph" first.`), or a graph built for a different catalog
  version than the local one (`Run "yugi-cli graph" to rebuild.`).
- `yugi-cli deck <input> [--format tcg|ocg] [--include-side] [--tag <card>=<role>]... [--json]`
  — analyzes a whole deck against the local catalog (run `yugi-cli sync`
  first; a database synced before alternate-art ids were stored needs one
  `sync --force`). `<input>` is a `https://ygoprodeck.com/deck/<slug>-<id>`
  URL, a `.ydk` file path, or a plain card-list file (`3 Ash Blossom & Joyous
  Spring`, with `Main`/`Extra`/`Side` headings). It reports section counts and
  stats, legality violations (printed, never fatal: forbidden/limited copies,
  section sizes, cards not legal in `--format`, default `tcg`), a role per
  card (`starter`, `extender`, `hand_trap`, `non_engine`, `brick`; override
  with repeatable `--tag "<name or id>=<role>"`), opening-hand odds for 5 and
  6 cards, and the intra-deck interaction graph plus the Extra Deck cards'
  material options. The Side Deck is excluded from the graph and roles unless
  `--include-side`. `--json` prints the full result. Sample (abridged, real
  run on `ars-magna-elfnote-739740`):
  ```
  Deck: Ars Magna Elfnote  format: tcg  main 42 (24 unique)  extra 15  side 15
  Legality: 6 violations
    forbidden            Called by the Grave is Forbidden in TCG
    copies_over_limit    Droll & Lock Bird has 2 copies across main and side, limit is 1
  Main deck: monsters 36, spells 5, traps 1
  Extra deck: fusion 1, synchro 10, xyz 1, link 3
  Roles: starter 17, extender 7, hand_trap 15, non_engine 3, brick 0
    starter     x3 Elfnote Lucina: "During your Main Phase: You can add 1 "Elfnote" monster ..."
  Opening hand (5 cards): starter 93.8%, hand trap 90.5%, brick 0.0%, starter & no brick 93.8%
  Interactions: 149 edges
    Elfnote Lucina
      searches -> Elfnote Regina (0.9): "During your Main Phase: You can add 1 "Elfnote" monster ..."
  ```
- `yugi-cli question <text>` — answer a natural-language question about the
  local catalog with hybrid retrieval: the question is embedded and matched
  against the vector index (semantic, cross-language), while a second,
  independent leg extracts its meaningful terms — lowercased, split on
  runs of non-letter/non-digit characters, dropping short (1-2 character)
  non-numeric tokens and a built-in list of English/Spanish stopwords and
  question phrasing ("which cards can...", "dame las cartas que...") — and
  runs them as a full-text OR-query over name/description/archetype/race/
  type (precise on numbers and exact terms). The two ranked lists are
  combined with reciprocal rank fusion (k = 60); when no terms survive
  extraction the text leg is skipped and retrieval falls back to vectors
  only. Questions in Spanish work against the English card text, since the
  embedding model is multilingual. Accepts the same structured filter
  options as `search` (`--type`,
  `--frame`, `--race`, `--attribute`, `--archetype`, `--level`, `--atk`,
  `--def`, `--link`, `--scale`, `--format`, `--ban-tcg`, `--ban-ocg`,
  `--effect`/`--no-effect`, `--generic-material`/`--no-generic-material`),
  applied to the fused candidates. `--limit <n>`
  (1..50, default 10) caps the returned cards.

  Text output is one numbered line per card:
  ```
  1. <id>  <name> — <type> · <race>[...]  (score 0.0312, vector #3, text #1)
  ```
  `score` is the fused RRF score; `vector #`/`text #` are that card's 1-based
  rank in each retrieval leg, or `-` when it wasn't found by that leg at all.
  `No cards match.` when nothing matched. `--json` prints
  `{"question","modelId","cards":[{"card","score","vectorRank","textRank"}]}`.

  Examples — Spanish questions answered against English card text:
  ```
  yugi-cli question "Dame las cartas que puedan buscar un ritual level 8 a la mano"
  yugi-cli question "negar la invocación de un monstruo y destruirlo" --type "Trap Card"
  yugi-cli question "dragón de nivel 8 con 3000 de ataque"
  ```
  and in English:
  ```
  yugi-cli question "cards that add a Level 8 Ritual Monster from the deck to the hand" --type "Spell Card"
  ```
  Requires a vector index (`yugi-cli index`, below); an empty catalog, a
  missing index, or an index built for a different (now-stale) catalog
  version are each a clear error rather than a silent, wrong answer.

  **Quality notes.** English phrasing close to actual card wording works
  best. Spanish questions map real-world concepts well (the embedding model
  is multilingual and cross-lingual), but Yu-Gi-Oh jargon that doesn't
  literally appear in the English card text — e.g. "buscar" (search a card
  to the hand/deck) — may not surface every relevant card, since the
  full-text leg only ever matches literal English words. For precise,
  guaranteed answers, use `search` with exact phrases and structured
  filters instead, or let an agent compose `search`/`card`/`question`
  together.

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

## Local portal (`serve`)

`yugi-cli serve [--port <n>] [--host <host>]` starts a local web portal and
JSON API (default `127.0.0.1`, bound to loopback only). It serves:

- `GET /` and static files from `<repo>/web` (HTML, CSS) and `<repo>/dist/web`
  (the compiled `web/src` modules); `POST /api/deck` (the same analysis as
  `deck --json`, from a deck `url`, `ydk` text, or a `list`); `GET /api/status`.
- The portal page: paste a deck (or a ygoprodeck.com URL), pick the format,
  optionally tag roles (`Card=role`, one per line), and read the legality,
  statistics, roles with evidence, opening-hand odds, per-card interactions
  with card images, and Extra Deck materials.

`pnpm build` compiles the portal (`tsc -p web/tsconfig.json`) into `dist/web`;
without a build the page loads but has no script. The portal has no CDN
dependency and works offline, except that card images load from
ygoprodeck.com. Run `yugi-cli sync` first so the catalog exists.

## Use with AI agents (MCP)

`yugi-cli mcp` runs a [Model Context Protocol](https://modelcontextprotocol.io/)
server over stdio, exposing the same primitives as the CLI as ten typed
tools with JSON input/output schemas: `catalog_status`, `catalog_sync`,
`catalog_index`, `search_cards`, `get_card`, `ask_question`,
`card_interactions`, `catalog_graph`, `card_paths`, `deck_analyze`. No behavior lives in this adapter — every tool calls the
same use case the matching CLI command calls, and returns both a JSON text
block and `structuredContent` (validated against the tool's `outputSchema`).
Domain errors (an empty catalog, a missing card, a missing/stale vector
index, invalid arguments) surface as an `isError` result carrying the same
message the CLI prints, never a stack trace, and the server never writes
anything but protocol frames to stdout.

`card_interactions` is an exploration tool for an agent chasing a combo or a
question like "what interacts with this card": call it on a starting card,
follow promising hits (especially in `enabled_by_properties` and the `it_*`
groups) with further `card_interactions` calls on those cards, and verify the
exact wording with `get_card` before treating a result as a ruling — see the
`interactions` command above for the full group/evidence semantics, which
`card_interactions` mirrors exactly.

`card_paths` answers "how do I get from card A to card B": call
`catalog_graph` once (idempotent; reports `built: false` when the graph is
already up to date), then `card_paths` with exactly one of `fromId`/`fromName`
and one of `toId`/`toName`. An agent gets back both full cards plus ranked
`paths[]`, each with a `score` and `steps[]` of `{ from, to, kind,
confidence, evidence, materials? }`, where `evidence` is the card-text sentence that
justifies the step and `materials` (generic steps into an Extra Deck target
only) lists the board monsters that satisfy its full material line. For example, `{ fromName: "Diabellstar the Black Witch",
toName: "Cyberse Contract Witch", limit: 3 }` returns up to three paths. A
step with `kind: "generic"` is a requirement (for example `2 monsters with
the same Type`) resolved at query time against the monsters the path has put
on the field, rather than a stored edge,
and `truncated: true` means the search hit its exploration cap, so the paths
are a lower bound. To surface a long, low-score line the plain search
buries, pass `via` (up to 5 `{ id }`/`{ name }` waypoints, in order): each
segment is searched separately and `maxSteps` stays the total budget (see
`--via` above). Verify each step's wording with `get_card`; paths are
candidates, not rulings. See the `path` and `graph` commands above for the
full semantics.

`deck_analyze` analyzes a whole deck: pass exactly one of `url` (a ygoprodeck
deck page), `ydk` (raw `.ydk` text), `list` (plain card-list text) or `deck`
(`{ name?, main, extra?, side? }`, each entry `{ id | name, copies? }`), plus
optional `format` (`tcg`/`ocg`), `includeSide` and `tags` (`{ "<name or id>":
"<role>" }`). It returns the resolved sections, `stats` (with legality
`violations`), the intra-deck `graph` (edges, per-card incoming/outgoing,
`materialOptions` with one validated `example` per Extra Deck card), `roles`
and opening-hand `probabilities`. Roles and edges are heuristics from card
text; verify with `get_card`. See the `deck` command above.

**Bootstrap order on a fresh machine**, same as the CLI: `catalog_sync` first
(downloads ~25 MB), then `catalog_index` before `ask_question` will work.
`catalog_index` takes a few minutes on first run (downloading and loading the
model, then embedding every card); if your MCP client has a short tool-call
timeout, run `yugi-cli index` from a shell instead of calling the
`catalog_index` tool, then use the MCP server for everything else.
`catalog_sync`, `catalog_index` and `catalog_graph` report progress via MCP progress
notifications when the caller requests them (a `progressToken` on the
request); nothing is sent otherwise.

Precision: prefer `search_cards` (exact full-text/structured search — see its
query syntax under `search`, above) whenever you know the exact wording or
filters you need. `ask_question` is a semantic neighborhood tool over the
vector index: it works best with English phrasing close to real card text,
and can miss precise matches for Spanish or jargon-heavy questions (see the
`question` command's quality notes, above) — compose `search_cards`/`get_card`
for guaranteed precision.

| Tool | Input | Output |
|---|---|---|
| `catalog_status` | none | remote/local catalog versions, sync state, vector index status |
| `catalog_sync` | `force?` | `status`, `version`, `cardCount`, `durationMs`, `indexStale` |
| `catalog_index` | `force?` | `status`, `modelId`, `dimensions`, `cardCount`, `durationMs` |
| `search_cards` | `text?`, `name?`, structured filters, `limit? (1-200)`, `offset?` | `total`, `cards[]`, `offset`, `count` |
| `get_card` | exactly one of `id`/`name` | one `Card` |
| `ask_question` | `question`, `limit? (1-50)`, structured filters | `question`, `modelId`, `cards[{card, score, vectorRank, textRank}]` |
| `card_interactions` | exactly one of `id`/`name`, `limit? (1-200)`, structured filters | one `Card` plus seven `groups[]` (`queries`, `total`, `hits[]`, `effects`, `unresolved`, `truncated`) |
| `catalog_graph` | `force?` | `built`, `status` (`edgeCount`, ...), `report?` (only when built), `elapsedMs` |
| `card_paths` | exactly one of `fromId`/`fromName`, exactly one of `toId`/`toName`, `maxSteps? (1-6)`, `minConfidence? (0-1)`, `limit? (1-50)`, `format?`, `via? (up to 5 of {id}/{name}, ordered waypoints)` | `from`, `to` (full `Card`s), `paths[{score, steps[{from, to, kind, confidence, evidence, materials?}]}]`, `explored`, `truncated` |
| `deck_analyze` | exactly one of `url`/`ydk`/`list`/`deck`, `format?`, `includeSide?`, `tags?` | `deck`, `format`, `includeSide`, `stats`, `graph`, `roles`, `probabilities` |

### Registering with Claude Code

```
claude mcp add yugi-cli -- node /absolute/path/to/yugi-cli/dist/main.js mcp
```

Add `--scope project` to check the registration into the project instead of
your user-level Claude Code config.

### Registering with Codex

Add to `~/.codex/config.toml`:

```toml
[mcp_servers.yugi-cli]
command = "node"
args = ["/absolute/path/to/yugi-cli/dist/main.js", "mcp"]
```

Both registrations run the already-built `dist/main.js`; run `pnpm build`
first. `YUGI_CLI_HOME` (if you use it to point at a non-default database
location) must be set in the MCP client's own environment configuration for
the server process, the same as for any other environment variable.

### Verifying the server end to end

`scripts/mcp-smoke.mjs` (tracked, dev-only, not part of `dist`) spawns
`node dist/main.js mcp` over stdio through a real client, lists its tools,
and calls `catalog_status`, `search_cards`, `get_card`, `card_interactions`,
`catalog_graph`, `card_paths`, and `ask_question` against whatever catalog/index are present in
`YUGI_CLI_HOME`, printing compact results and exiting non-zero if any call
returns `isError`:

```
pnpm build
YUGI_CLI_HOME=~/.yugi-cli pnpm mcp:smoke
```

`ask_question` needs a vector index (a slow model download on first run). Pass
`--no-index` (or set `YUGI_SMOKE_NO_INDEX=1`) to skip `ask_question` and
`catalog_index` and verify everything else on a synced-only home:

```
YUGI_CLI_HOME=~/.yugi-cli pnpm mcp:smoke --no-index
```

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

- **Deck portal** — serve the deck analysis as a local web page, then a 3D graph viewer.
