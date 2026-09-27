# Feature: mcp-server

Locator: `odd/tasks/mcp-server.md` (Engram mirror topic: `odd/mcp-server/tasks`)

## Objective

`yugi-cli mcp` runs a Model Context Protocol server over stdio that exposes the existing use cases as tools (`catalog_status`, `catalog_sync`, `catalog_index`, `search_cards`, `get_card`, `ask_question`) with typed input and output schemas, so Claude Code, Codex, and other MCP clients can analyze decks by composing the deterministic primitives. Same use cases, new adapter; no behavior lives in the MCP layer.

## Problem and why

- The project goal from day one: "que un agente de IA como Claude Code, Codex etc. pueda utilizar esas herramientas". The CLI already works for humans; agents need a protocol with schemas and structured results rather than parsing terminal text.
- The user chose this over improving Spanish `question` quality: agents compose `search_cards`/`get_card` for precision and use `ask_question` as a semantic neighborhood tool.

## Verified facts (2026-09-27, scratchpad smoke test `scratchpad/mcp/smoke.mjs`)

- `@modelcontextprotocol/sdk@1.30.1`: peer dependencies `zod ^3.25 || ^4.0` (zod 4.6.5 works) and `@cfworker/json-schema` (optional for our use); installs ~26 MB.
- Imports: `@modelcontextprotocol/sdk/server/mcp.js` (`McpServer`), `@modelcontextprotocol/sdk/server/stdio.js` (`StdioServerTransport`), `@modelcontextprotocol/sdk/client/index.js` (`Client`), `@modelcontextprotocol/sdk/inMemory.js` (`InMemoryTransport.createLinkedPair()`), `@modelcontextprotocol/sdk/client/stdio.js` (`StdioClientTransport`).
- `server.registerTool(name, { title, description, inputSchema: <zod raw shape>, outputSchema: <zod raw shape> }, handler)`; the handler receives parsed arguments and returns `{ content: [{ type: 'text', text }], structuredContent }`. `listTools` exposes JSON schemas derived from zod.
- Input validation failures return `{ isError: true, content: [{ text: 'MCP error -32602: Input validation error: …' }] }`; an error thrown by the handler returns `{ isError: true, content: [{ text: error.message }] }` with no stack trace. Both verified in-memory.
- A stdio server must never write anything except protocol frames to stdout; stderr is free for logs.

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Transport | stdio only (`yugi-cli mcp`) | What Claude Code and Codex use for local servers; HTTP is out of scope |
| Tool names | `catalog_status`, `catalog_sync`, `catalog_index`, `search_cards`, `get_card`, `ask_question` | Verb_noun snake_case, grouped by prefix; clients namespace them by server name |
| Schemas | zod v4 raw shapes in `src/adapters/mcp/schemas.ts`: `cardSchema` mirrors the domain `Card`; `searchFiltersShape` shared by `search_cards` and `ask_question`; every tool declares `outputSchema` and returns `structuredContent` plus the same JSON as text | Agents get typed results; one source for filters |
| Descriptions | Written for agents: query syntax (phrases in quotes, implicit AND, trailing `*` prefix), filters, when to use `search_cards` (precise) vs `ask_question` (semantic neighborhood, requires an index), and the sync → index bootstrap order | Descriptions are the agent's documentation |
| Errors | Domain errors propagate as thrown errors so the SDK maps them to `isError` with the message; `get_card` requires exactly one of `id`/`name` (validated in the handler with a clear message) | No custom error envelope; consistent with the CLI contract |
| Progress | `catalog_sync` and `catalog_index` forward `onProgress` as MCP progress notifications when the request carries a `progressToken` (`extra._meta.progressToken`, `extra.sendNotification`) | Long `index` runs stay observable; harmless when absent |
| Server factory | `buildMcpServer(deps)` in `src/adapters/mcp/server.ts` takes only use cases + version, no I/O; the CLI command connects the stdio transport | Fully testable in-process with `InMemoryTransport` and fakes |
| Lifecycle | The `mcp` action awaits transport close before returning so `run()` closes the container afterwards; nothing is written to stdout by the CLI layer | Stdout stays protocol-only |
| Verification script | `scripts/mcp-smoke.mjs` (tracked, dev-only): spawns `node dist/main.js mcp` through `StdioClientTransport`, lists tools, calls each read tool, prints compact results | Repeatable end-to-end check for future changes |
| Branch | `feat/mcp-server` from `feat/question-hybrid` head `989ce93` | Previous branches unmerged; delivery is the user's decision |

## Scope

In scope: dependencies `@modelcontextprotocol/sdk@^1.30` and `zod@^4`; schemas; server factory with six tools; progress notifications; `mcp` command; container wiring; smoke script; README section for agents (Claude Code and Codex registration, bootstrap order, timeouts); AGENTS.md MCP contract.

Out of scope: HTTP/SSE transports, MCP resources or prompts, authentication, npm publishing, deck-file tools (next feature), any change to use cases or CLI behavior beyond the new command.

## Constraints

- Strict TDD, behavior-first: tools tested through a real `Client` over `InMemoryTransport` against `buildMcpServer` with in-memory fakes of the use cases; no stdio in tests; no network; no model loading.
- Artifacts in English; Conventional Commits; no AI attribution; never shrink diffs cosmetically; ~400 lines per task is a heuristic only.
- Layer rules: `src/adapters/mcp/` imports `application`/`domain` only; only `composition` wires it; `.js` extensions on relative imports.
- Runtime verification: one real `sync` + one real `index` (copied model cache) into a temp home, then the smoke script over stdio. Always `YUGI_CLI_HOME=$(mktemp -d)`.
- Do not modify the user's Claude Code or Codex configuration; only document the registration commands.

## TDD configuration

- Mode: **on** (strict). Source: user global `CLAUDE.md`. Runner: `pnpm test` (`vitest run`); focused `pnpm vitest run <path>`.

## Delivery strategy

- `ask-on-risk`. Forecast: ~1,150 authored changed lines > 400. Slices if PRs are opened: one per task commit. Chain strategy pending the user's decision, deferred to PR time. Commits linear on `feat/mcp-server`.
- Running authored line count: T1 746 + T2 471 + T3 498 + T4 68 = 1,783 (task commits only); reconciled total `git diff --stat 989ce93..HEAD -- . ':!pnpm-lock.yaml'` (includes this closing docs commit's own diff) = 1,729 insertions + 13 deletions = 1,742 across 19 files — over the ~1,150 forecast, mainly `server.test.ts` (689 lines) covering all 6 tools' argument-forwarding, error, validation, and progress scenarios, plus T4's defect-driven correction round.

## Design contract

### `src/adapters/mcp/schemas.ts`

- `cardSchema`: zod object mirroring `Card` exactly (nullable fields as `.nullable()`, arrays, `banlist` object).
- `numericRangeShape = { min: z.number().int().optional(), max: z.number().int().optional() }`.
- `searchFiltersShape`: `type`, `frameType`, `race`, `attribute` as `z.array(z.string()).optional()`; `archetype`, `format`, `banTcg`, `banOcg` as `z.string().optional()`; `level`, `atk`, `def`, `linkValue`, `pendulumScale` as `z.object(numericRangeShape).optional()`; `hasEffect: z.boolean().optional()`.
- `catalogVersionSchema`, `vectorIndexStatusSchema`, and output schemas for each tool derived from the use-case result types.

### `src/adapters/mcp/server.ts`

`buildMcpServer(deps: { version: string; getCatalogStatus; syncCatalog; indexCatalog; searchCards; getCard; askQuestion }): McpServer` registering:

| Tool | Input | Output (structuredContent) |
|---|---|---|
| `catalog_status` | none | `GetCatalogStatus` result (`remote`, `local`, `vectors`, `state`) |
| `catalog_sync` | `{ force?: boolean }` | `SyncCatalog` result (`status`, `version`, `cardCount`, `durationMs`, `indexStale`) |
| `catalog_index` | `{ force?: boolean }` | `IndexCatalog` result (`status`, `modelId`, `dimensions`, `cardCount`, `durationMs`) |
| `search_cards` | `{ text?, name?, ...searchFiltersShape, limit?: 1..200, offset?: >=0 }` | `SearchResult` (`total`, `cards`) plus `offset` and `count` |
| `get_card` | `{ id?: number, name?: string }` (exactly one) | `Card` |
| `ask_question` | `{ question: string, limit?: 1..50, ...searchFiltersShape }` | `AskQuestion` result (`question`, `modelId`, `cards[{ card, score, vectorRank, textRank }]`) |

Each handler: call the use case, `return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result }`. `catalog_sync`/`catalog_index`: if `extra._meta?.progressToken !== undefined`, pass an `onProgress` that calls `extra.sendNotification({ method: 'notifications/progress', params: { progressToken, progress, total, message } })` (sync stages map to progress 1..3 of 3; index reports `done`/`total` cards).

Descriptions (agent-facing; keep them accurate and short): include the query syntax for `search_cards`, the note that `ask_question` needs `catalog_index` and is a semantic neighborhood tool (English phrasing close to card text works best), and that `catalog_sync` must run first on a fresh machine, with `catalog_index` taking a few minutes.

### CLI and composition

- `src/adapters/cli/commands/mcp.ts`: `mcp` command, description "Run the MCP server over stdio for AI agents". Action: `const server = buildMcpServer(deps); const transport = new StdioServerTransport(); await server.connect(transport); await new Promise<void>((resolve) => { transport.onclose = resolve; });`. No stdout writes. The `program.ts` `buildProgram` deps gain what the server needs (or accept a `createMcpServer` factory from the container to keep `program.ts` free of MCP imports; prefer the factory so the CLI adapter does not import the MCP adapter).
- `src/composition/container.ts`: expose `createMcpServer(): McpServer` built from the container's use cases and version.
- `scripts/mcp-smoke.mjs`: uses `Client` + `StdioClientTransport` to spawn `node dist/main.js mcp` with `env: { ...process.env, YUGI_CLI_HOME }`, then `listTools`, `catalog_status`, `search_cards` (`{ text: '"ritual monster" "to your hand"', type: ['Spell Card'], limit: 3 }`), `get_card` (`{ id: 4731783 }`), `ask_question` (`{ question: 'add 1 Ritual Monster from your Deck to your hand', limit: 3 }`) with `onprogress` logging; prints tool names and compact results; exits non-zero on any `isError`.
- README: new section "Use with AI agents (MCP)": bootstrap order (`sync`, then `index` for `ask_question`), Claude Code registration `claude mcp add yugi-cli -- node /absolute/path/to/yugi-cli/dist/main.js mcp` (and `--scope project` note), Codex `~/.codex/config.toml` snippet `[mcp_servers.yugi-cli] command = "node" args = ["/absolute/path/to/yugi-cli/dist/main.js", "mcp"]`, tool table, note on `catalog_index` duration vs client timeouts (run `yugi-cli index` from the shell first), and the smoke script usage. AGENTS.md: MCP adapter contract (schemas mirror domain types, no stdout, errors as `isError`, progress notifications).

## Tasks

Route legend: `inline` = parent edits directly; `delegated` = one bounded writer (Agent, model sonnet).

- [x] **T1** `feat(mcp): expose catalog status, search and card lookup over MCP` — dependencies, `schemas.ts`, `server.ts` with `catalog_status`, `search_cards`, `get_card`; tests through `Client` + `InMemoryTransport`: `listTools` returns the three tools with non-empty descriptions and JSON schemas containing the documented properties; `search_cards` forwards arguments to the fake use case as a `SearchQuery` (assert the received query) and returns `structuredContent` equal to the result and the same JSON as text; `get_card` by id and by name, `isError` when neither or both are given, `CardNotFoundError` message surfaces with `isError`; `CatalogEmptyError` from `search_cards` surfaces with `isError`; input validation (`limit: 999`) → `isError`.
  - Route: delegated (writer trigger: 2+ non-trivial files).
  - Checks: `pnpm check`.
- [x] **T2** `feat(mcp): expose sync, index and question tools` — `catalog_sync`, `catalog_index`, `ask_question` with progress notifications; tests: results as `structuredContent`; `force` forwarded; `ask_question` forwards `question`, `limit`, filters; `VectorIndexMissingError`/`VectorIndexStaleError` messages surface with `isError`; progress notifications received by the client (`callTool(..., { onprogress })`) for `catalog_index` when a progress token is used and none sent otherwise.
  - Route: delegated (same writer).
  - Checks: `pnpm check`.
- [x] **T3** `feat(mcp): add the mcp command and agent documentation` — `mcp` command, container `createMcpServer`, `scripts/mcp-smoke.mjs`, README agent section, AGENTS.md contract; tests: `mcp` appears in `--help`; the command connects the transport given through an injectable factory and resolves when the transport closes (test with a fake transport object exposing `onclose`); no stdout writes during connect.
  - Route: delegated (same writer).
  - Checks: `pnpm check`; runtime: `pnpm build`; `H=$(mktemp -d); YUGI_CLI_HOME=$H node dist/main.js sync`; copy the model cache (`/private/tmp/claude-501/-Users-amezam-Projects-yugi-cli/1d42455a-5e73-4fdd-88a5-c79b684841ec/scratchpad/embed/models`) into `$H/models`; `YUGI_CLI_HOME=$H node dist/main.js index`; `YUGI_CLI_HOME=$H node scripts/mcp-smoke.mjs` (record the full output); also verify stdout cleanliness by running `YUGI_CLI_HOME=$H node dist/main.js mcp < /dev/null` (must exit quietly with no stdout output when stdin closes) ; then `rm -rf $H`.

- [x] **T4** `perf(cli): load the MCP SDK only for the mcp command` — reopened by the parent spot check. Defect: `src/composition/container.ts` imports `StdioServerTransport` and `buildMcpServer` (which imports `McpServer`) statically, so every command loads the MCP SDK (~70 ms measured: `--version` 0.04 s → 0.10 s, `search` 0.05 s → 0.11 s versus the previous branch head). Fix: make the container factories asynchronous and import the SDK and the MCP adapter inside them (`createMcpServer: () => Promise<McpServer>` via `await import('../adapters/mcp/server.js')`, `createTransport: () => Promise<Transport>` via `await import('@modelcontextprotocol/sdk/server/stdio.js')`, keeping the stdin `end` close wiring); keep only `import type` at module level; the `mcp` command awaits both factories. Tests: the command test's fake factories return promises (RED when the command does not await them); no other behavior changes.
  - Route: delegated (same writer).
  - Checks: `pnpm check`; runtime: `pnpm build`; `time node dist/main.js --version` back to ~0.04 s and `time YUGI_CLI_HOME=<synced temp home> node dist/main.js search dragon --limit 1` back to ~0.05 s (record both); the raw stdio handshake (`initialize`, `notifications/initialized`, `tools/list` piped into `node dist/main.js mcp`) still lists the six tools; `node dist/main.js mcp < /dev/null` still exits 0 quietly; smoke script still passes against a synced and indexed home.

## Acceptance criteria

- `pnpm check` green on the branch head; MCP tests run in-process with no stdio, network, or model.
- `scripts/mcp-smoke.mjs` against a real synced and indexed temp home lists the six tools and returns non-error structured results for `catalog_status`, `search_cards`, `get_card`, and `ask_question`.
- Tool descriptions document query syntax, bootstrap order, and the precise-vs-semantic distinction.
- Errors surface as `isError` with the same messages the CLI prints; nothing but protocol frames goes to stdout.
- README explains registration for Claude Code and Codex without touching the user's configuration.
- Layer rules hold; one Conventional Commit per task with tests and docs; hashes recorded below.

## Progress and evidence

| Task | Status | Commit | Tests (command → result) | Runtime (command → result) | Notes |
|---|---|---|---|---|---|
| T1 | done | `172b209` | `pnpm check` -> 31 files, 273 tests passed | n/a (no runtime check for T1) | Added dependencies `@modelcontextprotocol/sdk@1.30.1` and `zod@4.6.5` (`pnpm add "@modelcontextprotocol/sdk@^1.30" "zod@^4"`); pnpm reported "Ignored build scripts: esbuild, onnxruntime-node, protobufjs" but no `pnpm.onlyBuiltDependencies` addition was needed (nothing in T1 exercises a native build script; revisit if a runtime failure surfaces in T3). Added `src/adapters/mcp/schemas.ts`: `cardShape` (raw zod shape mirroring `Card` field-for-field, with `cardSchema: z.ZodType<Card> = z.object(cardShape)` as a compile-time drift check against the domain interface), `catalogVersionSchema`, `vectorIndexStatusSchema`, `numericRangeShape`, `searchFiltersShape` (shared by `search_cards`/`ask_question`, field names matching `SearchQuery` one-for-one so parsed args spread directly into a `Partial<SearchQuery>`), `catalogStatusOutputShape`, `searchCardsInputShape`/`searchCardsOutputShape`, `getCardInputShape`. Added `src/adapters/mcp/server.ts`: `buildMcpServer(deps: BuildMcpServerDeps)` registering `catalog_status` (no input), `search_cards` (forwards `text`/`name`/filters/`limit`/`offset` into a `Partial<SearchQuery>`, output adds `offset`/`count` alongside the use case's `total`/`cards`), and `get_card` (exactly one of `id`/`name`, else throws `'get_card requires exactly one of "id" or "name"'`, which propagates as `isError` like any other thrown error — no custom error envelope). One shared RED (`Cannot find module './server.js'`) preceded all 10 scenarios in `server.test.ts` (tools listed with schemas, `search_cards` argument forwarding + `structuredContent`/text equality, `CatalogEmptyError` and invalid-argument (`limit: 999`) `isError`, `get_card` by id/by name/neither/both/`CardNotFoundError`); all 10 passed on the first implementation. One TypeScript-only fix along the way: the SDK's `structuredContent` return type carries a string index signature that plain domain interfaces (`Card`, `GetCatalogStatusResult`) don't declare, so the shared `textResult<T extends object>(value: T)` helper casts through `unknown` to bridge it (documented inline; `JSON.stringify` and the SDK's runtime schema validation both operate on `value`'s own enumerable properties regardless of the static type). Descriptions written for agents per the design contract (query syntax, prefer `search_cards` over `ask_question` when precision is known). Authored changed lines: 746 (`git show --stat 172b209 -- . ':!pnpm-lock.yaml'`). |
| T2 | done | `6649049` | `pnpm check` -> 31 files, 281 tests passed | n/a (no runtime check for T2) | Extended `schemas.ts`: `catalogSyncInputShape`/`catalogSyncOutputShape`, `catalogIndexInputShape`/`catalogIndexOutputShape`, `askQuestionInputShape`/`askQuestionOutputShape` (nested `cards[{card, score, vectorRank, textRank}]`, `vectorRank`/`textRank` as `z.number().int().nullable()`). Extended `server.ts`: `BuildMcpServerDeps` gains `syncCatalog`/`indexCatalog`/`askQuestion`; registered `catalog_sync` (forwards `force`; when `extra._meta?.progressToken` is present, forwards an `onProgress` that maps each `SyncProgressStage` to a 1..3 step via `SYNC_STAGE_PROGRESS` and calls `extra.sendNotification({method: 'notifications/progress', params: {progressToken, progress, total: 3, message: stage}})`, collecting the notification promises and `await Promise.all`-ing them before returning so delivery isn't racing the tool result), `catalog_index` (same progress-token gating, forwarding `IndexCatalog`'s `(done, total)` progress as `progress`/`total` with a `Embedding {done}/{total} cards` message), and `ask_question` (destructures `question`/`limit` and spreads the rest of the parsed args as `filters`, matching `AskQuestionFilters` field-for-field since `askQuestionInputShape` reuses `searchFiltersShape`). Verified the exact `Client.callTool(params, resultSchema?, options?: RequestOptions)` signature and that passing `{ onprogress }` as the third argument makes the SDK's `Protocol.request()` auto-inject `_meta.progressToken` (the request's own message id) into the call — confirmed by reading `node_modules/@modelcontextprotocol/sdk/dist/esm/shared/protocol.js` (`if (options?.onprogress) { this._progressHandlers.set(messageId, options.onprogress); ... progressToken: messageId }`) before writing the tests, so no manual `_meta` needs to be passed client-side. One shared RED (8 new failing scenarios: `Tool catalog_sync/catalog_index/ask_question not found`) preceded all 8, which passed on the first implementation. Descriptions written for agents per the design contract (`catalog_sync`: "~25 MB", "must run first on a fresh machine"; `catalog_index`: "takes a few minutes on first run", "clients with short tool-call timeouts should instead run \"yugi-cli index\" from a shell"; `ask_question`: needs `catalog_index`, semantic neighborhood tool, English phrasing close to card text works best, prefer `search_cards` when precise). Authored changed lines: 471 (`git show --stat 6649049 -- . ':!pnpm-lock.yaml'`). |
| T3 | done | `80a39bf` | `pnpm check` -> 32 files, 283 tests passed | `pnpm build` OK; `H=$(mktemp -d); YUGI_CLI_HOME=$H node dist/main.js sync` -> `Catalog 147.17 (2026-09-26 04:02:10): synced 14586 cards in 1.0s`; copied the scratchpad model cache into `$H/models`; `time YUGI_CLI_HOME=$H node dist/main.js index` -> `Indexed 14586 cards with multilingual-e5-small (384 dims) in 168.0s` (2:48 wall incl. process/model-load overhead); `YUGI_CLI_HOME=$H pnpm mcp:smoke` -> all 6 tools listed, `catalog_status`/`search_cards`/`get_card`/`ask_question` all `ok` (full output recorded in the final report); `YUGI_CLI_HOME=$H node dist/main.js mcp < /dev/null; echo exit=$?` -> **first run** (before the fix below) printed nothing to stdout but exited `13` with `Warning: Detected unsettled top-level await` on stderr — a real defect, not a clean quiet exit; **after the fix**, re-verified: empty stdout, empty stderr, `exit=0`; `node dist/main.js --help \| grep mcp` -> `mcp   Run the MCP server over stdio for AI agents`; `rm -rf $H` then `ls $H` -> No such file or directory; `ls ~/.yugi-cli` -> No such file or directory | Added `src/adapters/cli/commands/mcp.ts` (`registerMcpCommand(program, createMcpServer, createTransport)`, both injected so the CLI adapter never imports `../mcp/server.js`; action creates the server and transport, connects, then `await new Promise<void>((resolve) => { transport.onclose = resolve; })`, never writes to stdout, never calls `process.exit`). Widened `BuildProgramDeps`/`buildProgram` (`program.ts`) with `createMcpServer: () => McpServer` and `createTransport: () => Transport`, updating all 8 existing `buildProgram(...)` test call sites (`program.test.ts`, `sync.test.ts`, `status.test.ts`, `card.test.ts`, `index.test.ts`, `search.test.ts`, `question.test.ts`, plus the new `mcp.test.ts`) with stub/injected values. Widened `composition/container.ts`'s `Container` with `createMcpServer()`/`createTransport()`; `createMcpServer` closes over the container's own use cases and `packageJson.version` to call `buildMcpServer(...)` (this is the one place that imports the MCP adapter); `createTransport` builds a real `StdioServerTransport`. **Runtime defect found and fixed**: `StdioServerTransport` (SDK 1.30.1) only registers stdin `'data'`/`'error'` listeners, never `'end'` (confirmed by reading `node_modules/@modelcontextprotocol/sdk/dist/esm/server/stdio.js`), so it never calls its own `close()` — and so never fires `onclose` — when a client simply closes stdin (EOF) rather than sending an explicit disconnect; left unhandled, the `mcp` command's close-promise never resolved and the process fell through to Node's "unsettled top-level await" exit path (non-zero exit code, a stderr warning) instead of a clean `run()` return. Fixed in `container.ts`'s `createTransport` by attaching `process.stdin.on('end', () => { transport.close().catch(() => {}); })` after constructing the real transport (documented inline with the root cause) — this is the one place a real stdio transport is built, so `commands/mcp.ts` and its tests stay transport-agnostic. Added `scripts/mcp-smoke.mjs` (tracked, dev-only, ESM, not part of `dist`): spawns `node dist/main.js mcp` via `StdioClientTransport`, lists tools, calls `catalog_status`, `search_cards` (`{text: '\"ritual monster\" \"to your hand\"', type: ['Spell Card'], limit: 3}`), `get_card` (`{id: 4731783}`), `ask_question` (`{question: 'add 1 Ritual Monster from your Deck to your hand', limit: 3}` with an `onprogress` logger), prints compact (id/name only) results, sets `process.exitCode = 1` on any `isError`; added `"mcp:smoke": "node scripts/mcp-smoke.mjs"` to `package.json`; Biome formats/lints the `.mjs` file cleanly (no ignore needed). Tests (`mcp.test.ts`): `mcp` appears in `--help`; the command connects the server to the injected fake transport and resolves only once `transport.onclose()` is triggered manually, writing nothing to stdout throughout — one shared RED (`unknown command 'mcp'`) preceded both, which passed on the first implementation. README: new "Use with AI agents (MCP)" section (tool table, bootstrap order, Claude Code `claude mcp add` registration, Codex `~/.codex/config.toml` snippet, precision guidance, smoke-script usage), updated architecture diagram/intro/roadmap. AGENTS.md: new "MCP adapter" section (schema-shape rationale, error/progress contract, the CLI-must-not-import-MCP-adapter layer rule and how the factories satisfy it). Authored changed lines: 498 (`git show --stat 80a39bf -- . ':!pnpm-lock.yaml'`). |
| T4 | done | `c930b34` | `pnpm check` -> 32 files, 283 tests passed | `pnpm build` OK; `time node dist/main.js --version` (×3) -> 0.054s, 0.045s, 0.045s (back to ~0.04-0.05s, down from 0.10s); `H=$(mktemp -d); YUGI_CLI_HOME=$H node dist/main.js sync` -> `Catalog 147.17 (2026-09-26 04:02:10): synced 14586 cards in 0.7s`; `time YUGI_CLI_HOME=$H node dist/main.js search dragon --limit 1` (×3) -> 0.055s, 0.055s, 0.056s (back to ~0.05s, down from 0.11s); raw stdio handshake (`initialize`/`notifications/initialized`/`tools/list` piped in) -> valid `initialize` response then `tools/list` result starting with `catalog_status` (first 600 bytes recorded in the final report; all 6 tools present); `YUGI_CLI_HOME=$H node dist/main.js mcp < /dev/null; echo exit=$?` -> empty stdout, empty stderr, `exit=0`; copied the scratchpad model cache into `$H/models`; `time YUGI_CLI_HOME=$H node dist/main.js index` -> `Indexed 14586 cards with multilingual-e5-small (384 dims) in 167.9s` (2:48 wall incl. process/model-load overhead); `YUGI_CLI_HOME=$H pnpm mcp:smoke` -> all 6 tools listed, `catalog_status`/`search_cards`/`get_card`/`ask_question` all `ok`, `exit=0` (full output in the final report, unchanged from T3's); `rm -rf $H` then `ls $H` -> No such file or directory; `ls ~/.yugi-cli` -> No such file or directory | Fixed the parent's measured defect: `container.ts` previously imported `StdioServerTransport` (value import) and `buildMcpServer` (which imports `McpServer`) at module level, so every CLI command paid the MCP SDK's ~70ms load cost. Changed `Container.createMcpServer`/`createTransport` to `() => Promise<...>`; both now dynamically `await import(...)` inside the async factory body on first call — `buildMcpServer` from `../adapters/mcp/server.js`, `StdioServerTransport` from `@modelcontextprotocol/sdk/server/stdio.js` — same pattern as `TransformersEmbedder`'s dynamic `@huggingface/transformers` import. Only `import type { McpServer }`/`import type { Transport }` remain at module level in `container.ts` (verified with `grep -n "^import " src/composition/container.ts`: no value import of the SDK or of `../adapters/mcp/` remains). The stdin-`'end'`-closes-the-transport fix from T3 is preserved unchanged inside the new async `createTransport`. Widened `BuildProgramDeps`/`registerMcpCommand` to `() => Promise<McpServer>`/`() => Promise<Transport>`; `commands/mcp.ts`'s action now `await`s both factories before connecting. RED (before the fix, with the test's fakes already changed to async factories `async () => server`/`async () => transport`): `TypeError: server.connect is not a function` (thrown from the still-synchronous `mcp.ts` calling `.connect` directly on the unawaited Promise) — confirmed by running the test against the old command code before touching it. GREEN on the first implementation once `mcp.ts` awaited both factories: 2/2. No other test call sites needed changes — the other 7 `buildProgram(...)` fake-factory stubs across `program.test.ts`/`sync.test.ts`/`status.test.ts`/`card.test.ts`/`index.test.ts`/`search.test.ts`/`question.test.ts` all use `(() => { throw ... }) as never`, and `as never` is assignable to any type (including the now-async factory type) so they compiled and passed unchanged; confirmed by `pnpm check` staying green without editing them. Authored changed lines: 68 (`git show --stat c930b34 -- . ':!pnpm-lock.yaml'`). |

Verification tier (RDD off): pending `gentle-ai review assess --base-ref 989ce93 --committed-only` after the writer returns.

## Next step

Feature complete: T1–T4 implemented, tested, verified, and committed on
`feat/mcp-server` (task commits `172b209`, `6649049`, `80a39bf`, `c930b34`;
this closing `docs:` commit). All six tools (`catalog_status`, `catalog_sync`,
`catalog_index`, `search_cards`, `get_card`, `ask_question`) work end to end
over real stdio against a real synced-and-indexed catalog
(`scripts/mcp-smoke.mjs`), and the raw JSON-RPC handshake was verified
directly (no client library) in T4.

Two runtime defects were found by the parent's spot checks and fixed by the
writer, both confirmed with before/after measurements:
- **T3**: `StdioServerTransport` (SDK 1.30.1) never fires `onclose` on a
  plain stdin EOF (it only listens for `'data'`/`'error'`, never `'end'`),
  which the `mcp` command's close-promise depended on; fixed by closing the
  transport explicitly on stdin `'end'` in `container.ts`'s `createTransport`.
- **T4**: `container.ts` imported the MCP SDK and adapter statically, so
  every CLI command (not just `mcp`) paid their ~70ms load cost (`--version`
  0.04s → 0.10s, `search` 0.05s → 0.11s); fixed by making both container
  factories async and loading the SDK/adapter via dynamic `import()` inside
  them, same pattern as the embeddings adapter. Confirmed back to ~0.04-0.05s
  for both commands after the fix, with the `mcp` command, the raw handshake,
  the closed-stdin exit, and the smoke script all still passing.

Delivery (merge, push, PR, chain strategy) is the user's decision; the branch
stacks on `feat/question-hybrid`, `feat/card-search`, `feat/catalog-sync`,
and `feat/bootstrap-typescript-cli`, all unmerged. Parent may still want to
spot check or delegate an independent verifier per the
delegated-verification-gate tier before treating this as reviewed/mergeable.
