# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

static HTML/CSS: a single self-contained page at `docs/index.html`, no build step, servable from GitHub Pages (`docs/` folder). User-confirmed.

## Users

Primary: developers who run an AI coding agent (Claude Code, Codex, or any MCP client) and want that agent to answer Yu-Gi-Oh! card questions from a local, trustworthy catalog instead of guessing card effects. They evaluate the tool from its README, a landing page, and a quick local run. User-confirmed.

Secondary (not the landing's target): players and deck builders using the CLI directly from a terminal.

## Product Purpose

`yugi-cli` mirrors the full YGOPRODeck card catalog (14,586 cards) into a local SQLite database and answers questions about it: exact full-text search with structured filters, multilingual semantic questions over a local vector index, evidence-backed card interactions, a stored card interaction graph, and bounded path search over that graph between two cards. The same use cases are exposed as a CLI and as an MCP server over stdio. Success means an agent or a person finds the right card, with its exact text and the sentence that proves an interaction, without a network call or an API key after the first sync.

## Positioning

Interactions are proven by quoting the exact sentence of card text that establishes them (candidate search plus a pure predicate re-check), and every CLI command is also a typed MCP tool backed by the identical use case. A card database website cannot truthfully claim local, offline, agent-native access with evidence sentences.

## Operating Context

- Installed from source: Node 22+, pnpm 10, `pnpm install && pnpm build`, binary `yugi-cli` (`dist/main.js`).
- Bootstrap order: `sync` (one ~25 MB download), then `index` (local ONNX model `Xenova/multilingual-e5-small`, ~144 MB cached once, a few minutes on CPU), then `question`. `search`, `card`, `interactions` need only `sync`; `path` needs `sync` then `graph`.
- Data lives in `~/.yugi-cli/cards.db` (override with `YUGI_CLI_HOME`).
- MCP registration: `claude mcp add yugi-cli -- node /absolute/path/to/yugi-cli/dist/main.js mcp`; Codex via `~/.codex/config.toml`.
- Every command supports `--json`; exit 0 on success, 1 on error with one line on stderr.

## Capabilities and Constraints

- Commands: `status`, `sync`, `index`, `search`, `card`, `question`, `interactions`, `graph`, `path`, `mcp` (all on the `feat/combo-path-search` branch; `path` and the two graph MCP tools are not yet merged to `main`).
- MCP tools (nine): `catalog_status`, `catalog_sync`, `catalog_index`, `search_cards`, `get_card`, `ask_question`, `card_interactions`, `catalog_graph`, `card_paths`.
- `question` quality: English phrasing close to card text works best; Spanish works through the multilingual model but game jargon that never appears in English card text may miss cards. The landing must not overclaim Spanish precision.
- Not published to npm; no public repository URL confirmed. The landing must not show an npm install line or a GitHub link until those exist.
- Not yet supported: deck files (`.ydk`), card prices, card sets. Deck-file analysis is the stated next feature.
- Terminology: card, catalog, archetype, Level/Rank/Link, Extra Deck, PSCT (problem-solving card text), evidence sentence, interaction groups (`mentioned_by_name`, `mentioned_by_archetype`, `enabled_by_properties`, `it_searches`, `it_summons`, `it_sets`, `it_requires`).

## Brand Commitments

Name: `yugi-cli`, lowercase, monospace-friendly. No logo, no wordmark, no brand colors exist. Voice of the README: precise, technical, no hype. User-confirmed: no other assets.

Standing visual preference (user-chosen on the first direction round): the category standard for developer-tool landings, played straight, dark and minimal, with Vercel (vercel.com) as the craft bar. Features and purpose lead; no gaming costume.

## Evidence on Hand

- Real CLI output captured from a local catalog (version 147.17, 14,586 cards, index built) is the only demonstrable evidence; samples may be re-captured with `node dist/main.js <command>`.
- README.md and AGENTS.md document every command and output format.
- Absent, must not be fabricated: testimonials, user counts, benchmarks, logos, screenshots of third-party clients, download numbers, pricing, npm package, GitHub stars or URL.

## Product Principles

1. Prove, never assert: every interaction claim is backed by a quoted card sentence, and the landing shows real output, not mockups.
2. Local first: one sync, then offline; no API key, no server, no telemetry.
3. One core, two doors: CLI and MCP call the same use cases, so what the terminal shows is exactly what the agent gets.
4. Exactness over recall where it matters: `search` and `card` are the precise tools; `question` is a semantic neighborhood tool and is described as such.
5. Agent-ready output: `--json` everywhere, typed schemas, single-line errors, stable exit codes.

## Accessibility & Inclusion

Content is bilingual in practice (Spanish questions against English card text); the page itself is written in English. No product-specific standard was established beyond ordinary web accessibility.
