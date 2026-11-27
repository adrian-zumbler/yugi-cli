# Agent conventions

This file documents conventions for AI coding agents (and humans) working on
`yugi-cli`. See `README.md` for architecture, commands, and the dev workflow;
this file focuses on how to extend the codebase correctly.

## Layer rules

Hexagonal architecture, dependencies point inward only:

- `src/domain` — plain value objects and domain logic. Imports nothing from
  `application` or `adapters`.
- `src/application/ports` — interfaces describing what the core needs from
  the outside world (e.g. `CardCatalogSource`, `CardRepository`).
- `src/application/use-cases` — orchestrate ports to produce a result.
  Imports only `domain` and sibling `ports`.
- `src/adapters/*` — concrete implementations of ports (`ygoprodeck/`,
  `sqlite/`), or ways to invoke use cases (`cli/`, later `mcp/`). Import
  `application` and `domain`, never another adapter's internals.
- `src/composition/container.ts` and `src/composition/run.ts` — the only
  files that import concrete adapter classes and wire them together.
  `src/main.ts` only calls `run()`; it never imports adapters directly.

Never import a concrete adapter class from `application` or `domain`. Never
import one adapter from another adapter (e.g. the `cli` adapter must not
import from `sqlite` directly — it only knows about use cases passed in as
dependencies).

## Adding a use case

1. Define any new port interfaces it needs under `application/ports/`.
2. Write a failing test for the use case's behavior using in-memory fakes for
   its ports (a fake is a plain object literal implementing the port
   interface, not a mock of an internal collaborator).
3. Implement the use case under `application/use-cases/` with a constructor
   `deps` object and an `execute()` method, following the pattern in
   `get-catalog-status.ts`.
4. Wire it into `composition/container.ts` and expose it through an adapter
   (e.g. a new CLI command) if user-facing.

## Adding an adapter

1. Identify which port(s) the adapter implements (or whether it's a new kind
   of "driving" adapter like the CLI).
2. Write a failing test first:
   - HTTP adapters: inject a fake `fetch` matching the global `fetch`
     signature; never call the real network in tests.
   - SQLite adapters: open a real `better-sqlite3` database in a temporary
     directory (`node:fs.mkdtempSync` + `node:os.tmpdir()`); never mock the
     database.
   - CLI commands: build the program with `buildProgram(deps)`, call
     `program.exitOverride()` and `program.configureOutput({ writeOut,
     writeErr })` to capture output, then drive it with
     `program.parseAsync([...], { from: 'user' })`.
3. Implement the adapter class, `implements <PortInterface>` when applicable.
4. Wire it into `composition/container.ts`.

## Testing rules

- Behavior-first: test through public interfaces (a use case's `execute()`,
  an adapter's port methods, the CLI's parsed output), never private
  functions.
- Use fakes for ports (plain objects implementing the interface), not mocks
  of internal collaborators.
- No network calls in tests. The HTTP adapter takes an injected `fetch`
  specifically so tests can supply a fake one.
- The SQLite adapter is tested against a real SQLite database in a temporary
  directory — not mocked — because correctness there depends on real SQL and
  the `sqlite-vec` extension actually loading.
- Follow red-green-refactor: write one test for one behavior, watch it fail,
  write the minimal code to pass, then refactor while green. Do not write
  multiple tests ahead of their implementation.
- HTTP response fixtures live under each adapter's `fixtures/` directory
  (e.g. `src/adapters/ygoprodeck/fixtures/catalog-sample.json`) and hold raw,
  unmodified API response bodies sampled from a real call, not hand-written
  approximations. Reuse the same fixture across the parser, the adapter, the
  repository, and `run()` tests instead of hand-rolling similar JSON in each
  one, so all of them exercise the same real shape.

## Database migrations

- Migrations live in `src/adapters/sqlite/schema.ts` as an ordered array
  (`migrations`), each with a `version` number and an `up(db)` function.
  `runMigrations` applies every migration whose `version` is greater than the
  database's current `PRAGMA user_version`, in order, and bumps
  `user_version` after each one.
- Never edit a migration that has already shipped (i.e. one a released
  version of `yugi-cli` could have already applied to someone's database).
  Add a new migration with the next version number instead, even for a fix —
  existing databases must be able to migrate forward from any prior version
  without their history being rewritten.
- Current head is v6 (`card_alternate_ids` + `cards.alternate_ids`, see
  "Search primitives" below); v5 added `cards.generic_material`; v4 added `card_edges`, the fixed-shape card graph table — see
  "Card graph" below. Unlike `card_vectors` (derived, model-dependent, not
  a migration — see "Embeddings and the vector index" above), `card_edges`'s
  shape never changes across a rebuild, so it is a real migration.

## Search primitives

- `cards_fts` (migration v3) is an external-content FTS5 index over `cards`
  (`name`, `description`, `archetype`, `race`, `type`). `cards` is the only
  table `replaceAll` writes to directly; the index is kept consistent by
  rebuilding it (`INSERT INTO cards_fts(cards_fts) VALUES('rebuild')`) at
  migration time and again as the last statement of every `replaceAll`
  transaction — never with triggers, and never by writing to `cards_fts`
  directly outside those two places.
- Raw user search text must never reach SQL or FTS syntax unquoted. Text
  destined for a `MATCH` expression always goes through
  `src/adapters/sqlite/fts-match.ts`'s `buildFtsMatch`, which quotes every
  term as a safe FTS string (so stray `AND`/`OR`/`NOT` keywords, a bare `*`,
  or unbalanced quotes can never raise an `fts5: syntax error`); all other
  values are bound as SQL parameters (`?`), never interpolated into a query
  string.
- Structured filters (type/frame/race/attribute arrays, archetype, numeric
  ranges, format, banlist, hasEffect) are built by
  `src/adapters/sqlite/search-sql.ts`'s `buildSearchSql`, which composes a
  parameterized `WHERE` clause from a `SearchQuery`. Add a new filter kind
  there, not by hand-rolling SQL in the repository or use case.
- `cards.generic_material` (migration v5, `INTEGER NOT NULL DEFAULT 0`) is a
  derived index column behind `--generic-material`/`genericMaterial`: 1 when
  the domain's `isGenericMaterial(parseMaterialRequirement(card))` holds (a
  material line constraining only counts, Level/Rank windows, and the Synchro
  Tuner/non-Tuner split). It is not a `Card` field and not in `cardShape`.
  `replaceAll` writes it for every card; the v5 migration backfills existing
  rows by parsing each stored card, so a database needs no re-sync. It is not
  an FTS column, so the `cards_fts` rebuild is unaffected. Change the
  definition in `isGenericMaterial`, then add a new migration that
  recomputes the column (never edit v5).
- Alternate-art ids (migration v6): `Card.alternateIds` holds
  `card_images[].id` minus the primary id (deck pages and `.ydk` files may
  cite a card by an alternate-art id). `replaceAll` writes them to
  `card_alternate_ids` (the lookup index) and to a JSON `cards.alternate_ids`
  column (round-trip for `listAll`/`search`). `findById` tries the exact id
  first, then falls back to `card_alternate_ids` and returns the primary card
  (its `id` stays the primary). v6 backfills nothing, since the ids were
  never stored: an existing database needs `sync --force` to populate them
  (`GetCatalogStatus` is unchanged and cannot tell the difference).
- `CardRepository.search`/`findById`/`findByName` are the only primitives
  that read cards outside `replaceAll`. Use cases (`SearchCards`, `GetCard`)
  own validation and defaults (limit/offset, `CatalogEmptyError` when the
  catalog has never been synced, `CardNotFoundError` when a lookup misses)
  — the repository itself does not validate.
- `CardRepository.listAll()` returns every stored card ordered by id; it is
  the only primitive `IndexCatalog` uses to read cards for embedding (not
  `search`, which requires a non-empty query and paginates).

## Embeddings and the vector index

- `Embedder` (`src/application/ports/embedder.ts`) turns text into vectors;
  `TransformersEmbedder` (`src/adapters/embeddings/transformers-embedder.ts`)
  is the only adapter, over `@huggingface/transformers` (ONNX, local, no API
  key), defaulting to `Xenova/multilingual-e5-small` with `q8` quantization,
  mean pooling, and normalized output. `@huggingface/transformers` is
  imported only via a dynamic `import()` inside that one file, on the first
  `embed()` call — never statically, and never anywhere else — so commands
  that never embed anything (`--version`, `search`, ...) never pay its load
  cost. `Embedder.dimensions` reads `0` until the first `embed()` call.
- `buildPassage(card)` (`src/adapters/embeddings/passage.ts`) is the pure,
  single place that turns a `Card` into the text that gets embedded. Use
  cases never import it directly (that would violate the layer rule below);
  it is injected as a plain function dependency (`IndexCatalogDeps.buildPassage`),
  wired to the real one only in `composition/container.ts`.
- `CardVectorStore` (`src/application/ports/card-vector-store.ts`) is the
  vector-index port; `SqliteCardVectorStore` stores vectors in a
  `sqlite-vec` `vec0` virtual table, `card_vectors`. This table is derived
  data tied to a specific model, not a schema migration: `replaceAll` drops
  and recreates it (with the model's current dimensions) inside one
  transaction, and upserts four `meta` keys (`embedding_model`,
  `embedding_dimensions`, `embedding_count`, `embedding_catalog_version`).
  vec0's primary key rejects ordinary JS numbers (`Only integers are allows
  for primary key values`); card ids are always bound as `BigInt(id)`, and
  read back with `Number(...)`.
- `IndexCatalog` (`src/application/use-cases/index-catalog.ts`) builds the
  vector index: it skips rebuilding when the embedder's model id and
  dimensions, the local catalog version, and the stored vector count all
  already match (`--force` bypasses this), embeds cards in batches of 32,
  and replaces the whole index in one call to `replaceAll`. Add a new
  skip-relevant signal to all four checked fields, not just some of them.
- `CatalogEmptyError` is defined once, in `search-cards.ts`, and reused
  (imported, never redefined) by every other use case that needs it
  (`IndexCatalog`, `AskQuestion`) so `error instanceof CatalogEmptyError`
  works regardless of which use case threw it.

## Hybrid question answering (`AskQuestion`)

- `src/domain/rank-fusion.ts`'s `fuseRanks(lists, k = 60)` is reciprocal
  rank fusion: a pure function, domain layer, no I/O. It scores each id by
  `Σ 1 / (k + rank)` over the lists it appears in (1-based rank), sorted by
  score descending then id ascending. Note `1/x` is convex: an id ranked
  well by every list does not necessarily win over one ranked at the very
  top of just one list and poorly by another (real RRF behavior, not a bug
  — see the "sorts by score descending" test).
- `AskQuestion` (`src/application/use-cases/ask-question.ts`) retrieves two
  ranked candidate lists — up to 200 nearest vectors from `CardVectorStore`
  (embedding the raw question, full natural language, unfiltered), and up
  to 200 cards from an OR-mode (`textMode: 'any'`) full-text search over
  `extractQuestionTerms(question)` (`src/domain/question-terms.ts`; the
  extracted terms only, joined with a space, never the raw question text)
  — fuses them with `fuseRanks`, then reloads exactly those fused ids
  through one more `repository.search({ ids, ...filters })` call to apply
  structured filters and get full `Card` objects; a candidate that call
  doesn't return (filtered out) is dropped from the final result.
  `extractQuestionTerms` exists because FTS OR-mode matches on any single
  term: a raw Spanish function word (e.g. "la", "a") can otherwise collide
  with an unrelated English card name (`Live☆Twin Lil-la`, matched by
  `la`/`a`) and get lifted into the fused top ranks by sheer word overlap.
  When no terms survive extraction, the text leg is skipped entirely
  (vector-only fusion) rather than sending an empty/near-empty query.
  That reload's own `limit` is the *candidate* count, not the user's
  requested `--limit` — slicing to the user's `limit` (1..50, default 10)
  happens last, in JS, after reordering by fused score, so a large filtered
  candidate set is never truncated before the real ranking is applied.
  Errors: `CatalogEmptyError`/`InvalidSearchQueryError` (reused from
  `search-cards.ts`), `VectorIndexMissingError` (no index built),
  `VectorIndexStaleError` (index built for a different catalog version than
  the one currently synced).
- `SearchQuery.ids`/`textMode` and `search-sql.ts`'s `ids` clause exist
  specifically for this candidate-reload step; an explicit empty `ids: []`
  matches nothing (`1 = 0`), never "unrestricted" — do not special-case an
  empty array as "no ids filter".
- `extractQuestionTerms` never tries to translate Spanish game jargon into
  English card wording (out of scope, would need real NLP); it only strips
  function words and short/meta tokens. Real game vocabulary that happens
  to double as an everyday word (`search`, `add`, `destroy`, ...) stays out
  of `QUESTION_STOPWORDS` deliberately — add a new stopword only when it is
  never meaningful Yu-Gi-Oh text on its own.
- `buildFtsMatch`'s `operator: 'or'` (`fts-match.ts`) is what makes a
  natural-language question tolerant of missing terms: every word being
  optional (OR) instead of mandatory (AND, `search`'s default) is what lets
  "ritual monster hand" match text containing only some of those words.
- CLI: `search` and `question` share their structured filter options
  (`--type`, `--frame`, `--race`, `--attribute`, `--archetype`, the numeric
  ranges, `--format`, `--ban-tcg`/`--ban-ocg`, `--effect`/`--no-effect`) via
  `src/adapters/cli/filter-options.ts`'s `addFilterOptions`/
  `buildFilterQuery`. Add a new shared filter there, not by duplicating the
  option list in both command files.

## Interactions (`FindInteractions`)

- Candidate + predicate rule: `deriveInteractionQueries` (`interaction-queries.ts`)
  turns a card's name, archetype, and monster properties into cheap,
  high-recall FTS phrase queries (`CardRepository.search`); a pure domain
  predicate, `findInteractionEvidence` (`interaction-evidence.ts`) for the
  first three groups or `matchesSpec` (`outgoing-effects.ts`) for the
  `it_*` groups, then re-checks each candidate's own `description` and
  decides real precision, producing the human-readable evidence sentence.
  FTS never decides precision by itself (no stemming, cannot check a
  `Level N or higher` window); the predicate is what keeps false positives
  out.
- Seven groups, always present in this order, with distinct evidence
  semantics: `mentioned_by_name`/`mentioned_by_archetype` (a sentence in the
  **candidate's** text quoting the source's exact name/archetype in double
  quotes); `enabled_by_properties` (a sentence in the **candidate's** text
  referencing the source's Attribute, Race, a satisfied Level/Rank window,
  or an applicable Extra Deck/Tuner frame — ranked by
  `matchedProperties.length` so the most-constrained match wins);
  `it_searches`/`it_summons`/`it_sets` (the **source's own** sentence that
  names the candidate as a target, parsed by `parseOutgoingEffects`);
  `it_requires` (the **source's own** sentence that names a requirement,
  parsed by `parseRequirements`). `candidate.id === source.id` is never a hit
  in any group.
- `unresolved` lists a group's raw spec text the parser could not resolve to
  any structured field (name/archetype/attribute/race/level/frames/mentions);
  it keeps every parsed effect visible even when precision isn't possible,
  instead of silently dropping it or manufacturing a huge low-value hit
  group. `truncated: true` on a group means at least one of its candidate
  queries hit the 500-candidate pool cap (`CANDIDATE_LIMIT` in
  `find-interactions.ts`), so `total`/`hits` are a lower bound, not a
  confirmed complete count for that group.
- `hasStructuredField` (`outgoing-effects.ts`) is what enforces that a bare
  `kind` (`monster`, `spell`, `trap`, `spell/trap`, or `card`) alone never
  counts as a structured constraint — every kind is exactly as unconstrained
  on its own as no field at all (`Spell/Trap` alone still matches every
  Spell and every Trap in the catalog). A spec with only `kind` (and `raw`)
  always goes to `unresolved`, never to a search.
- `mentions` (`TargetSpec.mentions`, `outgoing-effects.ts`) is a fourth kind
  of structured constraint: the exact quoted card name a matching candidate's
  own `description` must itself contain (`matchesSpec`:
  `card.description.includes(\`"${mentions}"\`)`; `toSearchQuery`: the quoted
  name as a `text` candidate phrase via `quotePhrase`, a helper moved to this
  domain module — from its previous private copy in `find-interactions.ts` —
  so both build FTS phrase text identically). Two grammars produce it, both
  in `parseTargetSpec`'s per-fragment parsing: (a) `<kind> that
  (specifically )?(lists|mentions|list|mention) (the card )?"X"( in its
  text)?` right after the kind's noun keyword (`Dark Magical Curtain`'s own
  `Spell/Trap that mentions "Dark Magician"`; `Magician's Rod`'s trailing
  `"...to your hand, that specifically lists the card 'Dark Magician' in its
  text."`, captured by `SEARCH_PATTERN`'s optional trailing group since it
  falls after "to your hand" and appended to the last spec fragment before
  parsing); (b) the back-reference form `<kind> that mentions it` /
  `mention it`, resolved by `collectMatches` (not `parseTargetSpec`, which is
  a pure per-fragment function with no knowledge of siblings) against the
  previous fragment's own resolved `name` in the same compound spec (`Dark
  Magician of Destruction`'s `"Dark Magician" or 1 card that mentions it` →
  second fragment `{ kind: 'card', mentions: 'Dark Magician' }`).
- `parseRequirements` (`src/domain/requirement-specs.ts`, pure, reuses
  `parseTargetSpec`/`hasStructuredField` from `outgoing-effects.ts` rather
  than duplicating the grammar) parses what a card demands instead of what it
  does, as `OutgoingEffect[]` with `from: []` and action `material` or
  `condition` (`OutgoingAction`'s two requirement values). Three sources: (1)
  an Extra Deck material line — the first line of `description`, only for a
  Fusion/Synchro/Xyz/Link card, only when it starts with a count or a quoted
  string and doesn't contain "Summon" (a Summoning-condition line, not a
  material line) — split on ` + ` into one spec per part, each with its
  leading count stripped (`Elemental HERO Clay Guardian`'s `1 "Elemental
  HERO" monster + 1 Warrior monster` → an archetype spec and a race spec;
  `Stardust Dragon`'s `1 Tuner + 1+ non-Tuner monsters` → a frames spec and a
  spec that stays `raw`-only, since "non-Tuner" isn't a noun keyword
  `parseTargetSpec` recognizes); (2) an in-text material/cost clause —
  `(by )?(banishing|banish|Tributing|Tribute|using|sending|send|discarding|
  discard) <count> <spec> (you control|from your <zone(s)>|as (Fusion/
  Synchro/Xyz/Link )?material)`, the spec captured lazily up to the first
  terminator (`Dark Magician of Destruction`'s `by banishing 1 Level 6 or
  higher DARK Spellcaster monster you control as material` → `{ level: {min:
  6}, attribute: 'DARK', race: ['Spellcaster'], kind: 'monster' }`); (3) a
  `you control` condition — `(If|While|When|if|while|when) you control
  <spec>` up to the first `,`/`:`/`;`/`.`/end, never matching "your opponent
  controls" (a different subject) or "you control no ..." (a negative
  lookahead; never a requirement of the source's own) — a top-level ` or `
  inside the captured text splits into two alternative specs only when BOTH
  halves individually resolve to a structured field (`"Diabellstar" monster
  or "Sinful Spoils" Spell/Trap`), so an "or" `parseTargetSpec` already
  consumes internally (a Level window's "or higher", a race alternative) is
  never mis-split.
- Extra Deck summon verbs: `SUMMON_PATTERN` also matches `Fusion|Synchro|
  Xyz|Link|Ritual Summon <count> <spec> from your <zones>` as a `summon`; a
  trailing ` as (Fusion |Synchro |Xyz |Link )?material` before the zone is
  stripped before `parseTargetSpec` (Branded Fusion's `Fusion Monster that
  mentions "Fallen of Albaz" as material from your Extra Deck`).
- Mentions across a zone: `requirement-specs.ts`'s in-text cost clause folds
  `<spec> from your <zone> (to the GY)? that mentions "X"` back into
  `<spec> that mentions "X"` (`foldZoneBeforeMentions`) so Mirrorjade's `send 1
  Fusion Monster from your Extra Deck to the GY that mentions "Fallen of
  Albaz"` keeps `mentions` instead of degrading to `frames: ['Fusion']`.
- Zone precision: `effectAllowsCard(effect, card)` (`outgoing-effects.ts`,
  pure) rejects a Fusion/Synchro/Xyz/Link card for a search/summon/set whose
  `from` zones are non-empty and only `hand`/`Deck`; `GY`/`banished`/`field`/
  `Extra Deck` zones and empty zones (requirements) keep matching. It is
  applied in BOTH `extractEdges` and `FindInteractions`' `it_*` groups on top
  of `matchesSpec`; never re-implement it per consumer.
- Extending the parser: a new PSCT sentence pattern (a new verb, a new zone
  wording, a new qualifier grammar) goes in `src/domain/outgoing-effects.ts`
  (its regex patterns, `parseTargetSpec`, `toSearchQuery`, `matchesSpec`) —
  exported for reuse by `requirement-specs.ts` rather than duplicated there.
  A new property worth searching for (a new frame word, a new kind of
  attribute/race phrasing) needs matching changes in **both**
  `src/domain/interaction-queries.ts` (the candidate phrase to derive) and
  `src/domain/interaction-evidence.ts` (the predicate that confirms it and
  labels it in `matchedProperties`) — a candidate phrase with no matching
  predicate clause never produces a hit.
- Layer rule: `FindInteractions` (`application/use-cases/find-interactions.ts`)
  only calls `CardRepository.search`/`findById`/`findByName`/`countCards`
  with a `SearchQuery`; it never builds SQL or FTS syntax itself, and the
  domain predicates it calls (`findInteractionEvidence`, `matchesSpec`,
  `parseOutgoingEffects`, `parseRequirements`) are pure functions over
  already-loaded `Card` objects, with no I/O.

## Card graph (`extractEdges`, `BuildCardGraph`)

- `src/domain/card-edges.ts`'s `extractEdges(cards)` (pure) turns the whole
  catalog into a directed `CardEdge[]` (`{ srcId, dstId, kind, evidence,
  confidence }`), direction always "src leads to dst". Three sources, reusing
  the same parsers `FindInteractions` uses rather than a second grammar: (a)
  `parseOutgoingEffects` — each structured spec's action maps 1:1 to an edge
  kind (`search` → `searches`, `summon` → `summons`, `set` → `sets`), edge
  `owner -> match`; (b) `parseRequirements` — a `material` spec becomes
  `material_for`, a `condition` spec becomes `enables`, edge `match ->
  owner` (reversed, since the match satisfies the owner's own requirement);
  (c) exact name quotes — independent of any parsed effect, every `"X"` in a
  card's own `description` where `X` is another stored card's exact name
  becomes `X -> card`, kind `mentions`, confidence `0.3` — this is what
  produces `Dark Magician -> Magician's Rod` from Magician's Rod's own
  `"...that specifically lists the card 'Dark Magician' in its text."`,
  independent of the `it_searches`-style spec parsing in (a)/(b).
- Confidence by extraction path (`confidenceOf`): an exact `name` spec is
  `1.0`; an `archetype` spec or a `mentions` field (the target itself must
  quote a given name) is `0.9`; every other structured field
  (attribute/race/level/frames, alone or combined) is `0.7`; the (c)
  name-quote `mentions` edge kind is always `0.3`. `hasStructuredField`
  (imported from `outgoing-effects.ts`, never redefined) is what decides
  whether a spec becomes an edge at all — a bare `kind` alone (e.g. Cyberse
  Contract Witch's Link material `2 monsters with the same Type`) counts
  toward `EdgeExtractionReport.unresolvedSpecs`, never an edge.
- Candidate matching never scans the whole catalog per spec: `extractEdges`
  builds four in-memory indexes once per call (`byName`, `byArchetype`,
  `byAttribute`, plus `monsters`/`spells`/`traps` lists) and
  `selectCandidates` picks the narrowest one a spec's fields allow (name →
  a single card; archetype/attribute → their index; a bare `kind` → one of
  the three lists; a `mentions`-only spec with no other field → every card,
  since nothing narrower applies), then `matchesSpec` does the real
  precision check on whatever pool comes back. A spec whose confirmed match
  count exceeds `BROAD_SPEC_THRESHOLD` (500) is not materialized at all
  (counted in `broadSpecsSkipped`) — e.g. a generic Fusion material
  fragment like `1 LIGHT or DARK monster` matches thousands of cards
  catalog-wide and would make the graph enormous for no precision gain; a
  future path search re-parses a spec like this at query time instead of
  relying on a stored edge for it.
- `EDGE_EXTRACTOR_VERSION` is 6 (see its doc comment in `card-edges.ts` for
  each bump): v6 adds the `sends` edge kind (see "Path search"); v2 added the Extra Deck summon verbs, the mentions across a zone,
  and `effectAllowsCard` (see "Interactions"); v3 the `N or more` material
  counts; v4 a sentence-initial capitalized `Add` in `SEARCH_PATTERN`
  (Fiendsmith's Tract); v5 drops edges whose activation condition is
  impossible in your own combo. Any older graph is rebuilt on the next `graph`.
- Dedup and determinism: edges are deduped by `(srcId, dstId, kind)`,
  keeping the highest-confidence one; on a confidence tie, the more specific
  spec (more structured fields — see `specificityOf`) wins, e.g. Dark
  Magician of Destruction's generic Fusion material fragment (`1 LIGHT or
  DARK monster`, attribute only) loses to its own in-text cost clause
  (`Level 6 or higher DARK Spellcaster monster`, level + attribute + race)
  for the very same `Diabellstar the Black Witch -> Dark Magician of
  Destruction` `material_for` edge, even though both resolve to the same
  `0.7` tier. The final `edges` array is always sorted by `srcId`, then
  `dstId`, then `kind`, so the same catalog always produces byte-identical
  output. No self edges, ever (Magician's Rod's own `"...once per turn"`
  clause quoting its own name is never a `mentions` edge to itself).
- `EDGE_EXTRACTOR_VERSION` (bump whenever a change to this module or to the
  `outgoing-effects.ts`/`requirement-specs.ts` grammar it builds on changes
  which edges a rebuild produces) and the catalog version together decide
  whether `BuildCardGraph` (`application/use-cases/build-card-graph.ts`)
  skips a rebuild, the same shape as `IndexCatalog`'s skip check: `force`
  bypasses it; otherwise skip only when the stored `GraphStatus` already
  matches the current catalog version, `EDGE_EXTRACTOR_VERSION`, and
  `edgeCount > 0`. `CatalogEmptyError` (reused from `search-cards.ts`, never
  redefined) when the catalog has never been synced. Progress events fire
  for `loading` (`repository.listAll()`), `extracting` (`extractEdges`), and
  `storing` (`graphStore.replaceAll`), in that order.
- `GraphStatus.catalogVersion` is a plain `string` (not a `CatalogVersion`
  object, unlike `CardVectorStore`'s `VectorIndexStatus.catalogVersion`):
  `BuildCardGraph`'s `encodeCatalogVersion` builds it as
  `JSON.stringify({version, updatedAt})`, the exact same shape
  `SqliteCardVectorStore` already persists as its own
  `embedding_catalog_version` meta value, so both derived stores' stored
  strings are directly comparable/reusable. `SqliteCardGraphStore` never
  parses or re-encodes this string itself — it is opaque to the store, only
  meaningful to `BuildCardGraph` and to `graph`'s CLI text output (which
  parses it back out for display).
- `SqliteCardGraphStore` (`adapters/sqlite/sqlite-card-graph-store.ts`)
  implements `CardGraphStore` over the fixed-shape `card_edges` table
  (schema v4). Unlike `card_vectors` (derived, model-dependent, dropped and
  recreated by `replaceAll` itself), `card_edges`'s shape never changes
  across a rebuild, so it is a real migration, not something `replaceAll`
  recreates. `replaceAll` deletes and re-inserts every row and upserts three
  `meta` keys (`graph_catalog_version`, `graph_extractor_version`,
  `graph_edge_count`) inside one transaction. `outgoing`/`incoming` chunk
  their `IN (...)` id lookups at 500 ids per statement (`ID_CHUNK_SIZE`);
  an empty id list short-circuits to `[]` without touching the database.
- The graph is always built from `CardRepository.listAll()` with the pure
  predicates, never through the capped `search` (which caps candidates at
  500 per query and can drop valid hits for common properties — see the
  `it_searches`/`it_summons`/`it_sets` `truncated` note above); this is what
  keeps the stored graph complete regardless of FTS ranking.

### Path search (`FindPaths`)

- `FindPaths` (`application/use-cases/find-paths.ts`) is a bounded forward
  beam search over `CardGraphStore.outgoing`, level by level up to
  `maxSteps` (default 4, 1..6), dropping edges below `minConfidence`
  (default 0.5, so the `0.3` name-quote `mentions` edges are off unless
  lowered), never repeating a card within one path. It reads cards only
  through `CardRepository` (`findById`/`findByName`/`search({ ids })`, ids
  chunked at 500) and never builds SQL. A path's score is the product of its
  step confidences; ranking is score descending, then fewer steps, then the
  step destination ids, so output is deterministic; at most `limit` (default
  10, 1..50) paths are returned.
- Board model and query-time generic step: stored edges never include broad
  specs, so the final step into `to` is computed at query time against a
  *board*, the monsters the path has put on the field. `Partial` carries
  `board` ids and `normalSummonUsed`; `advanceBoard` applies one transition
  per step: the start card if a monster; `summons` adds its destination;
  `sends` puts its destination in the GY (see "GY zone" below);
  `searches` adds a Main Deck monster of Level <= 4 once per path (the Normal
  Summon; higher Levels stay in hand); `material_for` adds its destination and
  removes its source; `enables`/`mentions`/`sets` change nothing. A step
  whose evidence pays its own card off the field as a cost (`You can Tribute
  this card; ...`, `costRemovesSelfFromField` in `domain/effect-costs.ts`:
  only the text before the first `;`, never a cost paid from the GY or hand)
  also removes its source from the board, in `storedStep`, material summons,
  and `seedFromPrefix` alike. A stored `material_for` step is taken only
  when its source is on the board (a card left in hand is never a material).
- Activation conditions (`domain/activation-conditions.ts`,
  `parseActivationCondition`, pure): the clause before a sentence's first
  `:` is classified as `impossible` (an opponent's attack/summon/activation,
  a battle, the Battle Phase/Damage Step, the opponent's turn), board `specs`
  (`while a X is on the field`, `If/While you control a X`, the latter via
  `requirement-specs.ts`'s exported `controlConditionSpecs`, never a second
  grammar), `emptyBoard` (`you control no monsters`), and `unrecognized`
  leftover text. A clause is impossible only when every top-level `or`
  alternative is (after dropping `except by battle`, `even/except during
  the Damage Step`), so `sent to the GY by card effect, or by being destroyed
  by battle` stays possible. The source's own summon/send/discard triggers, `(Quick
  Effect)`, `Once per turn`, and Main/Standby/End Phase timing are neutral.
  `extractEdges` drops a search/summon/set whose condition is impossible
  (extractor v5). `FindPaths`' `storedStep` checks `conditionHolds` against
  the board for `searches`/`summons`/`sets` (never taken when it fails) and
  multiplies an `unrecognized` step's confidence by `0.8`; the path score
  uses the step's own confidence.
- `sends` edges: `parseSendEffects` (`outgoing-effects.ts`, pure) reads `send
  <count> <spec> from your <zones> to the GY` as a `send` effect, kept only
  when the zones include the Deck or Extra Deck (a hand/field send is a cost).
  It is deliberately not part of `parseOutgoingEffects`, so `FindInteractions`'
  `it_*` groups never see it; `extractEdges` maps it to the `sends` kind
  (`owner -> match`, same confidence tiers, `effectAllowsCard`, and
  impossible-condition drop as search/summon/set).
- Hand costs (`costPaysSelfFromHand`, `domain/effect-costs.ts`): an effect of
  a `CONDITIONAL_KINDS` step (`searches`/`summons`/`sets`/`sends`) whose cost
  part is `discard this card` or `send|banish|shuffle|return|Tribute this card
  from your hand` is activated from the hand. `payFromHand` (`find-paths.ts`)
  returns `null` for a source an effect put on the field, takes a source in
  `Board.assumed` (the start card, the Normal Summon of a searched card) back
  off the field (freeing `normalSummonUsed`), and removes it from the hand;
  the step's condition is checked against that board, so the source never
  counts as its own `you control` monster. Applied by `storedStep`,
  `advanceBoard` and `summonWithMaterials`, so replay stays identical.
- GY zone: `Board.gy` holds the cards the path put in the GY: a `sends`
  destination, a source whose own-card cost is `Tribute|discard|send this
  card` (`costSendsSelfToGy`), and the materials of a non-Xyz summon. `place`
  removes a card from it. On a `sends` step, `revive` puts the sent monster on
  the board when `gySummonOf(dst)` (`self-summon.ts`: `this card is in your
  GY ...: ... Special Summon this card`, usable condition, cost either absent
  or `shuffle|banish|return 1 other <spec> from your GY`, anything else fails
  closed) holds and another monster in `Board.gy` matches the cost spec; that
  monster leaves the GY. A source in `Board.gy` acts only from there: a
  monster through `monsterActsFromGy` (`effect-costs.ts`: a GY self cost, or
  a clause about being in or sent to the GY), a Spell/Trap through
  `activatesFromGy`; it is never the card a no-material-line target's
  generic check runs against. Not modeled: GY revivals of cards that reached the GY any
  other way than a `sends` step, costs that banish other cards from the GY
  (Highness Archfiend), Extra Deck lock-outs, and the board of the middle
  segments of a `--via` search (each starts from its waypoint alone).
- Self-summoning extenders (`domain/self-summon.ts`, `selfSummonOf`, pure):
  a monster that Special Summons itself from the hand (a trigger, an
  ignition, or an inherent `If X, you can Special Summon this card (from your
  hand)`, whose leading clause is read as a trigger condition) or when
  discarded/sent from the hand to the GY (`discard`, Fabled Lurrie). A summon
  onto the opponent's field, a GY revival, and one whose condition is
  impossible or unrecognized are ignored (fail closed). In `advanceBoard`, a
  searched Main Deck monster that summons itself (a `discard` trigger only
  when the search evidence also discards, Fiendsmith's Tract) enters the board
  **without** spending the Normal Summon, if its condition holds on the
  board. Not modeled: costs paid from the hand (Weiss) and resolution side
  effects (Berserk Archfiend destroying its targets). `deck-roles.ts`'s
  `extender` heuristic is unchanged.
- Intermediate material steps: a stored `material_for` edge whose evidence is
  the destination's own material line (`parseMaterialRequirement(dst).line`)
  is taken only when `matchMaterials` covers the whole line from the board;
  the step names its `materials` and they leave the board for the summoned
  monster (`boardMaterialSummon`, replayed by `seedFromPrefix`).
- Hand and GY: `Board` also carries `hand` (searched monsters that reached
  neither the field nor a self summon) and `gyUsed`. A material summon whose
  evidence takes materials `from your hand`/`hand or field` matches against
  field + hand and consumes from both (`summonWithMaterials`). A Spell/Trap
  already visited by the path may act again through an edge whose cost is
  `banish this card from your GY` (`activatesFromGy` in
  `domain/effect-costs.ts`), once per path (`gySources`/`usableFrom` in
  `searchSegment`, `spendGyEffect`); such a step's `from` is that card, not the
  previous step's destination.
- Tie-break: `rankPaths` orders equal scores by the final board (more
  monsters first, then a free Normal Summon), read from `finalBoards`, a
  `WeakMap` filled by `close()` through `replayStep`, so `CardPath`/the MCP
  schema stay unchanged; `seedFromPrefix` replays with the same `replayStep`.
- Material summon effects: a stored `summons` edge whose evidence is a
  `Fusion|Synchro|Xyz|Link Summon <count>` effect taking materials from the
  hand or field (Fiendsmith's Tract) is checked at query time by `storedStep`,
  both when expanding and as a final step: `matchMaterials(board,
  parseMaterialRequirement(dst))` must succeed, the step gets `materials`, and
  those monsters leave the board for the summoned one; otherwise the edge is
  never taken. Effects naming a Deck, GY, or banished material source (Branded
  Fusion, Fiendsmith's Sequence) stay unchecked, since the board does not model
  those zones; the hand is not modeled either, so hand-only materials fail
  closed. `seedFromPrefix` replays the same consumption for `--via`. The
  stored graph is unchanged (no extractor bump).
- Full-material rule: when `parseMaterialRequirement(to)`
  (`domain/material-requirements.ts`, sharing `splitMaterialLine` with
  `parseRequirements` so line detection never diverges) is non-null, the
  generic step comes from `matchMaterials(board, requirement)` and is
  accepted only if distinct board monsters cover every fragment (`1`, `2`,
  `1+`, `up to N`; `non-Tuner` excludes `Tuner` typelines; a bare fragment
  still means "a monster", so Spells/Traps never count) and a Synchro's
  chosen Levels sum exactly to the target's Level (Xyz/Link: count and
  per-fragment filters only; Fusion: fragments only). No partial credit.
  The step has `kind: 'generic'`, evidence = the material line, confidence
  `0.7` when every used fragment has a structured field or is `non-Tuner`, else `0.5`, and
  `materials: PathCardRef[]` (`PathStep.materials`, mirrored by
  `pathStepSchema`, printed by `formatPath` as `[materials: A + B]`). Stored
  `material_for` edges into `to` whose evidence is that same material line
  are not final-step candidates (single fragment); other stored edges and the
  generic match still compete by confidence.
- Targets without a material line (e.g. a Fusion whose cost clause is
  `by banishing 1 ... you control`) keep the single-card check over
  `parseRequirements(to)` with `matchesSpec`, confidence `0.7` structured /
  `0.5` bare kind, Spell/Trap `material` kinds skipped, and a spec with
  neither a kind nor a structured field never matches (fail closed).
- Via seeding: the last segment's `searchSegment` receives `seeds`, one
  `Partial` per combined prefix (steps, score, visited, board replayed with
  `advanceBoard`); each seed's remaining budget is `maxSteps - steps.length`,
  and the old prefix x tail combine is gone for that segment.
- Pruning and last-level check: with a material requirement, `canComplete`
  drops a new partial whose `missingMaterials(board, requirement)` exceeds
  `maxSteps - steps.length - 1` (each step adds at most one monster, the final
  step none) before it counts toward `explored`; `missingMaterials`
  (`material-requirements.ts`) ignores the Synchro Level sum, so it is a lower
  bound only. A partial with one step left is final-checked on arrival
  (`admit` + `close`, using the stored edges into `to` from one
  `graphStore.incoming([to.id])` call) and never joins the beam, so `truncated`
  reflects only a real cut among expandable partials. Targets without a
  material line are unchanged. Tradeoff: a stored (non-material) edge from a
  card that is later pruned can no longer close the path.
- Non-goals: Tribute Summons, Link rating arithmetic, Pendulum Summons,
  hand-trap/"already in hand" assumptions (no `--assume`), any rules
  simulation. When a stored edge and a generic match both reach `to` from the
  same partial path, only the higher-confidence one becomes the final step.
- Bounds: `BEAM_WIDTH` (2000 best partial paths kept per level) and
  `MAX_EXPLORED` (50,000 stored-edge expansions per search); hitting either
  sets `truncated: true`. On the real catalog the path space around hubs
  such as Dark Magician is huge, so a long, low-score line (e.g. the 5-step
  Diabellstar -> Dark Magician of Destruction -> Magician's Rod -> Dark
  Magical Curtain -> Dark Magician -> Cyberse Contract Witch, score 0.198)
  can be cut by the beam and sits far below the top 50 by score even when
  found. Do not raise the bounds to chase one line without measuring; use
  waypoints (below) instead.
- Waypoints (`FindPathsInput.via`, CLI `--via`, MCP `via`): an ordered list
  of `CardRef`s the path must pass through. `FindPaths.execute` resolves
  them like `from`/`to` (`CardNotFoundError` on a miss), rejects with
  `InvalidSearchQueryError` a waypoint that is not exactly one of id/name,
  equals `from`/`to`, repeats, or whose count exceeds `maxSteps - 1`, then
  runs the private `searchSegment` (the same beam search as without `via`)
  once per segment (`from -> v1`, ..., `vn -> to`). Segment `i` gets
  `maxSteps - (segments remaining after it)` steps so later segments keep at
  least one step each; `maxSteps` is the total budget of the combined path.
  Only the last segment may end in a generic step (`allowGeneric`): a
  generic match is computed against `to`'s own requirement specs, so it is
  meaningless for a waypoint, which is reached through stored edges only.
  Each segment keeps its best `SEGMENT_PATH_LIMIT` (500) paths per step
  count (`topPerLength`; ranking by score alone would let long paths crowd
  out short ones that still fit the remaining budget), and the combined
  prefixes are trimmed the same way after each segment. Combinations that
  repeat a card across segments or exceed `maxSteps` are skipped; the score
  is the product of every step confidence, ranked with `rankPaths`.
  `explored` sums the segments, `truncated` is true if any segment
  truncated, and each segment has its own `BEAM_WIDTH`/`MAX_EXPLORED`.
  Without `via` the single segment's result is returned unchanged. Format
  legality applies to every waypoint. The MCP schema caps `via` at 5.
- Format: `format` (case-insensitive) must be in `Card.formats` for every
  card on a path, endpoints included (an illegal endpoint returns zero
  paths), and under `tcg`/`ocg` a card Forbidden on that banlist is never
  expanded into.
- Errors: `CatalogEmptyError`, `InvalidSearchQueryError`, and
  `CardNotFoundError` are reused (never redefined); `GraphMissingError` (no
  graph built) and `GraphStaleError` (the stored `GraphStatus.catalogVersion`
  differs from `encodeCatalogVersion` of the local catalog version, exported
  from `build-card-graph.ts`) mirror `AskQuestion`'s
  `VectorIndexMissingError`/`VectorIndexStaleError`.
- CLI: `path <from> <to>` (`adapters/cli/commands/path.ts`) takes names or
  numeric ids and passes `--max-steps`/`--min-confidence`/`--limit`/`--format`
  through as typed input; it is registered in `program.ts` and wired only in
  `composition/container.ts`.

## MCP adapter

- `src/adapters/mcp/server.ts`'s `buildMcpServer(deps)` registers ten
  tools (`catalog_status`, `catalog_sync`, `catalog_index`, `search_cards`,
  `get_card`, `ask_question`, `card_interactions`, `catalog_graph`,
  `card_paths`, `deck_analyze`) over
  `@modelcontextprotocol/sdk`'s `McpServer`.
  No behavior lives here: every handler calls the matching use case and
  returns `{ content: [{ type: 'text', text: JSON.stringify(result) }],
  structuredContent: result }` via the shared `textResult` helper. It imports
  only `application`/`domain` (and the SDK/zod) — never a concrete adapter —
  same as the CLI adapter. `card_interactions` follows the exact same rules
  as every other tool: it validates "exactly one of id or name" the same way
  `get_card` does, builds its `filters` argument by spreading the remaining
  parsed arguments (no translation layer), and lets a thrown domain error
  propagate uncaught. `card_paths` validates "exactly one of `fromId`/
  `fromName`" and "exactly one of `toId`/`toName`" the same way (a plain
  `Error`, before the use case runs), then maps them to
  `FindPathsInput.from`/`to` (`{ id }` or `{ name }`) and spreads the
  remaining arguments (`maxSteps`, `minConfidence`, `limit`, `format`,
  `via`) straight through (`via` is an array of up to 5 `{ id?, name? }`
  objects; the use case validates each is exactly one of id/name); `catalog_graph` wraps `BuildCardGraph.execute({ force })`.
- `deck_analyze` takes exactly one of `url` (via the injected `DeckSource`),
  `ydk` (`parseYdk`), `list` (`parseDeckText`) or `deck` (a structured
  `{ name?, main, extra?, side? }` whose entries are exactly one of id/name,
  `copies` default 1), validated with plain `Error`s before the use case runs;
  `format`, `includeSide` and `tags` (`z.enum(DECK_ROLES)` values) pass
  straight to `AnalyzeDeck`. `deckAnalyzeResultShape` carries the
  `z.ZodType<AnalyzeDeckResult>` drift check; role counts and edge kinds are
  built from `DECK_ROLES`/`EDGE_KINDS`, never retyped. `BuildMcpServerDeps`
  gains `analyzeDeck` and `deckSource`, wired in `container.ts`.
- `src/adapters/mcp/schemas.ts` holds every tool's zod raw shapes (a
  `Record<string, ZodType>`, not a `z.object(...)`, since that's what the
  SDK's `registerTool` config expects for `inputSchema`/`outputSchema`).
  `cardShape` mirrors `Card` field-for-field; `cardSchema: z.ZodType<Card> =
  z.object(cardShape)` is a compile-time drift check (a `Card` field renamed
  or removed without updating `cardShape` fails to compile) — prefer this
  pattern over hand-maintaining a second, untyped copy of a use-case's result
  shape. `searchFiltersShape` is shared by `search_cards`, `ask_question`,
  and `card_interactions` and matches `SearchQuery`'s filter fields
  one-for-one so parsed arguments spread directly into a
  `Partial<SearchQuery>`/`AskQuestionFilters`/`FindInteractionsInput.filters`
  without a translation layer. `findInteractionsResultShape`,
  `outgoingEffectShape`, and `targetSpecShape` mirror `FindInteractionsResult`,
  `OutgoingEffect`, and `TargetSpec` the same way, each with its own
  `z.ZodType<...>`-annotated drift check
  (`findInteractionsResultSchema`, `outgoingEffectSchema`,
  `targetSpecSchema`). `catalogGraphOutputShape`/`findPathsResultShape`
  mirror `BuildCardGraphResult` and `FindPathsResult` with
  `catalogGraphResultSchema`/`findPathsResultSchema` drift checks; the edge
  `kind` enums derive from the domain's `EDGE_KINDS` (`card-edges.ts`, which
  also defines `EdgeKind`), never retyped — a step's `kind` is those seven
  values plus `'generic'`.
- Errors are never caught and reformatted: a thrown domain error (or a
  handler's own validation error, e.g. `get_card`'s "exactly one of id or
  name") propagates and the SDK maps it to `{ isError: true, content: [{
  text: error.message }] }` automatically — the same contract the CLI's
  `program.error(message, { exitCode: 1 })` gives, just shaped for MCP.
  Invalid arguments (e.g. `search_cards`'s `limit: 999`) are rejected by the
  SDK's own zod validation before the handler runs.
- Progress: `catalog_sync`/`catalog_index`/`catalog_graph` (stages `loading`/
  `extracting`/`storing`, progress 1..3 of 3) only send `notifications/progress`
  when the incoming request carries `extra._meta?.progressToken` (the MCP
  SDK's `Client.callTool(params, resultSchema?, { onprogress })` auto-injects
  this token when `onprogress` is given — no manual `_meta` needed
  client-side). Each stage/batch callback pushes
  `extra.sendNotification(...)` onto a `pending` array and the handler
  `await Promise.all(pending)`s them before returning, so delivery isn't
  racing the tool result.
- The stdio server must never write anything but protocol frames to stdout;
  `src/adapters/cli/commands/mcp.ts`'s action never writes to stdout in
  either its success or (there is no failure) path, and resolves only once
  the transport's `onclose` fires, so `run()` closes the container only
  after the client disconnects (no `process.exit()`).
- Layer rule: the CLI adapter must not import the MCP adapter.
  `program.ts`/`commands/mcp.ts` receive `createMcpServer: () => McpServer`
  and `createTransport: () => Transport` as injected dependencies (only SDK
  types, never `../mcp/server.js`); `composition/container.ts` is the only
  place that imports `buildMcpServer` and wires the real
  `StdioServerTransport`. This is also what makes `commands/mcp.ts` testable
  with a fake transport object (`{ onclose }` triggered manually) instead of
  real stdio.

## Deck analysis (`AnalyzeDeck`)

- Inputs: a `.ydk` file (`parseYdk`), a plain card list (`parseDeckText`) or a
  `https://ygoprodeck.com/deck/<slug>-<id>` URL, fetched through the
  `DeckSource` port (`YgoprodeckDeckSource`). All produce a `DeckList` of
  `{ ref: {id} | {name}, copies }` entries per section.
- Resolution (`AnalyzeDeck`): every ref resolves through `CardRepository`
  (`findById` also matches alternate-art ids, `findByName` is exact); a miss
  is `CardNotFoundError`. Extra Deck cards listed in main move to extra
  (`isExtraDeckCard`), and duplicate cards within a section merge their
  copies. The use case never builds SQL.
- The side deck is excluded from the graph and roles by default; `includeSide`
  adds it to the pool. Section counts and statistics always cover all three.
- Legality is reported as `DeckStats.violations` (copy limit, Forbidden,
  not legal in `format`, section size, wrong section) and never thrown.
- `buildDeckGraph` (`domain/deck-graph.ts`) runs `extractEdges` over the unique
  card pool with no confidence floor; at deck scale a broad spec matches a
  handful of cards, so the catalog graph's `BROAD_SPEC_THRESHOLD` cutoff does
  not apply. `materialOptions` lists, per Extra Deck card, each material
  fragment with its deck candidates plus one `example` validated with
  `matchMaterials` (Synchro Level sums included), bounded by
  `MAX_EXAMPLE_ASSIGNMENTS`; `example` is `null` when none exists.
- Roles (`classifyDeckRoles`, main deck cards only) are heuristics over card
  text and graph edges, applied in this precedence: `tags` (card name or id
  to role, source `tag`) > `hand_trap` (a Quick Effect sentence with a hand
  cost) > `starter` (the card has an outgoing `searches`/`summons` edge) >
  `extender` (an attributed card that can Special Summon itself) >
  `non_engine`. `brick` is assigned only through `tags`. Tags are validated:
  an unknown role or a card not in the main deck is `InvalidSearchQueryError`.
- Odds (`computeDeckProbabilities`) are hypergeometric over the main deck for
  5- and 6-card hands: at least one starter, hand trap, brick, and a starter
  with no brick.
- Layer rule: the CLI and MCP adapters receive `AnalyzeDeck` and `DeckSource`
  as dependencies and never import the ygoprodeck adapter; only
  `composition/container.ts` constructs `YgoprodeckDeckSource`.

## Web adapter (portal)

- `src/adapters/web/server.ts` serves the JSON API and static files from the
  roots `<repo>/web` (`index.html`, `styles.css`) then `<repo>/dist/web`
  (compiled JS). `web/src/*.ts` is a separate TypeScript project
  (`web/tsconfig.json`, DOM lib, native ES modules, no bundler) compiled to
  `dist/web` by `pnpm build`; relative imports there need the `.js` suffix.
- The render functions in `web/src/render.ts` are pure (data in, HTML string
  out), unit-tested with vitest in the node environment, and every dynamic
  string goes through `escapeHtml` (card text is full of quotes and `<`).
  `app.ts` is the only file that touches the DOM; keep logic worth testing in
  `render.ts`/`input.ts`.
- `web/src/api.ts` mirrors the API result types by hand (the web project
  cannot import across its `rootDir`); update it whenever
  `AnalyzeDeckResult` changes.
- The CLI never imports the web adapter; `composition/container.ts` wires it.

## Process boundary

- `src/composition/run.ts` exports `run(argv, env, io, overrides?)`, the only
  place that turns a thrown error into an exit code. It builds the container
  inside a `try`, configures commander's `exitOverride()` and
  `configureOutput()` on the root program, awaits `parseAsync(argv)`, and
  returns `0` on success.
- A `CommanderError` (from `--help`, `--version`, or a commander-level usage
  error) already carries the right exit code and already wrote its own
  output; `run()` just returns `error.exitCode`.
- Errors raised inside a command action (network failure, non-2xx or invalid
  API body, database permission errors) are reported by the action itself
  through `program.error(message, { exitCode: 1 })`: one unprefixed message
  line on stderr, exit code `1`, empty stdout, never a stack trace.
- Any error that escapes commander entirely (a failure while building the
  container or the program) is the backstop case: `run()` prints exactly one
  `yugi-cli: <message>` line on stderr and returns `1`.
- `run()` always closes the container (`container.close()`) in a `finally`
  block, even on error.
- `src/main.ts` only calls `run(process.argv, process.env, { stdout:
  process.stdout, stderr: process.stderr })` and assigns the result to
  `process.exitCode`. It never calls `process.exit()` directly, so the
  `finally` cleanup in `run()` always gets to complete.
- Database access is lazy: `composition/container.ts` builds a
  `DatabaseHandle` (`adapters/sqlite/database.ts`) that does not touch the
  filesystem until something calls `.open()` — which
  `SqliteCardRepository` does only inside its own methods. This means
  `--version` and `--help` never create `cards.db`, and a database that
  cannot be opened (e.g. an unwritable `YUGI_CLI_HOME`) only surfaces an
  error when a command that actually needs it runs.

## Output contract

- Every command supports `--json` for machine-readable output, in addition
  to a human-readable text format.
- Exit code `0` on success, `1` on any other error.
- Errors are printed as a single message to stderr; nothing else goes to
  stderr on success, and stdout stays empty on error.

## Commit rules

- One [Conventional Commit](https://www.conventionalcommits.org/) per unit of
  work (e.g. `feat(status): ...`, `fix(sqlite): ...`, `docs: ...`).
- Include tests and documentation in the same commit as the behavior they
  cover.
- No AI attribution lines (no `Co-Authored-By`, no "Generated with", etc.).
- Run `pnpm check` before committing.
