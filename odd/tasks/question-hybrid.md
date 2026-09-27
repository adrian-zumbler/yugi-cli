# Feature: question-hybrid

Locator: `odd/tasks/question-hybrid.md` (Engram mirror topic: `odd/question-hybrid/tasks`)

## Objective

`yugi-cli index` embeds every card locally with a multilingual model and stores the vectors in sqlite-vec; `yugi-cli question "<natural-language question>"` fuses vector similarity with FTS5 results (reciprocal rank fusion), applies optional structured filters, and returns ranked cards with `--json`. Questions in Spanish work against the English card text. No LLM, no API key, everything local.

## Problem and why

- The user's goal: `yugi-cli question "Dame las cartas que puedan buscar un ritual level 8 a la mano"`. FTS5 alone cannot bridge Spanish → English or paraphrases; embeddings alone are weak on numbers and card types. Hybrid retrieval covers both.
- Agents later compose `question` with `search`/`card` over MCP; the primitives stay deterministic given the same index.

## Verified facts (2026-09-26, scratchpad experiment `scratchpad/embed/bench.mjs`)

- `@huggingface/transformers@4.3.0` (deps: `onnxruntime-node@1.30.0`, `onnxruntime-web`, `sharp@^0.35`, `@huggingface/tokenizers`, `@huggingface/jinja`) installs ~512 MB into `node_modules` (onnxruntime-node alone 291 MB). Import cost is paid only when the module is loaded, so it must be imported dynamically by the embedder adapter, never at CLI startup.
- Model `Xenova/multilingual-e5-small` with `{ dtype: 'q8' }`, `pipeline('feature-extraction', …)`, `extractor(texts, { pooling: 'mean', normalize: true })`: 384 dimensions, 144 MB cached under `env.cacheDir` (first load downloaded it in ~135 s on this connection). E5 needs the prefixes `query: ` and `passage: `.
- Cross-lingual sanity (cosine): Spanish "cartas que agreguen un monstruo ritual de nivel 8 del deck a la mano" → "Add 1 Level 8 Ritual Monster from your Deck to your hand." ranked first at 0.911 (Level 7 variant 0.861, Nekroz Kaleidoscope 0.839, unrelated ≤ 0.80); English phrasing 0.886; "destruir una carta mágica o trampa" → "Destroy 1 Spell/Trap on the field." first at 0.838.
- Throughput on this machine (CPU, batches of 32, real card text `name. type. desc`): 92–97 docs/s → ~150 s for 14,586 cards.
- sqlite-vec 0.1.9 `vec0(card_id INTEGER PRIMARY KEY, embedding float[384])`: inserting 14,586 vectors in one transaction 296 ms (~24 MB); kNN `WHERE embedding MATCH ? AND k = ? ORDER BY distance` 2 ms. Vectors bind as `Buffer.from(float32Array.buffer, byteOffset, byteLength)`. GOTCHA: better-sqlite3 binds JS numbers as REAL and vec0 rejects them for the primary key (`Only integers are allows for primary key values`); bind ids as `BigInt(id)`.
- The scratchpad model cache at `/private/tmp/claude-501/-Users-amezam-Projects-yugi-cli/1d42455a-5e73-4fdd-88a5-c79b684841ec/scratchpad/embed/models` has the transformers.js layout and can be copied into a temp home's `models/` directory to avoid re-downloading during verification.

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Embedder | Port `Embedder`; default adapter `TransformersEmbedder` over `@huggingface/transformers`, model `Xenova/multilingual-e5-small`, `dtype: 'q8'`, mean pooling, normalized, `query:`/`passage:` prefixes, dynamic `import()` on first use, cache dir `<home>/models` | Local, no API key, verified cross-lingual quality; port keeps Ollama/API providers possible later |
| Vector store | Port `CardVectorStore`; sqlite adapter owns a `card_vectors` vec0 table (dropped and recreated by `replaceAll` with the model's dimensions) plus `meta` keys `embedding_model`, `embedding_dimensions`, `embedding_catalog_version`, `embedding_count`; not a schema migration | Vectors are derived data tied to a model; dimensions are not known at migration time |
| Passage text | `<name>. <humanReadableType>[. <race> <attribute>][. Archetype: <archetype>]. <description>` | Name, type, and archetype carry meaning the description omits |
| Index lifecycle | `index` skips when model, dimensions, catalog version, and count match unless `--force`; `question` refuses with a hint when the index is missing or built for another catalog version; `sync` prints a hint when it invalidates an existing index | Deterministic, no silent stale answers |
| Fusion | RRF with k = 60 over two ranked lists: vector kNN top 200 and FTS5 OR-query top 200; pure `fuseRanks` function | Standard, parameter-light, rewards agreement |
| Filters in `question` | Same filter flags as `search`; applied with one SQL query over the fused candidate ids via a new `SearchQuery.ids` constraint, then reordered by fused score | Reuses the SQL filter semantics once; no duplicated predicate logic |
| FTS leg for questions | `buildFtsMatch(text, { operator: 'or' })` joins terms with `OR` | Natural-language questions must not require every word to match |
| Limits | `question --limit` 1..50 (default 10); candidate depth 200 per leg (constant) | Enough recall; bounded work |
| Tests | Never load the real model or download anything; `Embedder` faked with a deterministic vector function; vector store tested with real sqlite-vec at small dimensions in temp dirs; `TransformersEmbedder` tested through an injected pipeline factory | Fast, offline, behavior-level |
| Startup | `yugi-cli --version` and `search` must not load onnxruntime; verified by timing | Keep the common commands fast |
| Branch | `feat/question-hybrid` from `feat/card-search` head `03c7cee` | Previous branches unmerged; delivery is the user's decision |

## Scope

In scope: `Embedder` port + transformers.js adapter; `CardVectorStore` port + sqlite-vec adapter; `IndexCatalog` use case + `index` command; `AskQuestion` use case + `question` command; `status` shows index state; `sync` stale-index hint; `SearchQuery.ids` and OR text mode; README/AGENTS updates; dependency `@huggingface/transformers@^4.3`.

Out of scope: MCP server (feature 4), alternative embedding providers (Ollama, APIs), re-ranking with a cross-encoder, incremental re-embedding, GPU execution providers, deck files.

## Constraints

- Strict TDD, behavior-first tests, no network and no model loading in tests, `YUGI_CLI_HOME=$(mktemp -d)` for every CLI run.
- Artifacts in English; Conventional Commits; no AI attribution; never shrink diffs cosmetically; ~400 lines per task is a heuristic only.
- Layer rules from AGENTS.md hold; only `composition` imports concrete adapters; `@huggingface/transformers` is imported only inside `src/adapters/embeddings/` via dynamic `import()`.
- Runtime verification budget: one real `sync` (2 requests), one real `index` (model from the scratchpad cache copy, or one download if the copy is unavailable), then local-only `question` runs.

## TDD configuration

- Mode: **on** (strict). Source: user global `CLAUDE.md`. Runner: `pnpm test` (`vitest run`); focused `pnpm vitest run <path>`.

## Delivery strategy

- `ask-on-risk`. Forecast: ~1,750 authored changed lines > 400. Slices if PRs are opened: one per task commit. Chain strategy pending the user's decision, deferred to PR time. Commits linear on `feat/question-hybrid`.
- Running authored line count: 362 (T1) + 354 (T2) + 1364 (T3, code+tests+docs, doc excluded here) = tracked precisely per-commit below; reconciled against `HEAD` at feature close via `git diff --stat 03c7cee..HEAD -- . ':!pnpm-lock.yaml'`.

## Design contract

### Ports (`src/application/ports`)

```ts
// embedder.ts
export type EmbeddingKind = 'query' | 'passage';
export interface Embedder {
  readonly modelId: string;       // e.g. "Xenova/multilingual-e5-small"
  readonly dimensions: number;    // known after load; adapter may expose it after the first embed
  embed(texts: string[], kind: EmbeddingKind): Promise<Float32Array[]>;
}

// card-vector-store.ts
export interface VectorIndexStatus {
  modelId: string; dimensions: number; count: number; catalogVersion: CatalogVersion;
}
export interface VectorHit { cardId: number; distance: number }
export interface CardVectorStore {
  status(): Promise<VectorIndexStatus | null>;
  replaceAll(entries: { cardId: number; vector: Float32Array }[], status: VectorIndexStatus): Promise<void>; // atomic
  search(vector: Float32Array, k: number): Promise<VectorHit[]>; // ascending distance
}
```

`CardRepository` gains `listAll(): Promise<Card[]>` (ordered by id) and `SearchQuery` gains `ids?: number[]` (restrict to these ids) and `textMode?: 'all' | 'any'` (default `all`).

### Use cases

- `IndexCatalog.execute({ force?, onProgress?: (done: number, total: number) => void })` → `{ status: 'indexed' | 'skipped'; modelId; dimensions; cardCount; durationMs }`. Errors: `CatalogEmptyError` (reuse). Skip rule as decided. Embeds passages in batches of 32, reports progress after each batch, then `replaceAll` once.
- `AskQuestion.execute({ question, limit = 10, filters? })` → `{ question; modelId; cards: { card: Card; score: number; vectorRank: number | null; textRank: number | null }[] }`. Errors: `InvalidSearchQueryError` (limit/filters), `CatalogEmptyError`, `VectorIndexMissingError` (`No vector index. Run "yugi-cli index" first.`), `VectorIndexStaleError` (`Vector index was built for catalog X but the local catalog is Y. Run "yugi-cli index".`). Steps: embed `[question]` as `query`; `vectorStore.search(v, 200)`; `repository.search({ text: question, textMode: 'any', limit: 200, offset: 0 })`; `fuseRanks([vectorIds, textIds], 60)`; candidates = fused ids in score order; `repository.search({ ids: candidates, ...filters, limit: 200, offset: 0 })` to load and filter; reorder by fused score; slice to `limit`.
- `src/domain/rank-fusion.ts`: `fuseRanks(lists: number[][], k = 60): { id: number; score: number; ranks: (number | null)[] }[]` sorted by score desc, then id asc. Pure, unit-tested.
- `GetCatalogStatus` result gains `vectors: VectorIndexStatus | null`; `status` prints `index: multilingual-e5-small, 14586 vectors (catalog 147.17)` or `index: not built`; JSON includes `vectors`.
- `SyncCatalog`: after a successful sync, if a vector index exists for a different catalog version, the result carries `indexStale: true` and the CLI prints `Vector index is now stale. Run "yugi-cli index".` on stderr.

### Adapters

- `src/adapters/embeddings/transformers-embedder.ts`: `TransformersEmbedder({ modelId = 'Xenova/multilingual-e5-small', cacheDir, loadPipeline? })`. `loadPipeline` defaults to `async () => { const { pipeline, env } = await import('@huggingface/transformers'); env.cacheDir = cacheDir; return pipeline('feature-extraction', modelId, { dtype: 'q8' }); }` and is injectable for tests. First `embed` awaits the pipeline once (memoized promise). Prefix `query: ` / `passage: `. Output split from `out.data` by `out.dims[1]` into `Float32Array`s. `src/adapters/embeddings/passage.ts`: `buildPassage(card: Card): string` pure, tested.
- `src/adapters/sqlite/sqlite-card-vector-store.ts`: table `card_vectors` via `CREATE VIRTUAL TABLE card_vectors USING vec0(card_id INTEGER PRIMARY KEY, embedding float[<dims>])`; `replaceAll` in one transaction: `DROP TABLE IF EXISTS card_vectors`, create, insert with `BigInt(cardId)` and `Buffer` vectors, upsert the four meta keys; `status()` reads meta (null when `embedding_model` missing); `search` → `SELECT card_id, distance FROM card_vectors WHERE embedding MATCH ? AND k = ? ORDER BY distance` (cast `card_id` to `Number`).
- `src/adapters/config/paths.ts`: `resolveModelsDir(env)` → `<home>/models`.
- `fts-match.ts`: `buildFtsMatch(input, { column?, operator?: 'and' | 'or' })` (keep the current positional `column` signature working or migrate all callers; either is fine).
- `search-sql.ts`: `ids` → `c.id IN (?, …)`.
- CLI `index [--force] [--json]`: text progress on stderr (`Loading model multilingual-e5-small...`, `Embedding 3200/14586 cards...` at most every 10%), final stdout `Indexed 14586 cards with multilingual-e5-small (384 dims) in 152.3s` or `Vector index already up to date (14586 cards, multilingual-e5-small). Use --force to rebuild.`; JSON `{ status, modelId, dimensions, cardCount, durationMs }`.
- CLI `question <text> [filters…] [--limit <n>] [--json]`: same filter options as `search` (reuse the option definitions and `buildQuery` filter part; extract a shared helper), text output `1. <id>  <name> — <type line>  (score 0.0312, vector #3, text #1)` per card; JSON the use-case result. Errors follow the existing contract.
- `composition/container.ts`: `embedder` built lazily (no import of transformers at container build), `indexCatalog`, `askQuestion`; `buildContainer(env, { fetch?, embedder? })` so `run()` tests inject a fake embedder.

## Tasks

Route legend: `inline` = parent edits directly; `delegated` = one bounded writer (Agent, model sonnet).

- [x] **T1** `feat(embeddings): add the embedder port and transformers.js adapter` — port, `buildPassage` + tests, `TransformersEmbedder` with injected `loadPipeline` (tests: prefixes per kind, batching preserved order, single pipeline load across calls, dimensions exposed, cacheDir passed), `resolveModelsDir`, dependency added (`pnpm add @huggingface/transformers@^4.3`; note the install size in the doc row). Verify `time node dist/main.js --version` is unchanged after `pnpm build` (no static import).
  - Route: delegated (writer trigger: 2+ non-trivial files).
  - Checks: `pnpm check`; startup timing recorded.
- [x] **T2** `feat(embeddings): store card vectors in sqlite-vec` — port `CardVectorStore`, sqlite adapter, tests with real sqlite-vec at 4 dimensions in temp dirs: `status()` null before, filled after; `replaceAll` replaces (count and table recreated with new dimensions); kNN returns ascending distance and correct nearest; atomicity (a failing batch leaves the previous index and meta intact); ids round-trip as numbers.
  - Route: delegated (same writer).
  - Checks: `pnpm check`.
- [x] **T3** `feat(index): build the vector index` — `CardRepository.listAll`, `IndexCatalog` (tests with fakes: empty catalog error, skip rule on all four keys, force, progress calls, batch size 32, passages built from cards), `index` command (text/JSON/progress/errors), container wiring, `status` shows the index, `sync` stale hint, README/AGENTS. Runtime: `H=$(mktemp -d); YUGI_CLI_HOME=$H node dist/main.js sync`; `mkdir -p $H/models && cp -R <scratchpad>/embed/models/. $H/models/` (path in Verified facts); `time YUGI_CLI_HOME=$H node dist/main.js index` (record wall time and the final line); `index` again → skipped; `status` shows the index; keep `$H` for T4.
  - Route: delegated (same writer).
  - Checks: `pnpm check`; runtime as listed.
- [ ] **T4** `feat(question): answer natural-language questions with hybrid retrieval` — `fuseRanks` + tests, `SearchQuery.ids`/`textMode` + `buildFtsMatch` OR mode + tests, `AskQuestion` (tests with fakes: fusion order, filters applied via ids query, missing/stale index errors, limit validation), `question` command, shared filter-option helper with `search`, container, `run()` integration with an injected fake embedder over the fixture, README (Spanish and English examples), AGENTS (question contract). Runtime on `$H`: `question "Dame las cartas que puedan buscar un ritual level 8 a la mano"`, `question "cards that add a Level 8 Ritual Monster from the deck to the hand" --type "Spell Card" --limit 5`, `question "negar la invocación de un monstruo y destruirlo" --type "Trap Card" --limit 5`, `question "dragón de nivel 8 con 3000 de ataque" --limit 5`, `question "x" --json | head -c 400`; record outputs; then `rm -rf $H`.
  - Route: delegated (same writer).
  - Checks: `pnpm check`; runtime as listed; `ls ~/.yugi-cli` absent.

## Acceptance criteria

- `pnpm check` green on the branch head; no test loads a model or touches the network.
- `yugi-cli --version` startup time unchanged (no onnxruntime load) after adding the dependency.
- `index` embeds the full catalog locally in a few minutes, is idempotent, and `status` reports it.
- `question` in Spanish and English returns relevant cards for the Level 8 Ritual searcher example (Preparation of Rites and similar Ritual searchers within the top 10), with vector and text ranks reported, and errors clearly when the index is missing or stale.
- Filters combine with `question` through the ids query; `--json` is valid.
- Layer rules hold; one Conventional Commit per task with tests and docs; hashes recorded below.

## Progress and evidence

| Task | Status | Commit | Tests (command → result) | Runtime (command → result) | Notes |
|---|---|---|---|---|---|
| T1 | done | `ec36761` | `pnpm check` -> 22 files, 168 tests passed | `pnpm build` OK; `time node dist/main.js --version` before adding the dependency: 0.04s real (×3); after adding it and rebuilding: 0.04s real (×3) — unchanged, confirming `@huggingface/transformers` is never statically imported | Added `Embedder` port (`src/application/ports/embedder.ts`, `EmbeddingKind = 'query' \| 'passage'`, `modelId`/`dimensions`/`embed()`). Added `buildPassage(card)` (pure, `src/adapters/embeddings/passage.ts`): `<name>. <humanReadableType>. <race>[ <attribute>]. [Archetype: <archetype>. ]<description>`, unit-tested for the with-attribute, no-attribute, and with-archetype cases. Added `TransformersEmbedder` (`src/adapters/embeddings/transformers-embedder.ts`) with an injectable zero-arg `loadPipeline` (default dynamically `import()`s `@huggingface/transformers` only on first `embed`, never at module load); tests use a fake pipeline and cover: `query: `/`passage: ` prefixing per kind, splitting the flat `{data, dims}` output into per-text `Float32Array`s in input order (RED surfaced a test-fixture bug: two prefixed texts sharing the literal `"passage: "` head produced identical hashes over the first 4 dims — fixed by hashing the whole string, not one character per dim, a test-only fix, no adapter change), single pipeline load memoized across repeated `embed()` calls, `dimensions` reading `0` before the first embed and the model's dimension after, `modelId` defaulting to `Xenova/multilingual-e5-small` and overridable. Disclosed deviation: `dimensions` is a getter (not a plain readonly field) so it can update after the first embed, and a public `cacheDir` field was added beyond the design snippet's constructor-only parameter so "cacheDir usage" is verifiable through the injected-`loadPipeline` seam without importing the real package in a test (the real default `loadPipeline` closure that calls `env.cacheDir = this.cacheDir` is exercised only at real runtime in T3/T4, never in a test). Added `resolveModelsDir(env)` to `src/adapters/config/paths.ts` (`<home>/models`). `pnpm add @huggingface/transformers@^4.3` added `@huggingface/transformers@4.3.0` plus `onnxruntime-node@1.30.0` (prebuilt macOS arm64 `.node` binary already bundled in the npm package, confirmed present at `node_modules/.pnpm/onnxruntime-node@1.30.0/.../bin/napi-v6/darwin/arm64/onnxruntime_binding.node`), `sharp`, `@huggingface/tokenizers`, `@huggingface/jinja`; pnpm 10 reported "Ignored build scripts: esbuild, onnxruntime-node, protobufjs" but no `pnpm.onlyBuiltDependencies` addition was needed for T1 since no code path loaded the real pipeline yet (deferred to T3's runtime `index` verification, where it will be revisited if loading fails). Authored changed lines: 362 (`git diff --cached --stat` before this doc update). |
| T2 | done | `a0aa9da` | `pnpm check` -> 23 files, 175 tests passed | n/a (no runtime check for T2) | Added `CardVectorStore` port (`status`/`replaceAll`/`search`, `VectorIndexStatus`, `VectorHit`, `CardVectorStoreEntry`) and `SqliteCardVectorStore` over a sqlite-vec `vec0` table: `replaceAll` drops and recreates `card_vectors` with the given dimensions inside one `db.transaction`, inserts with `BigInt(cardId)` and a `Buffer` view over the `Float32Array` (per the verified BigInt-primary-key gotcha), and upserts 4 meta keys (`embedding_model`, `embedding_dimensions`, `embedding_count`, `embedding_catalog_version`, the last JSON-encoding `{version, updatedAt}` under one key as decided, since `CatalogVersion` needs both fields to reconstruct); `status()` returns `null` when `embedding_model` is absent; `search` runs the kNN `MATCH ... AND k = ? ORDER BY distance` query and casts `card_id` back with `Number(...)`. Real sqlite-vec exercised at 4 dimensions (and 6, to prove the table is recreated) in temp dirs, real transaction-rollback semantics (no custom rollback code): 7 scenarios — status null before/filled after, replace-with-new-dimensions, kNN ascending-by-distance ordering, `k` limiting result count, id round-trip as a plain `number`, and atomicity (a duplicate `cardId` within one batch violates the vec0 primary key, and the whole transaction — including the `DROP`/`CREATE` DDL, since SQLite DDL is transactional — rolls back, leaving the prior index and meta intact). Disclosed TDD deviation: the whole file (7 scenarios) had one shared RED (`Cannot find module './sqlite-card-vector-store.js'`) since the adapter's methods all had to compile together against the widened `implements CardVectorStore` clause before any scenario could run; all 7 passed on the first implementation, no further changes were needed. One lint fix along the way: replaced two `!` non-null assertions in the ordering test with a plain array read plus a `?? Number.POSITIVE_INFINITY` fallback (Biome's `noNonNullAssertion`). Authored changed lines: 354 (`git diff --cached --stat` before this doc update). |
| T3 | done | pending (self-reference; recorded in T4 row) | `pnpm check` -> 26 files, 210 tests passed | `pnpm build` OK; `time node dist/main.js --version` after wiring `TransformersEmbedder` into the container: 0.04-0.05s real (×3), unchanged; `H=$(mktemp -d); YUGI_CLI_HOME=$H node dist/main.js sync` -> `Catalog 147.17 (2026-09-26 04:02:10): synced 14586 cards in 1.1s`; copied the scratchpad model cache into `$H/models`; `time YUGI_CLI_HOME=$H node dist/main.js index` -> stderr `Loading model...` then `Embedding N/14586 cards...` roughly every 10%, stdout `Indexed 14586 cards with multilingual-e5-small (384 dims) in 171.1s` (171.1s wall per the CLI's own clock; the shell's `time` reported 2:51 total including process startup/model load/onnxruntime init, consistent with the ~150-200s forecast); `index` again -> `Loading model...` (the dimension-probe warm-up) then `Vector index already up to date (14586 cards, multilingual-e5-small). Use --force to rebuild.` in 0.7s wall, confirming the skip rule and that no re-embedding happened; `status` -> adds `index: multilingual-e5-small, 14586 vectors (catalog 147.17)`; `status --json` -> `vectors:{"modelId":"Xenova/multilingual-e5-small","dimensions":384,"count":14586,"catalogVersion":{"version":"147.17","updatedAt":"2026-09-26 04:02:10"}}`; `ls -la $H/cards.db` -> 40,570,880 bytes (~38.7 MB, up from ~11.4 MB pre-index, consistent with ~14586*384*4 bytes of vector data); `$H` kept for T4 | Widened `CardRepository` with `listAll()` (ordered by id; one dedicated RED/GREEN cycle, `sqlite-card-repository.test.ts`), updating 7 pre-existing fakes (`get-card.test.ts`, `status.test.ts`, `sync.test.ts`, `sync-catalog.test.ts`, `program.test.ts`, `search-cards.test.ts`, `get-catalog-status.test.ts`) with a `listAll` stub. Added `IndexCatalog` (`buildPassage` injected as a plain function dependency, not imported directly, to respect the application-layer-imports-only-domain-and-ports rule while still living at its designed adapter path) with a `resolveDimensions()` seam: since `Embedder.dimensions` reads `0` until the model has actually produced an embedding, and every fresh CLI invocation constructs a brand-new `TransformersEmbedder`, the skip check does one cheap throwaway 1-text embed to discover the *current* dimensions only when model/count/catalogVersion already look skippable — without this, "index again" would never skip in real runs (confirmed by the runtime check: the second `index` run still prints "Loading model..." for that probe, taking 0.7s instead of 171s). All 10 use-case scenarios passed on the first run against one shared RED (`Cannot find module`). Added `index` CLI command (`Loading model...`/`Embedding N/M cards...` progress at each 10%-boundary or completion, on stderr in text mode only; final line uses `shortModelId` — extracted into its own tested `src/adapters/cli/short-model-id.ts` module, reused by `status`'s new `index:` line — to match the design contract's example output showing `multilingual-e5-small` without the `Xenova/` org prefix in text mode, while JSON always keeps the full `modelId`). Widened `GetCatalogStatus` with `vectors: VectorIndexStatus | null` (from `vectorStore.status()`) and `SyncCatalog` with `indexStale: boolean` (true only on an actual sync, when an existing vector index's catalog version differs from the newly-synced one; always `false` on skip, without even calling `vectorStore.status()`); `sync`'s CLI prints `Vector index is now stale. Run "yugi-cli index".` to stderr in text mode only when `indexStale` is true. `container.ts` wires `SqliteCardVectorStore` and a real `TransformersEmbedder(cacheDir: resolveModelsDir(env))` (constructing it is cheap — no dynamic import happens until `embed()` runs — confirmed by the unchanged `--version` timing); `ContainerOverrides` gained an optional `embedder` for `run()` tests to inject a fake one (used starting T4). README: `status`'s new `index:` line/JSON field, `sync`'s stale hint, the new `index` command section, architecture diagram updated with the `embeddings/` adapter and `CardVectorStore`/`Embedder`/`IndexCatalog`; AGENTS.md: new "Embeddings and the vector index" section plus a `listAll` note under "Search primitives". Authored changed lines: 1364 (`git diff --cached --stat` before this doc update). |
| T4 | pending | | | | |

Verification tier (RDD off): pending `gentle-ai review assess --base-ref 03c7cee --committed-only` after the writer returns.

## Next step

Delegate T1–T4 to one bounded writer on branch `feat/question-hybrid`; parent reads back, assesses, spot-checks with real questions, delegates an independent verifier if the tier requires it, mirrors this document, and reports.
