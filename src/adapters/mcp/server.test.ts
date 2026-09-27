import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import type { GetCard } from '../../application/use-cases/get-card.js';
import { CardNotFoundError } from '../../application/use-cases/get-card.js';
import type { GetCatalogStatus } from '../../application/use-cases/get-catalog-status.js';
import type { SearchCards } from '../../application/use-cases/search-cards.js';
import { CatalogEmptyError } from '../../application/use-cases/search-cards.js';
import type { Card } from '../../domain/card.js';
import { CatalogVersion } from '../../domain/catalog-version.js';
import type { SearchQuery, SearchResult } from '../../domain/search-query.js';
import { type BuildMcpServerDeps, buildMcpServer } from './server.js';

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: 4731783,
    name: 'Preparation of Rites',
    type: 'Spell Card',
    frameType: 'spell',
    humanReadableType: 'Ritual Spell Card',
    description: 'Add 1 Ritual Monster from your Deck to your hand.',
    race: 'Ritual',
    archetype: null,
    attribute: null,
    level: null,
    atk: null,
    def: null,
    linkValue: null,
    linkMarkers: [],
    pendulumScale: null,
    pendulumDescription: null,
    monsterDescription: null,
    typeline: [],
    formats: ['TCG', 'OCG'],
    banlist: { tcg: null, ocg: null, goat: null },
    konamiId: null,
    tcgDate: '2013-01-01',
    ocgDate: '2012-01-01',
    hasEffect: true,
    mdRarity: null,
    staple: false,
    imageUrl: 'https://images.ygoprodeck.com/images/cards/4731783.jpg',
    ygoprodeckUrl: 'https://ygoprodeck.com/card/preparation-of-rites-4731783',
    ...overrides,
  };
}

function unusedGetCatalogStatus(): GetCatalogStatus {
  return {
    execute: async () => {
      throw new Error('not used in these tests');
    },
  } as unknown as GetCatalogStatus;
}

function unusedSearchCards(): SearchCards {
  return {
    execute: async () => {
      throw new Error('not used in these tests');
    },
  } as unknown as SearchCards;
}

function unusedGetCard(): GetCard {
  return {
    execute: async () => {
      throw new Error('not used in these tests');
    },
  } as unknown as GetCard;
}

async function connectedClient(deps: BuildMcpServerDeps): Promise<{
  client: Client;
  close: () => Promise<void>;
}> {
  const server = buildMcpServer(deps);
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await client.connect(clientTransport);
  return { client, close: () => client.close() };
}

function baseDeps(
  overrides: Partial<BuildMcpServerDeps> = {},
): BuildMcpServerDeps {
  return {
    version: '0.1.0',
    getCatalogStatus: unusedGetCatalogStatus(),
    searchCards: unusedSearchCards(),
    getCard: unusedGetCard(),
    ...overrides,
  };
}

describe('buildMcpServer', () => {
  it('lists catalog_status, search_cards and get_card with non-empty descriptions and documented schema properties', async () => {
    const { client, close } = await connectedClient(baseDeps());

    const { tools } = await client.listTools();

    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    expect([...byName.keys()]).toEqual(
      expect.arrayContaining(['catalog_status', 'search_cards', 'get_card']),
    );

    for (const name of ['catalog_status', 'search_cards', 'get_card']) {
      const tool = byName.get(name);
      expect(tool?.description).toBeTruthy();
      expect(tool?.description?.length).toBeGreaterThan(10);
    }

    const searchCards = byName.get('search_cards');
    expect(Object.keys(searchCards?.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining([
        'text',
        'name',
        'type',
        'frameType',
        'race',
        'attribute',
        'archetype',
        'level',
        'atk',
        'def',
        'linkValue',
        'pendulumScale',
        'format',
        'banTcg',
        'banOcg',
        'hasEffect',
        'limit',
        'offset',
      ]),
    );
    expect(Object.keys(searchCards?.outputSchema?.properties ?? {})).toEqual(
      expect.arrayContaining(['total', 'cards', 'offset', 'count']),
    );

    const getCard = byName.get('get_card');
    expect(Object.keys(getCard?.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining(['id', 'name']),
    );

    await close();
  });

  it('catalog_status calls the use case and returns its result as structuredContent and text', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const result = {
      remote: version,
      local: { version, cardCount: 14586 },
      state: 'up-to-date' as const,
      vectors: null,
    };
    const { client, close } = await connectedClient(
      baseDeps({
        getCatalogStatus: {
          execute: async () => result,
        } as unknown as GetCatalogStatus,
      }),
    );

    const response = await client.callTool({
      name: 'catalog_status',
      arguments: {},
    });

    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(result);
    expect(response.content).toEqual([
      { type: 'text', text: JSON.stringify(result) },
    ]);

    await close();
  });

  it('search_cards forwards arguments to the use case as a SearchQuery and returns the result as structuredContent and text', async () => {
    const receivedQueries: Partial<SearchQuery>[] = [];
    const card = makeCard();
    const searchResult: SearchResult = { total: 1, cards: [card] };
    const { client, close } = await connectedClient(
      baseDeps({
        searchCards: {
          execute: async (query: Partial<SearchQuery>) => {
            receivedQueries.push(query);
            return searchResult;
          },
        } as unknown as SearchCards,
      }),
    );

    const response = await client.callTool({
      name: 'search_cards',
      arguments: {
        text: '"ritual monster" "to your hand"',
        type: ['Spell Card'],
        limit: 3,
      },
    });

    expect(receivedQueries).toEqual([
      {
        text: '"ritual monster" "to your hand"',
        type: ['Spell Card'],
        limit: 3,
        offset: undefined,
      },
    ]);
    expect(response.isError).toBeFalsy();
    const expectedOutput = { total: 1, cards: [card], offset: 0, count: 1 };
    expect(response.structuredContent).toEqual(expectedOutput);
    expect(response.content).toEqual([
      { type: 'text', text: JSON.stringify(expectedOutput) },
    ]);

    await close();
  });

  it('surfaces a CatalogEmptyError from search_cards as isError with the same message', async () => {
    const { client, close } = await connectedClient(
      baseDeps({
        searchCards: {
          execute: async () => {
            throw new CatalogEmptyError();
          },
        } as unknown as SearchCards,
      }),
    );

    const response = await client.callTool({
      name: 'search_cards',
      arguments: {},
    });

    expect(response.isError).toBe(true);
    const text = (response.content as { type: string; text: string }[])[0]
      ?.text;
    expect(text).toContain('Catalog is empty. Run "yugi-cli sync" first.');

    await close();
  });

  it('rejects invalid arguments (limit out of range) as isError, before the handler runs', async () => {
    let called = false;
    const { client, close } = await connectedClient(
      baseDeps({
        searchCards: {
          execute: async () => {
            called = true;
            return { total: 0, cards: [] };
          },
        } as unknown as SearchCards,
      }),
    );

    const response = await client.callTool({
      name: 'search_cards',
      arguments: { limit: 999 },
    });

    expect(response.isError).toBe(true);
    expect(called).toBe(false);

    await close();
  });

  it('get_card looks up by id and returns the card as structuredContent and text', async () => {
    const card = makeCard();
    const receivedInputs: unknown[] = [];
    const { client, close } = await connectedClient(
      baseDeps({
        getCard: {
          execute: async (input: unknown) => {
            receivedInputs.push(input);
            return card;
          },
        } as unknown as GetCard,
      }),
    );

    const response = await client.callTool({
      name: 'get_card',
      arguments: { id: 4731783 },
    });

    expect(receivedInputs).toEqual([{ id: 4731783 }]);
    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(card);
    expect(response.content).toEqual([
      { type: 'text', text: JSON.stringify(card) },
    ]);

    await close();
  });

  it('get_card looks up by name', async () => {
    const card = makeCard();
    const receivedInputs: unknown[] = [];
    const { client, close } = await connectedClient(
      baseDeps({
        getCard: {
          execute: async (input: unknown) => {
            receivedInputs.push(input);
            return card;
          },
        } as unknown as GetCard,
      }),
    );

    const response = await client.callTool({
      name: 'get_card',
      arguments: { name: 'Preparation of Rites' },
    });

    expect(receivedInputs).toEqual([{ name: 'Preparation of Rites' }]);
    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(card);

    await close();
  });

  it('get_card is an isError when neither id nor name is given', async () => {
    const { client, close } = await connectedClient(baseDeps());

    const response = await client.callTool({
      name: 'get_card',
      arguments: {},
    });

    expect(response.isError).toBe(true);
    const text = (response.content as { type: string; text: string }[])[0]
      ?.text;
    expect(text).toContain('exactly one');

    await close();
  });

  it('get_card is an isError when both id and name are given', async () => {
    const { client, close } = await connectedClient(baseDeps());

    const response = await client.callTool({
      name: 'get_card',
      arguments: { id: 1, name: 'Foo' },
    });

    expect(response.isError).toBe(true);
    const text = (response.content as { type: string; text: string }[])[0]
      ?.text;
    expect(text).toContain('exactly one');

    await close();
  });

  it('surfaces a CardNotFoundError from get_card as isError with the same message', async () => {
    const { client, close } = await connectedClient(
      baseDeps({
        getCard: {
          execute: async () => {
            throw new CardNotFoundError('999');
          },
        } as unknown as GetCard,
      }),
    );

    const response = await client.callTool({
      name: 'get_card',
      arguments: { id: 999 },
    });

    expect(response.isError).toBe(true);
    const text = (response.content as { type: string; text: string }[])[0]
      ?.text;
    expect(text).toContain('Card not found: 999');

    await close();
  });
});
