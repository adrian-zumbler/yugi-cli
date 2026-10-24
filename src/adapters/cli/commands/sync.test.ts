import { describe, expect, it } from 'vitest';
import type { CardCatalogSource } from '../../../application/ports/card-catalog-source.js';
import type { CardRepository } from '../../../application/ports/card-repository.js';
import type {
  CardVectorStore,
  VectorIndexStatus,
} from '../../../application/ports/card-vector-store.js';
import { SyncCatalog } from '../../../application/use-cases/sync-catalog.js';
import type { Card } from '../../../domain/card.js';
import { CatalogVersion } from '../../../domain/catalog-version.js';
import { buildProgram } from '../program.js';

function makeCard(id: number): Card {
  return {
    id,
    name: `Card ${id}`,
    type: 'Normal Monster',
    frameType: 'normal',
    humanReadableType: 'Normal Monster',
    description: 'desc',
    race: 'Dragon',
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
    formats: [],
    banlist: { tcg: null, ocg: null, goat: null },
    konamiId: null,
    tcgDate: null,
    ocgDate: null,
    hasEffect: false,
    mdRarity: null,
    staple: false,
    imageUrl: null,
    ygoprodeckUrl: 'https://ygoprodeck.com/card',
    alternateIds: [],
  };
}

function fakeRepository(
  storedVersion: CatalogVersion | null,
  storedCardCount = 0,
): CardRepository {
  let cardCount = storedCardCount;
  return {
    getStoredVersion: async () => storedVersion,
    replaceAll: async (cards) => {
      cardCount = cards.length;
    },
    countCards: async () => cardCount,
    search: async () => {
      throw new Error('not used in these tests');
    },
    findById: async () => {
      throw new Error('not used in these tests');
    },
    findByName: async () => {
      throw new Error('not used in these tests');
    },
    listAll: async () => {
      throw new Error('not used in these tests');
    },
  };
}

function fakeVectorStore(
  status: VectorIndexStatus | null = null,
): CardVectorStore {
  return {
    status: async () => status,
    replaceAll: async () => {},
    search: async () => [],
  };
}

function fakeSource(version: CatalogVersion, cards: Card[]): CardCatalogSource {
  return {
    fetchVersion: async () => version,
    fetchCatalog: async () => cards,
  };
}

function buildTestProgram(syncCatalog: SyncCatalog) {
  const program = buildProgram({
    version: '0.1.0',
    getCatalogStatus: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    syncCatalog,
    searchCards: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    getCard: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    indexCatalog: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    askQuestion: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    findInteractions: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    buildCardGraph: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    findPaths: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    analyzeDeck: undefined as never,
    deckSource: undefined as never,
    createMcpServer: (() => {
      throw new Error('not used in these tests');
    }) as never,
    createTransport: (() => {
      throw new Error('not used in these tests');
    }) as never,
    createWebServer: (() => {
      throw new Error('not used in these tests');
    }) as never,
  });
  let stdout = '';
  let stderr = '';
  program.exitOverride();
  program.configureOutput({
    writeOut: (str) => {
      stdout += str;
    },
    writeErr: (str) => {
      stderr += str;
    },
  });

  return { program, getStdout: () => stdout, getStderr: () => stderr };
}

describe('sync command', () => {
  it('prints progress on stderr and the result on stdout when synced', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = [makeCard(1), makeCard(2)];
    const syncCatalog = new SyncCatalog({
      source: fakeSource(version, cards),
      repository: fakeRepository(null),
      vectorStore: fakeVectorStore(),
      now: (() => {
        const times = [1000, 4200];
        return () => times.shift() ?? 0;
      })(),
    });
    const { program, getStdout, getStderr } = buildTestProgram(syncCatalog);

    await program.parseAsync(['sync'], { from: 'user' });

    expect(getStderr()).toBe(
      'Checking catalog version...\nDownloading catalog 147.17...\nStoring cards...\n',
    );
    expect(getStdout()).toBe(
      'Catalog 147.17 (2026-09-26 04:02:10): synced 2 cards in 3.2s\n',
    );
  });

  it('prints the already-up-to-date line when skipped', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const syncCatalog = new SyncCatalog({
      source: fakeSource(version, []),
      repository: fakeRepository(version, 14586),
      vectorStore: fakeVectorStore(),
    });
    const { program, getStdout, getStderr } = buildTestProgram(syncCatalog);

    await program.parseAsync(['sync'], { from: 'user' });

    expect(getStderr()).toBe('Checking catalog version...\n');
    expect(getStdout()).toBe(
      'Catalog 147.17 (2026-09-26 04:02:10): already up to date (14586 cards). Use --force to re-download.\n',
    );
  });

  it('re-downloads with --force even when already up to date', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = [makeCard(1)];
    const syncCatalog = new SyncCatalog({
      source: fakeSource(version, cards),
      repository: fakeRepository(version, 14586),
      vectorStore: fakeVectorStore(),
    });
    const { program, getStdout } = buildTestProgram(syncCatalog);

    await program.parseAsync(['sync', '--force'], { from: 'user' });

    expect(getStdout()).toBe(
      'Catalog 147.17 (2026-09-26 04:02:10): synced 1 cards in 0.0s\n',
    );
  });

  it('prints exactly one JSON document on stdout with --json, no stderr progress', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = [makeCard(1), makeCard(2)];
    const syncCatalog = new SyncCatalog({
      source: fakeSource(version, cards),
      repository: fakeRepository(null),
      vectorStore: fakeVectorStore(),
      now: (() => {
        const times = [1000, 4200];
        return () => times.shift() ?? 0;
      })(),
    });
    const { program, getStdout, getStderr } = buildTestProgram(syncCatalog);

    await program.parseAsync(['sync', '--json'], { from: 'user' });

    expect(getStderr()).toBe('');
    expect(JSON.parse(getStdout())).toEqual({
      status: 'synced',
      version: { version: '147.17', updatedAt: '2026-09-26 04:02:10' },
      cardCount: 2,
      durationMs: 3200,
      indexStale: false,
    });
  });

  it('reports an error on stderr, exits non-zero, and prints nothing to stdout', async () => {
    const syncCatalog = new SyncCatalog({
      source: {
        fetchVersion: async () => {
          throw new Error('network down');
        },
        fetchCatalog: async () => [],
      },
      repository: fakeRepository(null),
      vectorStore: fakeVectorStore(),
    });
    const { program, getStdout, getStderr } = buildTestProgram(syncCatalog);

    await expect(
      program.parseAsync(['sync'], { from: 'user' }),
    ).rejects.toThrow();
    expect(getStdout()).toBe('');
    expect(getStderr()).toContain('network down');
  });

  it('prints nothing to stdout and the error to stderr with --json on failure', async () => {
    const syncCatalog = new SyncCatalog({
      source: {
        fetchVersion: async () => {
          throw new Error('network down');
        },
        fetchCatalog: async () => [],
      },
      repository: fakeRepository(null),
      vectorStore: fakeVectorStore(),
    });
    const { program, getStdout, getStderr } = buildTestProgram(syncCatalog);

    await expect(
      program.parseAsync(['sync', '--json'], { from: 'user' }),
    ).rejects.toThrow();
    expect(getStdout()).toBe('');
    expect(getStderr()).toContain('network down');
  });

  it('prints a stale-index hint on stderr when the sync invalidates an existing vector index', async () => {
    const oldVersion = new CatalogVersion('147.16', '2026-09-25 00:00:00');
    const newVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const syncCatalog = new SyncCatalog({
      source: fakeSource(newVersion, [makeCard(1)]),
      repository: fakeRepository(oldVersion),
      vectorStore: fakeVectorStore({
        modelId: 'Xenova/multilingual-e5-small',
        dimensions: 384,
        count: 1,
        catalogVersion: oldVersion,
      }),
    });
    const { program, getStderr } = buildTestProgram(syncCatalog);

    await program.parseAsync(['sync'], { from: 'user' });

    expect(getStderr()).toContain(
      'Vector index is now stale. Run "yugi-cli index".',
    );
  });

  it('does not print the stale-index hint when the vector index is still current', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const syncCatalog = new SyncCatalog({
      source: fakeSource(version, [makeCard(1)]),
      repository: fakeRepository(null),
      vectorStore: fakeVectorStore({
        modelId: 'Xenova/multilingual-e5-small',
        dimensions: 384,
        count: 1,
        catalogVersion: version,
      }),
    });
    const { program, getStderr } = buildTestProgram(syncCatalog);

    await program.parseAsync(['sync'], { from: 'user' });

    expect(getStderr()).not.toContain('stale');
  });

  it('does not print the stale-index hint in --json mode', async () => {
    const oldVersion = new CatalogVersion('147.16', '2026-09-25 00:00:00');
    const newVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const syncCatalog = new SyncCatalog({
      source: fakeSource(newVersion, [makeCard(1)]),
      repository: fakeRepository(oldVersion),
      vectorStore: fakeVectorStore({
        modelId: 'Xenova/multilingual-e5-small',
        dimensions: 384,
        count: 1,
        catalogVersion: oldVersion,
      }),
    });
    const { program, getStdout, getStderr } = buildTestProgram(syncCatalog);

    await program.parseAsync(['sync', '--json'], { from: 'user' });

    expect(getStderr()).toBe('');
    expect(JSON.parse(getStdout()).indexStale).toBe(true);
  });
});
