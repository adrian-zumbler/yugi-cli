import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import type { DeckSource } from '../../application/ports/deck-source.js';
import type {
  AnalyzeDeck,
  AnalyzeDeckInput,
  AnalyzeDeckResult,
} from '../../application/use-cases/analyze-deck.js';
import type { AskQuestion } from '../../application/use-cases/ask-question.js';
import {
  VectorIndexMissingError,
  VectorIndexStaleError,
} from '../../application/use-cases/ask-question.js';
import type {
  BuildCardGraph,
  BuildCardGraphResult,
} from '../../application/use-cases/build-card-graph.js';
import type {
  FindInteractions,
  FindInteractionsInput,
  FindInteractionsResult,
} from '../../application/use-cases/find-interactions.js';
import type {
  FindPaths,
  FindPathsInput,
  FindPathsResult,
} from '../../application/use-cases/find-paths.js';
import {
  GraphMissingError,
  GraphStaleError,
} from '../../application/use-cases/find-paths.js';
import type { GetCard } from '../../application/use-cases/get-card.js';
import { CardNotFoundError } from '../../application/use-cases/get-card.js';
import type { GetCatalogStatus } from '../../application/use-cases/get-catalog-status.js';
import type { IndexCatalog } from '../../application/use-cases/index-catalog.js';
import type { SearchCards } from '../../application/use-cases/search-cards.js';
import { CatalogEmptyError } from '../../application/use-cases/search-cards.js';
import type { SyncCatalog } from '../../application/use-cases/sync-catalog.js';
import type { Card } from '../../domain/card.js';
import { CatalogVersion } from '../../domain/catalog-version.js';
import type { DeckList } from '../../domain/deck.js';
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
    alternateIds: [],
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

function unusedSyncCatalog(): SyncCatalog {
  return {
    execute: async () => {
      throw new Error('not used in these tests');
    },
  } as unknown as SyncCatalog;
}

function unusedIndexCatalog(): IndexCatalog {
  return {
    execute: async () => {
      throw new Error('not used in these tests');
    },
  } as unknown as IndexCatalog;
}

function unusedAskQuestion(): AskQuestion {
  return {
    execute: async () => {
      throw new Error('not used in these tests');
    },
  } as unknown as AskQuestion;
}

function unusedFindInteractions(): FindInteractions {
  return {
    execute: async () => {
      throw new Error('not used in these tests');
    },
  } as unknown as FindInteractions;
}

function unusedBuildCardGraph(): BuildCardGraph {
  return {
    execute: async () => {
      throw new Error('not used in these tests');
    },
  } as unknown as BuildCardGraph;
}

function unusedFindPaths(): FindPaths {
  return {
    execute: async () => {
      throw new Error('not used in these tests');
    },
  } as unknown as FindPaths;
}

function unusedAnalyzeDeck(): AnalyzeDeck {
  return {
    execute: async () => {
      throw new Error('not used in these tests');
    },
  } as unknown as AnalyzeDeck;
}

function unusedDeckSource(): DeckSource {
  return {
    fetchDeck: async () => {
      throw new Error('not used in these tests');
    },
  };
}

function makeDeckResult(): AnalyzeDeckResult {
  const rites = makeCard();
  const witch = makeCard({
    id: 99,
    name: 'Cyberse Contract Witch',
    type: 'Link Monster',
    frameType: 'link',
    typeline: ['Cyberse', 'Link', 'Effect'],
    level: null,
  });
  const edge = {
    from: { id: rites.id, name: rites.name },
    to: { id: 99, name: witch.name },
    kind: 'enables' as const,
    evidence: 'You control a monster.',
    confidence: 0.7,
  };
  return {
    deck: {
      name: 'Sample',
      main: [{ card: rites, copies: 3 }],
      extra: [{ card: witch, copies: 1 }],
      side: [],
    },
    format: 'tcg',
    includeSide: false,
    stats: {
      counts: {
        main: { copies: 3, unique: 1 },
        extra: { copies: 1, unique: 1 },
        side: { copies: 0, unique: 0 },
      },
      main: {
        monsters: 0,
        spells: 3,
        traps: 0,
        byMonsterKind: {},
        byLevel: {},
        byAttribute: {},
        byRace: {},
        bySpellTrapRace: { Ritual: 3 },
        byArchetype: {},
      },
      extra: {
        byFrame: { fusion: 0, synchro: 0, xyz: 0, link: 1 },
        byLevel: {},
      },
      violations: [
        {
          kind: 'section_size',
          section: 'main',
          cardId: null,
          cardName: null,
          message: 'main deck has 3 cards; minimum is 40',
        },
      ],
    },
    graph: {
      cards: [
        {
          id: rites.id,
          name: rites.name,
          section: 'main',
          copies: 3,
          outgoing: [edge],
          incoming: [],
        },
      ],
      edges: [edge],
      materialOptions: [
        {
          target: { id: 99, name: witch.name },
          summonKind: 'link',
          level: null,
          line: '2 monsters',
          fragments: [
            {
              text: '2 monsters',
              min: 2,
              max: null,
              nonTuner: false,
              candidates: [{ id: 1, name: 'Some Monster' }],
            },
          ],
          example: null,
        },
      ],
      report: {
        structuredSpecs: 1,
        broadSpecsSkipped: 0,
        unresolvedSpecs: 0,
      },
    },
    roles: {
      assignments: [
        {
          card: { id: rites.id, name: rites.name },
          copies: 3,
          role: 'starter',
          source: 'heuristic',
          evidence: 'Add 1 Ritual Monster from your Deck to your hand.',
        },
      ],
      counts: {
        starter: 3,
        extender: 0,
        hand_trap: 0,
        non_engine: 0,
        brick: 0,
      },
    },
    probabilities: {
      deckSize: 3,
      starters: 3,
      handTraps: 0,
      bricks: 0,
      hands: [
        {
          handSize: 5,
          atLeastOneStarter: 1,
          atLeastOneHandTrap: 0,
          atLeastOneBrick: 0,
          starterAndNoBrick: 1,
        },
      ],
    },
  };
}

function makePathsResult(): FindPathsResult {
  const from = makeCard({ id: 47, name: 'Diabellstar the Black Witch' });
  const to = makeCard({ id: 99, name: 'Cyberse Contract Witch' });
  return {
    from,
    to,
    paths: [
      {
        score: 0.7,
        steps: [
          {
            from: { id: 47, name: from.name },
            to: { id: 50, name: 'Middle Card' },
            kind: 'summons',
            confidence: 0.9,
            evidence: 'Special Summon "Middle Card".',
          },
          {
            from: { id: 50, name: 'Middle Card' },
            to: { id: 99, name: to.name },
            kind: 'generic',
            confidence: 0.7,
            evidence: 'Uses any LIGHT monster.',
          },
        ],
      },
    ],
    explored: 12,
    truncated: false,
  };
}

function makeGraphResult(
  overrides: Partial<BuildCardGraphResult> = {},
): BuildCardGraphResult {
  return {
    built: true,
    status: {
      catalogVersion: '{"version":"1"}',
      extractorVersion: 1,
      edgeCount: 5,
    },
    report: {
      cardCount: 10,
      cardsWithOutgoing: 3,
      cardsWithIncoming: 4,
      edgesByKind: {
        searches: 1,
        summons: 1,
        sets: 0,
        sends: 0,
        material_for: 1,
        enables: 0,
        mentions: 2,
      },
      structuredSpecs: 6,
      broadSpecsSkipped: 1,
      unresolvedSpecs: 2,
    },
    elapsedMs: 42,
    ...overrides,
  };
}

/**
 * A realistic `FindInteractionsResult` fixture: one hit per group type
 * (`mentioned_by_name`, `mentioned_by_archetype`, `enabled_by_properties`),
 * one `it_*` group carrying both `effects` and `unresolved`, and
 * `truncated: true` on the property group.
 */
function makeInteractionsResult(source: Card): FindInteractionsResult {
  const mentionedByName = makeCard({
    id: 1001,
    name: 'Cyberse Contract Witch',
    description: '"Diabellstar the Black Witch" can be used as material.',
  });
  const mentionedByArchetype = makeCard({
    id: 1002,
    name: 'Deception of the Sinful Spoils',
    archetype: 'Sinful Spoils',
    description: 'Set 1 "Sinful Spoils" Spell/Trap from your Deck.',
  });
  const enabledByProperties = makeCard({
    id: 1003,
    name: 'Dark Magician of Destruction',
    frameType: 'fusion',
    description:
      'Must be Fusion Summoned by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
  });
  return {
    card: source,
    groups: [
      {
        group: 'mentioned_by_name',
        queries: [
          {
            group: 'mentioned_by_name',
            label: 'phrase "Diabellstar"',
            phrases: ['Diabellstar'],
          },
        ],
        total: 1,
        hits: [
          {
            card: mentionedByName,
            evidence: {
              sentence:
                '"Diabellstar the Black Witch" can be used as material.',
              matchedProperties: [],
            },
          },
        ],
        effects: [],
        unresolved: [],
        truncated: false,
      },
      {
        group: 'mentioned_by_archetype',
        queries: [
          {
            group: 'mentioned_by_archetype',
            label: 'phrase "Diabellstar"',
            phrases: ['Diabellstar'],
          },
        ],
        total: 1,
        hits: [
          {
            card: mentionedByArchetype,
            evidence: {
              sentence: 'Set 1 "Sinful Spoils" Spell/Trap from your Deck.',
              matchedProperties: [],
            },
          },
        ],
        effects: [],
        unresolved: [],
        truncated: true,
      },
      {
        group: 'enabled_by_properties',
        queries: [
          {
            group: 'enabled_by_properties',
            label: 'phrase "DARK Spellcaster"',
            phrases: ['DARK Spellcaster'],
          },
        ],
        total: 1,
        hits: [
          {
            card: enabledByProperties,
            evidence: {
              sentence:
                'Must be Fusion Summoned by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
              matchedProperties: ['DARK', 'Spellcaster', 'Level 6 or higher'],
            },
          },
        ],
        effects: [],
        unresolved: [],
        truncated: false,
      },
      {
        group: 'it_searches',
        queries: [],
        total: 0,
        hits: [],
        effects: [
          {
            action: 'search',
            from: ['Deck'],
            spec: { raw: 'Spell/Trap' },
            sentence: 'Add 1 Spell/Trap from your Deck to your hand.',
          },
        ],
        unresolved: ['Spell/Trap'],
        truncated: false,
      },
      {
        group: 'it_summons',
        queries: [],
        total: 0,
        hits: [],
        effects: [],
        unresolved: [],
        truncated: false,
      },
      {
        group: 'it_sets',
        queries: [],
        total: 0,
        hits: [],
        effects: [],
        unresolved: [],
        truncated: false,
      },
    ],
  };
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
    syncCatalog: unusedSyncCatalog(),
    indexCatalog: unusedIndexCatalog(),
    askQuestion: unusedAskQuestion(),
    findInteractions: unusedFindInteractions(),
    buildCardGraph: unusedBuildCardGraph(),
    findPaths: unusedFindPaths(),
    analyzeDeck: unusedAnalyzeDeck(),
    deckSource: unusedDeckSource(),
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
        'genericMaterial',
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

  it('lists catalog_sync, catalog_index and ask_question with documented schema properties', async () => {
    const { client, close } = await connectedClient(baseDeps());

    const { tools } = await client.listTools();

    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    for (const name of ['catalog_sync', 'catalog_index', 'ask_question']) {
      const tool = byName.get(name);
      expect(tool?.description).toBeTruthy();
      expect((tool?.description?.length ?? 0) > 10).toBe(true);
    }

    expect(
      Object.keys(byName.get('catalog_sync')?.inputSchema.properties ?? {}),
    ).toEqual(expect.arrayContaining(['force']));
    expect(
      Object.keys(byName.get('catalog_index')?.inputSchema.properties ?? {}),
    ).toEqual(expect.arrayContaining(['force']));
    expect(
      Object.keys(byName.get('ask_question')?.inputSchema.properties ?? {}),
    ).toEqual(
      expect.arrayContaining(['question', 'limit', 'type', 'archetype']),
    );

    await close();
  });

  it('catalog_sync forwards force and returns structuredContent equal to the use case result', async () => {
    const receivedOptions: { force?: boolean }[] = [];
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const result = {
      status: 'synced' as const,
      version,
      cardCount: 14586,
      durationMs: 1100,
      indexStale: false,
    };
    const { client, close } = await connectedClient(
      baseDeps({
        syncCatalog: {
          execute: async (options: { force?: boolean }) => {
            receivedOptions.push(options);
            return result;
          },
        } as unknown as SyncCatalog,
      }),
    );

    const response = await client.callTool({
      name: 'catalog_sync',
      arguments: { force: true },
    });

    expect(receivedOptions[0]?.force).toBe(true);
    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(result);

    await close();
  });

  it('catalog_sync forwards sync stage progress notifications only when the client requests them', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const receivedHasOnProgress: boolean[] = [];
    const { client, close } = await connectedClient(
      baseDeps({
        syncCatalog: {
          execute: async (options: {
            onProgress?: (stage: string, version?: CatalogVersion) => void;
          }) => {
            receivedHasOnProgress.push(options.onProgress !== undefined);
            options.onProgress?.('checking');
            options.onProgress?.('downloading', version);
            options.onProgress?.('storing', version);
            return {
              status: 'synced' as const,
              version,
              cardCount: 1,
              durationMs: 10,
              indexStale: false,
            };
          },
        } as unknown as SyncCatalog,
      }),
    );

    const notifications: unknown[] = [];
    await client.callTool({ name: 'catalog_sync', arguments: {} }, undefined, {
      onprogress: (notification) => notifications.push(notification),
    });

    expect(receivedHasOnProgress).toEqual([true]);
    expect(notifications).toEqual([
      { progress: 1, total: 3, message: 'checking' },
      { progress: 2, total: 3, message: 'downloading' },
      { progress: 3, total: 3, message: 'storing' },
    ]);

    await client.callTool({ name: 'catalog_sync', arguments: {} });

    expect(receivedHasOnProgress).toEqual([true, false]);

    await close();
  });

  it('catalog_index forwards force and returns structuredContent equal to the use case result', async () => {
    const receivedOptions: { force?: boolean }[] = [];
    const result = {
      status: 'indexed' as const,
      modelId: 'Xenova/multilingual-e5-small',
      dimensions: 384,
      cardCount: 14586,
      durationMs: 152300,
    };
    const { client, close } = await connectedClient(
      baseDeps({
        indexCatalog: {
          execute: async (options: { force?: boolean }) => {
            receivedOptions.push(options);
            return result;
          },
        } as unknown as IndexCatalog,
      }),
    );

    const response = await client.callTool({
      name: 'catalog_index',
      arguments: { force: true },
    });

    expect(receivedOptions[0]?.force).toBe(true);
    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(result);

    await close();
  });

  it('sends catalog_index progress notifications only when the client requests them', async () => {
    const receivedHasOnProgress: boolean[] = [];
    const { client, close } = await connectedClient(
      baseDeps({
        indexCatalog: {
          execute: async (options: {
            onProgress?: (done: number, total: number) => void;
          }) => {
            receivedHasOnProgress.push(options.onProgress !== undefined);
            options.onProgress?.(1500, 14586);
            options.onProgress?.(14586, 14586);
            return {
              status: 'indexed' as const,
              modelId: 'test-model',
              dimensions: 4,
              cardCount: 14586,
              durationMs: 1000,
            };
          },
        } as unknown as IndexCatalog,
      }),
    );

    const notifications: unknown[] = [];
    await client.callTool({ name: 'catalog_index', arguments: {} }, undefined, {
      onprogress: (notification) => notifications.push(notification),
    });

    expect(receivedHasOnProgress).toEqual([true]);
    expect(notifications).toEqual([
      {
        progress: 1500,
        total: 14586,
        message: expect.stringContaining('1500/14586'),
      },
      {
        progress: 14586,
        total: 14586,
        message: expect.stringContaining('14586/14586'),
      },
    ]);

    await client.callTool({ name: 'catalog_index', arguments: {} });

    expect(receivedHasOnProgress).toEqual([true, false]);

    await close();
  });

  it('ask_question forwards question, limit and filters, returning structuredContent equal to the use case result', async () => {
    const receivedInputs: unknown[] = [];
    const card = makeCard();
    const result = {
      question: 'add 1 Ritual Monster from your Deck to your hand',
      modelId: 'Xenova/multilingual-e5-small',
      cards: [{ card, score: 0.0282, vectorRank: 1, textRank: 1 }],
    };
    const { client, close } = await connectedClient(
      baseDeps({
        askQuestion: {
          execute: async (input: unknown) => {
            receivedInputs.push(input);
            return result;
          },
        } as unknown as AskQuestion,
      }),
    );

    const response = await client.callTool({
      name: 'ask_question',
      arguments: {
        question: 'add 1 Ritual Monster from your Deck to your hand',
        limit: 3,
        type: ['Spell Card'],
      },
    });

    expect(receivedInputs).toEqual([
      {
        question: 'add 1 Ritual Monster from your Deck to your hand',
        limit: 3,
        filters: { type: ['Spell Card'] },
      },
    ]);
    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(result);

    await close();
  });

  it('surfaces a VectorIndexMissingError from ask_question as isError with the same message', async () => {
    const { client, close } = await connectedClient(
      baseDeps({
        askQuestion: {
          execute: async () => {
            throw new VectorIndexMissingError();
          },
        } as unknown as AskQuestion,
      }),
    );

    const response = await client.callTool({
      name: 'ask_question',
      arguments: { question: 'test' },
    });

    expect(response.isError).toBe(true);
    const text = (response.content as { type: string; text: string }[])[0]
      ?.text;
    expect(text).toContain('No vector index. Run "yugi-cli index" first.');

    await close();
  });

  it('surfaces a VectorIndexStaleError from ask_question as isError with the same message', async () => {
    const { client, close } = await connectedClient(
      baseDeps({
        askQuestion: {
          execute: async () => {
            throw new VectorIndexStaleError('147.16', '147.17');
          },
        } as unknown as AskQuestion,
      }),
    );

    const response = await client.callTool({
      name: 'ask_question',
      arguments: { question: 'test' },
    });

    expect(response.isError).toBe(true);
    const text = (response.content as { type: string; text: string }[])[0]
      ?.text;
    expect(text).toContain(
      'Vector index was built for catalog 147.16 but the local catalog is 147.17. Run "yugi-cli index".',
    );

    await close();
  });

  it('lists card_interactions with a documented description and an input schema exposing id, name, limit, and the shared filters', async () => {
    const { client, close } = await connectedClient(baseDeps());

    const { tools } = await client.listTools();

    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    const tool = byName.get('card_interactions');
    expect(tool?.description).toBeTruthy();
    expect((tool?.description?.length ?? 0) > 10).toBe(true);
    expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining([
        'id',
        'name',
        'limit',
        'type',
        'frameType',
        'race',
        'attribute',
        'archetype',
        'format',
        'banTcg',
        'banOcg',
        'level',
        'atk',
        'def',
        'linkValue',
        'pendulumScale',
        'hasEffect',
        'genericMaterial',
      ]),
    );

    await close();
  });

  it('card_interactions validates an it_requires group with a mentions target spec and material/condition actions against its output schema', async () => {
    const source = makeCard({ id: 47, name: 'Diabellstar the Black Witch' });
    const requiredCard = makeCard({
      id: 59400890,
      name: 'Dark Magician of Destruction',
      attribute: 'DARK',
      race: 'Spellcaster',
      level: 8,
    });
    const result: FindInteractionsResult = {
      card: source,
      groups: [
        ...makeInteractionsResult(source).groups.slice(0, 6),
        {
          group: 'it_requires',
          queries: [],
          total: 1,
          hits: [
            {
              card: requiredCard,
              evidence: {
                sentence:
                  'by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
                matchedProperties: ['DARK', 'Spellcaster', 'Level 6 or higher'],
              },
            },
          ],
          effects: [
            {
              action: 'material',
              from: [],
              spec: {
                raw: 'Level 6 or higher DARK Spellcaster monster',
                level: { min: 6 },
                attribute: ['DARK'],
                race: ['Spellcaster'],
                kind: 'monster',
              },
              sentence:
                'by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
            },
            {
              action: 'condition',
              from: [],
              spec: {
                raw: 'Spell/Trap that mentions "Dark Magician"',
                kind: 'spell/trap',
                mentions: 'Dark Magician',
              },
              sentence: 'If you control a Spell/Trap that mentions it.',
            },
          ],
          unresolved: ['monsters with the same Type'],
          truncated: false,
        },
      ],
    };
    const { client, close } = await connectedClient(
      baseDeps({
        findInteractions: {
          execute: async () => result,
        } as unknown as FindInteractions,
      }),
    );

    const response = await client.callTool({
      name: 'card_interactions',
      arguments: { name: 'Diabellstar the Black Witch' },
    });

    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(result);

    await close();
  });

  it('card_interactions looks up by name and returns the use case result as structuredContent and text', async () => {
    const source = makeCard({ id: 47, name: 'Diabellstar the Black Witch' });
    const result = makeInteractionsResult(source);
    const receivedInputs: FindInteractionsInput[] = [];
    const { client, close } = await connectedClient(
      baseDeps({
        findInteractions: {
          execute: async (input: FindInteractionsInput) => {
            receivedInputs.push(input);
            return result;
          },
        } as unknown as FindInteractions,
      }),
    );

    const response = await client.callTool({
      name: 'card_interactions',
      arguments: { name: 'Diabellstar the Black Witch' },
    });

    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(result);
    expect(response.content).toEqual([
      { type: 'text', text: JSON.stringify(result) },
    ]);

    await close();
  });

  it('card_interactions looks up by id, forwarding { id } to the use case', async () => {
    const source = makeCard({ id: 47, name: 'Diabellstar the Black Witch' });
    const result = makeInteractionsResult(source);
    const receivedInputs: FindInteractionsInput[] = [];
    const { client, close } = await connectedClient(
      baseDeps({
        findInteractions: {
          execute: async (input: FindInteractionsInput) => {
            receivedInputs.push(input);
            return result;
          },
        } as unknown as FindInteractions,
      }),
    );

    const response = await client.callTool({
      name: 'card_interactions',
      arguments: { id: 47 },
    });

    expect(receivedInputs).toEqual([{ id: 47, limit: undefined, filters: {} }]);
    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(result);

    await close();
  });

  it('card_interactions forwards limit and structured filters to the use case', async () => {
    const source = makeCard({ id: 47, name: 'Diabellstar the Black Witch' });
    const result = makeInteractionsResult(source);
    const receivedInputs: FindInteractionsInput[] = [];
    const { client, close } = await connectedClient(
      baseDeps({
        findInteractions: {
          execute: async (input: FindInteractionsInput) => {
            receivedInputs.push(input);
            return result;
          },
        } as unknown as FindInteractions,
      }),
    );

    await client.callTool({
      name: 'card_interactions',
      arguments: {
        name: 'Diabellstar the Black Witch',
        limit: 3,
        frameType: ['fusion'],
      },
    });

    expect(receivedInputs).toEqual([
      {
        name: 'Diabellstar the Black Witch',
        limit: 3,
        filters: { frameType: ['fusion'] },
      },
    ]);

    await close();
  });

  it('card_interactions is an isError when neither id nor name is given', async () => {
    const { client, close } = await connectedClient(baseDeps());

    const response = await client.callTool({
      name: 'card_interactions',
      arguments: {},
    });

    expect(response.isError).toBe(true);
    const text = (response.content as { type: string; text: string }[])[0]
      ?.text;
    expect(text).toContain('exactly one');

    await close();
  });

  it('card_interactions is an isError when both id and name are given', async () => {
    const { client, close } = await connectedClient(baseDeps());

    const response = await client.callTool({
      name: 'card_interactions',
      arguments: { id: 47, name: 'Diabellstar the Black Witch' },
    });

    expect(response.isError).toBe(true);
    const text = (response.content as { type: string; text: string }[])[0]
      ?.text;
    expect(text).toContain('exactly one');

    await close();
  });

  it('rejects card_interactions arguments with limit out of range, before the handler runs', async () => {
    let called = false;
    const { client, close } = await connectedClient(
      baseDeps({
        findInteractions: {
          execute: async () => {
            called = true;
            throw new Error('should not be called');
          },
        } as unknown as FindInteractions,
      }),
    );

    const response = await client.callTool({
      name: 'card_interactions',
      arguments: { name: 'Diabellstar the Black Witch', limit: 999 },
    });

    expect(response.isError).toBe(true);
    const text = (response.content as { type: string; text: string }[])[0]
      ?.text;
    expect(text).toContain('Input validation error');
    expect(called).toBe(false);

    await close();
  });

  it('surfaces a CardNotFoundError from card_interactions as isError with the same message', async () => {
    const { client, close } = await connectedClient(
      baseDeps({
        findInteractions: {
          execute: async () => {
            throw new CardNotFoundError('999');
          },
        } as unknown as FindInteractions,
      }),
    );

    const response = await client.callTool({
      name: 'card_interactions',
      arguments: { id: 999 },
    });

    expect(response.isError).toBe(true);
    const text = (response.content as { type: string; text: string }[])[0]
      ?.text;
    expect(text).toContain('Card not found: 999');

    await close();
  });

  it('catalog_graph forwards force and returns structuredContent equal to the use case result', async () => {
    const receivedForce: (boolean | undefined)[] = [];
    const result = makeGraphResult();
    const { client, close } = await connectedClient(
      baseDeps({
        buildCardGraph: {
          execute: async (options: { force?: boolean }) => {
            receivedForce.push(options.force);
            return result;
          },
        } as unknown as BuildCardGraph,
      }),
    );

    const response = await client.callTool({
      name: 'catalog_graph',
      arguments: { force: true },
    });

    expect(receivedForce).toEqual([true]);
    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(result);

    await close();
  });

  it('catalog_graph forwards stage progress notifications only when the client requests them', async () => {
    const receivedHasOnProgress: boolean[] = [];
    const { client, close } = await connectedClient(
      baseDeps({
        buildCardGraph: {
          execute: async (options: {
            onProgress?: (event: { stage: string }) => void;
          }) => {
            receivedHasOnProgress.push(options.onProgress !== undefined);
            options.onProgress?.({ stage: 'loading' });
            options.onProgress?.({ stage: 'extracting' });
            options.onProgress?.({ stage: 'storing' });
            return makeGraphResult();
          },
        } as unknown as BuildCardGraph,
      }),
    );

    const notifications: unknown[] = [];
    await client.callTool({ name: 'catalog_graph', arguments: {} }, undefined, {
      onprogress: (notification) => notifications.push(notification),
    });

    expect(receivedHasOnProgress).toEqual([true]);
    expect(notifications).toEqual([
      { progress: 1, total: 3, message: 'loading' },
      { progress: 2, total: 3, message: 'extracting' },
      { progress: 3, total: 3, message: 'storing' },
    ]);

    await client.callTool({ name: 'catalog_graph', arguments: {} });

    expect(receivedHasOnProgress).toEqual([true, false]);

    await close();
  });

  it('catalog_graph returns a skipped result without a report', async () => {
    const { report: _report, ...result } = makeGraphResult({ built: false });
    const { client, close } = await connectedClient(
      baseDeps({
        buildCardGraph: {
          execute: async () => result,
        } as unknown as BuildCardGraph,
      }),
    );

    const response = await client.callTool({
      name: 'catalog_graph',
      arguments: {},
    });

    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toMatchObject({ built: false });
    expect(response.structuredContent).not.toHaveProperty('report');

    await close();
  });

  it('card_paths resolves endpoints by name, forwards options, and returns the use case result', async () => {
    const result = makePathsResult();
    const receivedInputs: FindPathsInput[] = [];
    const { client, close } = await connectedClient(
      baseDeps({
        findPaths: {
          execute: async (input: FindPathsInput) => {
            receivedInputs.push(input);
            return result;
          },
        } as unknown as FindPaths,
      }),
    );

    const response = await client.callTool({
      name: 'card_paths',
      arguments: {
        fromName: 'Diabellstar the Black Witch',
        toId: 99,
        maxSteps: 3,
        minConfidence: 0.6,
        limit: 5,
        format: 'TCG',
      },
    });

    expect(receivedInputs).toEqual([
      {
        from: { name: 'Diabellstar the Black Witch' },
        to: { id: 99 },
        maxSteps: 3,
        minConfidence: 0.6,
        limit: 5,
        format: 'TCG',
      },
    ]);
    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(result);
    expect(response.content).toEqual([
      { type: 'text', text: JSON.stringify(result) },
    ]);

    await close();
  });

  it.each([
    [{ toId: 99 }, 'fromId'],
    [{ fromId: 1, fromName: 'A', toId: 99 }, 'fromId'],
    [{ fromId: 1 }, 'toId'],
    [{ fromId: 1, toId: 2, toName: 'B' }, 'toId'],
  ])(
    'card_paths rejects %j without exactly one of each endpoint',
    async (args, field) => {
      let called = false;
      const { client, close } = await connectedClient(
        baseDeps({
          findPaths: {
            execute: async () => {
              called = true;
              return makePathsResult();
            },
          } as unknown as FindPaths,
        }),
      );

      const response = await client.callTool({
        name: 'card_paths',
        arguments: args,
      });

      expect(response.isError).toBe(true);
      expect((response.content as { text: string }[])[0]?.text).toContain(
        `card_paths requires exactly one of "${field}"`,
      );
      expect(called).toBe(false);

      await close();
    },
  );

  it('card_paths forwards via waypoints in order', async () => {
    const receivedInputs: FindPathsInput[] = [];
    const { client, close } = await connectedClient(
      baseDeps({
        findPaths: {
          execute: async (input: FindPathsInput) => {
            receivedInputs.push(input);
            return makePathsResult();
          },
        } as unknown as FindPaths,
      }),
    );

    const response = await client.callTool({
      name: 'card_paths',
      arguments: {
        fromId: 1,
        toId: 2,
        via: [{ name: 'Dark Magical Curtain' }, { id: 7 }],
      },
    });

    expect(response.isError).toBeFalsy();
    expect(receivedInputs).toEqual([
      {
        from: { id: 1 },
        to: { id: 2 },
        via: [{ name: 'Dark Magical Curtain' }, { id: 7 }],
      },
    ]);

    await close();
  });

  it('card_paths rejects more than five via waypoints', async () => {
    const { client, close } = await connectedClient(baseDeps());

    const response = await client.callTool({
      name: 'card_paths',
      arguments: {
        fromId: 1,
        toId: 2,
        via: [1, 2, 3, 4, 5, 6].map((id) => ({ id })),
      },
    });

    expect(response.isError).toBe(true);

    await close();
  });

  it('card_paths returns the materials of a generic step in structuredContent', async () => {
    const result = makePathsResult();
    const last = result.paths[0]?.steps[1];
    if (last) {
      last.materials = [
        { id: 47, name: 'Diabellstar the Black Witch' },
        { id: 50, name: 'Middle Card' },
      ];
    }
    const { client, close } = await connectedClient(
      baseDeps({
        findPaths: {
          execute: async () => result,
        } as unknown as FindPaths,
      }),
    );

    const response = await client.callTool({
      name: 'card_paths',
      arguments: { fromId: 47, toId: 99 },
    });

    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(result);
    expect(
      (response.structuredContent as FindPathsResult).paths[0]?.steps[1]
        ?.materials,
    ).toHaveLength(2);

    await close();
  });

  it('card_paths rejects out-of-range maxSteps before reaching the use case', async () => {
    const { client, close } = await connectedClient(baseDeps());

    const response = await client.callTool({
      name: 'card_paths',
      arguments: { fromId: 1, toId: 2, maxSteps: 7 },
    });

    expect(response.isError).toBe(true);

    await close();
  });

  it.each([
    ['CardNotFoundError', () => new CardNotFoundError('Nope')],
    ['CatalogEmptyError', () => new CatalogEmptyError()],
    ['GraphMissingError', () => new GraphMissingError()],
    ['GraphStaleError', () => new GraphStaleError('v1', 'v2')],
  ])(
    'card_paths surfaces %s as an isError result with its message',
    async (_name, makeError) => {
      const error = makeError();
      const { client, close } = await connectedClient(
        baseDeps({
          findPaths: {
            execute: async () => {
              throw error;
            },
          } as unknown as FindPaths,
        }),
      );

      const response = await client.callTool({
        name: 'card_paths',
        arguments: { fromName: 'Nope', toId: 99 },
      });

      expect(response.isError).toBe(true);
      expect((response.content as { text: string }[])[0]?.text).toContain(
        error.message,
      );

      await close();
    },
  );

  it('deck_analyze parses ydk text, forwards options and returns the use case result', async () => {
    const result = makeDeckResult();
    const received: AnalyzeDeckInput[] = [];
    const { client, close } = await connectedClient(
      baseDeps({
        analyzeDeck: {
          execute: async (input: AnalyzeDeckInput) => {
            received.push(input);
            return result;
          },
        } as unknown as AnalyzeDeck,
      }),
    );

    const response = await client.callTool({
      name: 'deck_analyze',
      arguments: {
        ydk: '#main\n4731783\n4731783\n#extra\n!side\n',
        format: 'ocg',
        includeSide: true,
        tags: { 'Preparation of Rites': 'extender' },
      },
    });

    expect(received).toEqual([
      {
        deck: {
          name: null,
          main: [{ ref: { id: 4731783 }, copies: 2 }],
          extra: [],
          side: [],
        },
        format: 'ocg',
        includeSide: true,
        tags: { 'Preparation of Rites': 'extender' },
      },
    ]);
    expect(response.isError).toBeFalsy();
    expect(response.structuredContent).toEqual(result);
    expect(response.content).toEqual([
      { type: 'text', text: JSON.stringify(result) },
    ]);

    await close();
  });

  it('deck_analyze fetches a url through the deck source', async () => {
    const fetched: string[] = [];
    const deck: DeckList = {
      name: 'Fetched',
      main: [{ ref: { name: 'Ash Blossom & Joyous Spring' }, copies: 3 }],
      extra: [],
      side: [],
    };
    const received: AnalyzeDeckInput[] = [];
    const { client, close } = await connectedClient(
      baseDeps({
        deckSource: {
          fetchDeck: async (url: string) => {
            fetched.push(url);
            return deck;
          },
        },
        analyzeDeck: {
          execute: async (input: AnalyzeDeckInput) => {
            received.push(input);
            return makeDeckResult();
          },
        } as unknown as AnalyzeDeck,
      }),
    );

    const response = await client.callTool({
      name: 'deck_analyze',
      arguments: { url: 'https://ygoprodeck.com/deck/x-1' },
    });

    expect(response.isError).toBeFalsy();
    expect(fetched).toEqual(['https://ygoprodeck.com/deck/x-1']);
    expect(received).toEqual([{ deck }]);

    await close();
  });

  it('deck_analyze parses plain list text and maps a structured deck', async () => {
    const received: AnalyzeDeckInput[] = [];
    const { client, close } = await connectedClient(
      baseDeps({
        analyzeDeck: {
          execute: async (input: AnalyzeDeckInput) => {
            received.push(input);
            return makeDeckResult();
          },
        } as unknown as AnalyzeDeck,
      }),
    );

    await client.callTool({
      name: 'deck_analyze',
      arguments: { list: '3 Preparation of Rites' },
    });
    await client.callTool({
      name: 'deck_analyze',
      arguments: {
        deck: {
          name: 'Mine',
          main: [{ id: 4731783, copies: 3 }, { name: 'Ash Blossom' }],
          side: [{ id: 1 }],
        },
      },
    });

    expect(received[0]?.deck.main).toEqual([
      { ref: { name: 'Preparation of Rites' }, copies: 3 },
    ]);
    expect(received[1]?.deck).toEqual({
      name: 'Mine',
      main: [
        { ref: { id: 4731783 }, copies: 3 },
        { ref: { name: 'Ash Blossom' }, copies: 1 },
      ],
      extra: [],
      side: [{ ref: { id: 1 }, copies: 1 }],
    });

    await close();
  });

  it.each([
    [{}, 'deck input requires exactly one of "url", "ydk", "list", or "deck"'],
    [
      { ydk: '#main\n1\n', list: '1 A' },
      'deck input requires exactly one of "url", "ydk", "list", or "deck"',
    ],
    [
      { deck: { main: [{ id: 1, name: 'A' }] } },
      'entries require exactly one of "id" or "name"',
    ],
  ])('deck_analyze rejects %j with an isError', async (args, message) => {
    let called = false;
    const { client, close } = await connectedClient(
      baseDeps({
        analyzeDeck: {
          execute: async () => {
            called = true;
            return makeDeckResult();
          },
        } as unknown as AnalyzeDeck,
      }),
    );

    const response = await client.callTool({
      name: 'deck_analyze',
      arguments: args,
    });

    expect(response.isError).toBe(true);
    expect((response.content as { text: string }[])[0]?.text ?? '').toContain(
      message,
    );
    expect(called).toBe(false);

    await close();
  });

  it('rejects an invalid tag role before the handler runs', async () => {
    let called = false;
    const { client, close } = await connectedClient(
      baseDeps({
        analyzeDeck: {
          execute: async () => {
            called = true;
            return makeDeckResult();
          },
        } as unknown as AnalyzeDeck,
      }),
    );

    const response = await client.callTool({
      name: 'deck_analyze',
      arguments: { ydk: '#main\n1\n', tags: { 'Some Card': 'boss' } },
    });

    expect(response.isError).toBe(true);
    expect(called).toBe(false);

    await close();
  });

  it('surfaces a use case error from deck_analyze as isError with its message', async () => {
    const { client, close } = await connectedClient(
      baseDeps({
        analyzeDeck: {
          execute: async () => {
            throw new CatalogEmptyError();
          },
        } as unknown as AnalyzeDeck,
      }),
    );

    const response = await client.callTool({
      name: 'deck_analyze',
      arguments: { list: '3 Preparation of Rites' },
    });

    expect(response.isError).toBe(true);

    await close();
  });

  it('lists card_paths and catalog_graph with documented schema properties, ten tools in total', async () => {
    const { client, close } = await connectedClient(baseDeps());

    const { tools } = await client.listTools();

    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    expect([...byName.keys()].sort()).toEqual(
      [
        'ask_question',
        'card_interactions',
        'card_paths',
        'catalog_graph',
        'catalog_index',
        'catalog_status',
        'catalog_sync',
        'deck_analyze',
        'get_card',
        'search_cards',
      ].sort(),
    );
    for (const name of ['card_paths', 'catalog_graph']) {
      expect((byName.get(name)?.description ?? '').length).toBeGreaterThan(10);
    }
    expect(
      Object.keys(byName.get('card_paths')?.inputSchema.properties ?? {}),
    ).toEqual(
      expect.arrayContaining([
        'fromId',
        'fromName',
        'toId',
        'toName',
        'maxSteps',
        'minConfidence',
        'limit',
        'format',
        'via',
      ]),
    );
    expect(
      Object.keys(byName.get('catalog_graph')?.inputSchema.properties ?? {}),
    ).toEqual(['force']);

    await close();
  });
});
