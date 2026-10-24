import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { DeckSource } from '../../application/ports/deck-source.js';
import type { AnalyzeDeck } from '../../application/use-cases/analyze-deck.js';
import type { AskQuestion } from '../../application/use-cases/ask-question.js';
import type {
  BuildCardGraph,
  ProgressStage as GraphProgressStage,
} from '../../application/use-cases/build-card-graph.js';
import type { FindInteractions } from '../../application/use-cases/find-interactions.js';
import type { FindPaths } from '../../application/use-cases/find-paths.js';
import type { GetCard } from '../../application/use-cases/get-card.js';
import type { GetCatalogStatus } from '../../application/use-cases/get-catalog-status.js';
import type { IndexCatalog } from '../../application/use-cases/index-catalog.js';
import type { SearchCards } from '../../application/use-cases/search-cards.js';
import type {
  SyncCatalog,
  SyncProgressStage,
} from '../../application/use-cases/sync-catalog.js';
import { type DeckList, parseDeckText, parseYdk } from '../../domain/deck.js';
import type { SearchQuery } from '../../domain/search-query.js';
import {
  askQuestionInputShape,
  askQuestionOutputShape,
  cardInteractionsInputShape,
  cardPathsInputShape,
  cardShape,
  catalogGraphInputShape,
  catalogGraphOutputShape,
  catalogIndexInputShape,
  catalogIndexOutputShape,
  catalogStatusOutputShape,
  catalogSyncInputShape,
  catalogSyncOutputShape,
  deckAnalyzeInputShape,
  deckAnalyzeResultShape,
  findInteractionsResultShape,
  findPathsResultShape,
  getCardInputShape,
  searchCardsInputShape,
  searchCardsOutputShape,
} from './schemas.js';

export interface BuildMcpServerDeps {
  version: string;
  getCatalogStatus: GetCatalogStatus;
  searchCards: SearchCards;
  getCard: GetCard;
  syncCatalog: SyncCatalog;
  indexCatalog: IndexCatalog;
  askQuestion: AskQuestion;
  findInteractions: FindInteractions;
  buildCardGraph: BuildCardGraph;
  findPaths: FindPaths;
  analyzeDeck: AnalyzeDeck;
  deckSource: DeckSource;
}

/** Maps each sync stage to a 1..3 progress step, in stage order. */
const SYNC_STAGE_PROGRESS: Record<SyncProgressStage, number> = {
  checking: 1,
  downloading: 2,
  storing: 3,
};

/** Maps each graph build stage to a 1..3 progress step, in stage order. */
const GRAPH_STAGE_PROGRESS: Record<GraphProgressStage, number> = {
  loading: 1,
  extracting: 2,
  storing: 3,
};

/**
 * Wraps a use case's plain-interface result as the MCP `content`/
 * `structuredContent` pair every tool handler returns. `structuredContent`'s
 * declared type carries a string index signature (so the SDK can validate it
 * against a JSON Schema at runtime) that plain domain interfaces like `Card`
 * don't declare; the cast bridges that TypeScript-only gap; `JSON.stringify`
 * and the SDK's schema validation both operate on `value`'s own enumerable
 * properties regardless of which static type describes it.
 */
function textResult<T extends object>(
  value: T,
): {
  content: { type: 'text'; text: string }[];
  structuredContent: Record<string, unknown>;
} {
  return {
    content: [{ type: 'text', text: JSON.stringify(value) }],
    structuredContent: value as unknown as Record<string, unknown>,
  };
}

interface StructuredEntry {
  id?: number;
  name?: string;
  copies?: number;
}

interface StructuredDeck {
  name?: string | null;
  main: StructuredEntry[];
  extra?: StructuredEntry[];
  side?: StructuredEntry[];
}

function toDeckEntries(section: string, entries: StructuredEntry[]) {
  return entries.map((entry) => {
    if ((entry.id === undefined) === (entry.name === undefined)) {
      throw new Error(
        `deck_analyze ${section} entries require exactly one of "id" or "name"`,
      );
    }
    return {
      ref:
        entry.id !== undefined
          ? { id: entry.id }
          : { name: entry.name as string },
      copies: entry.copies ?? 1,
    };
  });
}

function toDeckList(deck: StructuredDeck): DeckList {
  return {
    name: deck.name ?? null,
    main: toDeckEntries('main', deck.main),
    extra: toDeckEntries('extra', deck.extra ?? []),
    side: toDeckEntries('side', deck.side ?? []),
  };
}

export function buildMcpServer(deps: BuildMcpServerDeps): McpServer {
  const server = new McpServer({ name: 'yugi-cli', version: deps.version });

  server.registerTool(
    'catalog_status',
    {
      title: 'Catalog status',
      description:
        'Report the local and remote YGOPRODeck catalog versions, whether the local mirror is up to date, and whether a vector index (needed by ask_question) has been built.',
      inputSchema: {},
      outputSchema: catalogStatusOutputShape,
    },
    async () => textResult(await deps.getCatalogStatus.execute()),
  );

  server.registerTool(
    'search_cards',
    {
      title: 'Search cards',
      description:
        'Precise, deterministic full-text and structured search over the local card catalog. Run catalog_sync first on a fresh machine. ' +
        'Query syntax for "text" (matched against name/description/archetype/race/type; and "name", matched against the name only): whitespace-separated terms combine with implicit AND; wrap multiple words in "quotes" to match an exact phrase; a trailing "word*" matches any word with that prefix. ' +
        'Structured filters (type, frameType, race, attribute, archetype, level, atk, def, linkValue, pendulumScale, format, banTcg, banOcg, hasEffect) combine with AND and with the text query. ' +
        'Prefer this tool over ask_question whenever you know the exact wording or filters you need: it is exact and reproducible, while ask_question is a semantic neighborhood tool.',
      inputSchema: searchCardsInputShape,
      outputSchema: searchCardsOutputShape,
    },
    async (args) => {
      const { text, name, limit, offset, ...filters } = args;
      const query: Partial<SearchQuery> = {
        text,
        name,
        ...filters,
        limit,
        offset,
      };
      const result = await deps.searchCards.execute(query);
      const output = {
        total: result.total,
        cards: result.cards,
        offset: offset ?? 0,
        count: result.cards.length,
      };
      return textResult(output);
    },
  );

  server.registerTool(
    'get_card',
    {
      title: 'Get card',
      description:
        'Look up exactly one card in full detail, by its numeric id or its exact (case-insensitive) name. Provide exactly one of "id" or "name".',
      inputSchema: getCardInputShape,
      outputSchema: cardShape,
    },
    async (args) => {
      if ((args.id === undefined) === (args.name === undefined)) {
        throw new Error('get_card requires exactly one of "id" or "name"');
      }
      const input =
        args.id !== undefined ? { id: args.id } : { name: args.name as string };
      const card = await deps.getCard.execute(input);
      return textResult(card);
    },
  );

  server.registerTool(
    'catalog_sync',
    {
      title: 'Sync catalog',
      description:
        'Download the complete YGOPRODeck card catalog (~25 MB) and mirror it locally. Must run first on a fresh machine, before search_cards, get_card, catalog_index, or ask_question can do anything useful. Idempotent: skips the download when the local catalog already matches the remote version, unless "force" is set.',
      inputSchema: catalogSyncInputShape,
      outputSchema: catalogSyncOutputShape,
    },
    async (args, extra) => {
      const progressToken = extra._meta?.progressToken;
      const pending: Promise<void>[] = [];
      const result = await deps.syncCatalog.execute({
        force: args.force,
        onProgress:
          progressToken === undefined
            ? undefined
            : (stage: SyncProgressStage) => {
                pending.push(
                  extra.sendNotification({
                    method: 'notifications/progress',
                    params: {
                      progressToken,
                      progress: SYNC_STAGE_PROGRESS[stage],
                      total: 3,
                      message: stage,
                    },
                  }),
                );
              },
      });
      await Promise.all(pending);
      return textResult(result);
    },
  );

  server.registerTool(
    'catalog_index',
    {
      title: 'Index catalog',
      description:
        'Embed the local card catalog with a local multilingual model and store the vectors, so ask_question can do semantic search. Requires catalog_sync to have run first. Takes a few minutes on first run (downloading and loading the model, then embedding every card): clients with short tool-call timeouts should instead run "yugi-cli index" from a shell. Idempotent: skips re-embedding when the index already matches the current model and catalog, unless "force" is set.',
      inputSchema: catalogIndexInputShape,
      outputSchema: catalogIndexOutputShape,
    },
    async (args, extra) => {
      const progressToken = extra._meta?.progressToken;
      const pending: Promise<void>[] = [];
      const result = await deps.indexCatalog.execute({
        force: args.force,
        onProgress:
          progressToken === undefined
            ? undefined
            : (done: number, total: number) => {
                pending.push(
                  extra.sendNotification({
                    method: 'notifications/progress',
                    params: {
                      progressToken,
                      progress: done,
                      total,
                      message: `Embedding ${done}/${total} cards`,
                    },
                  }),
                );
              },
      });
      await Promise.all(pending);
      return textResult(result);
    },
  );

  server.registerTool(
    'ask_question',
    {
      title: 'Ask a question',
      description:
        'Answer a natural-language question about the card catalog with hybrid (vector + full-text) retrieval, fused by reciprocal rank fusion. Requires catalog_index to have been built first. This is a semantic neighborhood tool, not an exact-match tool: it works best with English phrasing close to real card text (e.g. "add a ritual monster from your deck to your hand"), and can miss precise matches for Spanish or jargon-heavy questions. When you know the exact wording or filters you need, prefer search_cards instead: it is exact and reproducible. Each returned card carries its fused score plus its vector and text ranks (null when it did not appear in that leg). Structured filters narrow the fused candidates the same way they narrow search_cards.',
      inputSchema: askQuestionInputShape,
      outputSchema: askQuestionOutputShape,
    },
    async (args) => {
      const { question, limit, ...filters } = args;
      const result = await deps.askQuestion.execute({
        question,
        limit,
        filters,
      });
      return textResult(result);
    },
  );

  server.registerTool(
    'card_interactions',
    {
      title: 'Card interactions',
      description:
        'Deterministic interaction finder for one card. Returns seven groups with evidence: "mentioned_by_name" and "mentioned_by_archetype" (cards whose text quotes the card\'s name/archetype), "enabled_by_properties" (cards whose text references the card\'s Attribute, Type, Level/Rank window, or Extra Deck frame — ranked by how many properties the evidence sentence matches; this is how property-based enablers such as a Fusion that banishes "a Level 6 or higher DARK Spellcaster you control" are found), "it_searches"/"it_summons"/"it_sets" (cards this card\'s own text adds, Special Summons, or Sets; evidence is this card\'s own sentence), and "it_requires" (cards satisfying this card\'s own Extra Deck material line, in-text material/cost clause, or "you control" condition; evidence is this card\'s own sentence). "unresolved" lists effect/requirement targets the parser could not constrain (read the card text yourself); "truncated": true means totals are a lower bound. Recipe: call it on the starting card, follow promising hits with further card_interactions calls, verify the exact text with get_card, and narrow with the structured filters (e.g. frameType: ["fusion"]) when a group is large. Results are candidates for human verification, not rulings.',
      inputSchema: cardInteractionsInputShape,
      outputSchema: findInteractionsResultShape,
    },
    async (args) => {
      if ((args.id === undefined) === (args.name === undefined)) {
        throw new Error(
          'card_interactions requires exactly one of "id" or "name"',
        );
      }
      const { id, name, limit, ...filters } = args;
      const input =
        id !== undefined
          ? { id, limit, filters }
          : { name: name as string, limit, filters };
      const result = await deps.findInteractions.execute(input);
      return textResult(result);
    },
  );

  server.registerTool(
    'catalog_graph',
    {
      title: 'Build card graph',
      description:
        'Build the local card relationship graph (searches, summons, sets, material_for, enables, mentions edges extracted from card text) that card_paths walks. Requires catalog_sync to have run first. Takes seconds to a minute on first run. Idempotent: skips the rebuild (built: false) when the graph already matches the current catalog and extractor version, unless "force" is set.',
      inputSchema: catalogGraphInputShape,
      outputSchema: catalogGraphOutputShape,
    },
    async (args, extra) => {
      const progressToken = extra._meta?.progressToken;
      const pending: Promise<void>[] = [];
      const result = await deps.buildCardGraph.execute({
        force: args.force,
        onProgress:
          progressToken === undefined
            ? undefined
            : ({ stage }) => {
                pending.push(
                  extra.sendNotification({
                    method: 'notifications/progress',
                    params: {
                      progressToken,
                      progress: GRAPH_STAGE_PROGRESS[stage],
                      total: 3,
                      message: stage,
                    },
                  }),
                );
              },
      });
      await Promise.all(pending);
      return textResult(result);
    },
  );

  server.registerTool(
    'card_paths',
    {
      title: 'Card paths',
      description:
        'Find ranked paths between two cards over the local card graph: each path is a chain of steps (searches, summons, sets, material_for, enables, mentions) with a confidence and the card-text sentence that justifies it. Provide exactly one of "fromId"/"fromName" and exactly one of "toId"/"toName". Requires catalog_sync and catalog_graph to have run first. A step with kind "generic" is a broad requirement (e.g. any LIGHT monster) re-resolved at query time rather than a stored edge. "truncated": true means the search hit its exploration cap, so the paths are a lower bound, not exhaustive. Pass "via" (up to 5 cards, each exactly one of id/name) to force the path through ordered waypoints: each segment is searched on its own, so a long line that the plain search never surfaces can be found, and "maxSteps" stays the total budget (at least one step per segment). Narrow with "format" (e.g. "TCG": every card on a path must be legal in that format), raise "minConfidence" to drop weak "mentions" links, or widen "maxSteps" (1-6, default 4). Paths are candidates for human verification: confirm each step\'s wording with get_card before treating it as a ruling.',
      inputSchema: cardPathsInputShape,
      outputSchema: findPathsResultShape,
    },
    async (args) => {
      if ((args.fromId === undefined) === (args.fromName === undefined)) {
        throw new Error(
          'card_paths requires exactly one of "fromId" or "fromName"',
        );
      }
      if ((args.toId === undefined) === (args.toName === undefined)) {
        throw new Error(
          'card_paths requires exactly one of "toId" or "toName"',
        );
      }
      const { fromId, fromName, toId, toName, ...options } = args;
      const result = await deps.findPaths.execute({
        from: fromId !== undefined ? { id: fromId } : { name: fromName },
        to: toId !== undefined ? { id: toId } : { name: toName },
        ...options,
      });
      return textResult(result);
    },
  );

  server.registerTool(
    'deck_analyze',
    {
      title: 'Analyze deck',
      description:
        'Analyze a whole Yu-Gi-Oh! deck against the local catalog. Provide exactly one deck source: "url" (a https://ygoprodeck.com/deck/... page), "ydk" (raw .ydk file text), "list" (plain card list text, e.g. "3 Ash Blossom & Joyous Spring" with Main/Extra/Side headings), or "deck" (structured { name?, main, extra?, side? } where each entry is { id | name, copies? } with exactly one of id/name). Returns resolved sections, statistics and legality violations (never thrown), the intra-deck interaction graph (searches/summons/sets/material_for/enables/mentions edges between deck cards) with per-Extra-Deck-card material options and one validated example, card roles (starter, extender, hand_trap, non_engine, brick; override with "tags" keyed by card name or id) and opening-hand probabilities. The side deck is excluded from the graph and roles unless "includeSide" is set; "format" (tcg or ocg) selects legality rules. Requires catalog_sync to have run first. Roles and edges are heuristics from card text: verify wording with get_card before treating them as rulings.',
      inputSchema: deckAnalyzeInputShape,
      outputSchema: deckAnalyzeResultShape,
    },
    async (args) => {
      const { url, ydk, list, deck, ...options } = args;
      const given = [url, ydk, list, deck].filter((v) => v !== undefined);
      if (given.length !== 1) {
        throw new Error(
          'deck_analyze requires exactly one of "url", "ydk", "list" or "deck"',
        );
      }
      let resolved: DeckList;
      if (url !== undefined) resolved = await deps.deckSource.fetchDeck(url);
      else if (ydk !== undefined) resolved = parseYdk(ydk);
      else if (list !== undefined) resolved = parseDeckText(list);
      else resolved = toDeckList(deck as StructuredDeck);
      return textResult(
        await deps.analyzeDeck.execute({ deck: resolved, ...options }),
      );
    },
  );

  return server;
}
