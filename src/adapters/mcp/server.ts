import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { GetCard } from '../../application/use-cases/get-card.js';
import type { GetCatalogStatus } from '../../application/use-cases/get-catalog-status.js';
import type { SearchCards } from '../../application/use-cases/search-cards.js';
import type { SearchQuery } from '../../domain/search-query.js';
import {
  cardShape,
  catalogStatusOutputShape,
  getCardInputShape,
  searchCardsInputShape,
  searchCardsOutputShape,
} from './schemas.js';

export interface BuildMcpServerDeps {
  version: string;
  getCatalogStatus: GetCatalogStatus;
  searchCards: SearchCards;
  getCard: GetCard;
}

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

  return server;
}
