import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AskQuestion } from '../../application/use-cases/ask-question.js';
import type { FindInteractions } from '../../application/use-cases/find-interactions.js';
import type { GetCard } from '../../application/use-cases/get-card.js';
import type { GetCatalogStatus } from '../../application/use-cases/get-catalog-status.js';
import type { IndexCatalog } from '../../application/use-cases/index-catalog.js';
import type { SearchCards } from '../../application/use-cases/search-cards.js';
import type {
  SyncCatalog,
  SyncProgressStage,
} from '../../application/use-cases/sync-catalog.js';
import type { SearchQuery } from '../../domain/search-query.js';
import {
  askQuestionInputShape,
  askQuestionOutputShape,
  cardInteractionsInputShape,
  cardShape,
  catalogIndexInputShape,
  catalogIndexOutputShape,
  catalogStatusOutputShape,
  catalogSyncInputShape,
  catalogSyncOutputShape,
  findInteractionsResultShape,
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
}

/** Maps each sync stage to a 1..3 progress step, in stage order. */
const SYNC_STAGE_PROGRESS: Record<SyncProgressStage, number> = {
  checking: 1,
  downloading: 2,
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

  return server;
}
