import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { CardCatalogSource } from '../../../application/ports/card-catalog-source.js';
import type { CardRepository } from '../../../application/ports/card-repository.js';
import type {
  CardVectorStore,
  VectorIndexStatus,
} from '../../../application/ports/card-vector-store.js';
import { GetCatalogStatus } from '../../../application/use-cases/get-catalog-status.js';
import { SearchCards } from '../../../application/use-cases/search-cards.js';
import { SyncCatalog } from '../../../application/use-cases/sync-catalog.js';
import { CatalogVersion } from '../../../domain/catalog-version.js';
import { buildProgram } from '../program.js';

const require = createRequire(import.meta.url);
const packageJson = require('../../../../package.json') as { version: string };

function fakeRepository(
  local: CatalogVersion | null,
  cardCount = 0,
): CardRepository {
  return {
    getStoredVersion: async () => local,
    replaceAll: async () => {},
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

function fakeSource(
  fetchVersion: () => Promise<CatalogVersion>,
): CardCatalogSource {
  return {
    fetchVersion,
    fetchCatalog: async () => [],
  };
}

function buildTestProgram(
  source: CardCatalogSource,
  repository: CardRepository = fakeRepository(null),
  vectorStore: CardVectorStore = fakeVectorStore(),
) {
  const getCatalogStatus = new GetCatalogStatus({
    source,
    repository,
    vectorStore,
  });
  const syncCatalog = new SyncCatalog({ source, repository, vectorStore });
  const searchCards = new SearchCards({ repository });
  const program = buildProgram({
    version: packageJson.version,
    getCatalogStatus,
    syncCatalog,
    searchCards,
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

describe('status command', () => {
  it('prints the remote catalog version as text', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { program, getStdout } = buildTestProgram(
      fakeSource(async () => remote),
    );

    await program.parseAsync(['status'], { from: 'user' });

    expect(getStdout()).toContain('remote: 147.17 (2026-09-26 04:02:10)');
  });

  it('prints "local: not synced" and the not-synced state when the catalog was never synced', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { program, getStdout } = buildTestProgram(
      fakeSource(async () => remote),
    );

    await program.parseAsync(['status'], { from: 'user' });

    expect(getStdout()).toContain('local: not synced');
    expect(getStdout()).toContain('state: not-synced');
  });

  it('prints the local version, card count, and the up-to-date state when it matches the remote version', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const local = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { program, getStdout } = buildTestProgram(
      fakeSource(async () => remote),
      fakeRepository(local, 14586),
    );

    await program.parseAsync(['status'], { from: 'user' });

    expect(getStdout()).toContain(
      'local: 147.17 (2026-09-26 04:02:10), 14586 cards',
    );
    expect(getStdout()).toContain('state: up-to-date');
  });

  it('prints the result as JSON with --json', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { program, getStdout } = buildTestProgram(
      fakeSource(async () => remote),
    );

    await program.parseAsync(['status', '--json'], { from: 'user' });

    expect(JSON.parse(getStdout())).toEqual({
      remote: { version: '147.17', updatedAt: '2026-09-26 04:02:10' },
      local: null,
      state: 'not-synced',
      vectors: null,
    });
  });

  it('prints the local version and card count as JSON with --json', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const local = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { program, getStdout } = buildTestProgram(
      fakeSource(async () => remote),
      fakeRepository(local, 14586),
    );

    await program.parseAsync(['status', '--json'], { from: 'user' });

    expect(JSON.parse(getStdout())).toEqual({
      remote: { version: '147.17', updatedAt: '2026-09-26 04:02:10' },
      local: {
        version: { version: '147.17', updatedAt: '2026-09-26 04:02:10' },
        cardCount: 14586,
      },
      state: 'up-to-date',
      vectors: null,
    });
  });

  it('reports an error on stderr and exits with a non-zero code', async () => {
    const { program, getStderr } = buildTestProgram(
      fakeSource(async () => {
        throw new Error('boom');
      }),
    );

    await expect(
      program.parseAsync(['status'], { from: 'user' }),
    ).rejects.toThrow();
    expect(getStderr()).toContain('boom');
  });

  it('prints nothing to stdout and the error to stderr with --json on failure', async () => {
    const { program, getStdout, getStderr } = buildTestProgram(
      fakeSource(async () => {
        throw new Error('boom');
      }),
    );

    await expect(
      program.parseAsync(['status', '--json'], { from: 'user' }),
    ).rejects.toThrow();
    expect(getStdout()).toBe('');
    expect(getStderr()).toContain('boom');
  });

  it('prints "index: not built" when no vector index exists', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { program, getStdout } = buildTestProgram(
      fakeSource(async () => remote),
    );

    await program.parseAsync(['status'], { from: 'user' });

    expect(getStdout()).toContain('index: not built');
  });

  it('prints the vector index summary, with the model name without its org prefix, when one exists', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const vectorStatus: VectorIndexStatus = {
      modelId: 'Xenova/multilingual-e5-small',
      dimensions: 384,
      count: 14586,
      catalogVersion: remote,
    };
    const { program, getStdout } = buildTestProgram(
      fakeSource(async () => remote),
      fakeRepository(remote, 14586),
      fakeVectorStore(vectorStatus),
    );

    await program.parseAsync(['status'], { from: 'user' });

    expect(getStdout()).toContain(
      'index: multilingual-e5-small, 14586 vectors (catalog 147.17)',
    );
  });

  it('includes vectors as null in JSON when no vector index exists', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { program, getStdout } = buildTestProgram(
      fakeSource(async () => remote),
    );

    await program.parseAsync(['status', '--json'], { from: 'user' });

    expect(JSON.parse(getStdout()).vectors).toBeNull();
  });

  it('includes the full vector index status in JSON when one exists', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const vectorStatus: VectorIndexStatus = {
      modelId: 'Xenova/multilingual-e5-small',
      dimensions: 384,
      count: 14586,
      catalogVersion: remote,
    };
    const { program, getStdout } = buildTestProgram(
      fakeSource(async () => remote),
      fakeRepository(remote, 14586),
      fakeVectorStore(vectorStatus),
    );

    await program.parseAsync(['status', '--json'], { from: 'user' });

    expect(JSON.parse(getStdout()).vectors).toEqual({
      modelId: 'Xenova/multilingual-e5-small',
      dimensions: 384,
      count: 14586,
      catalogVersion: { version: '147.17', updatedAt: '2026-09-26 04:02:10' },
    });
  });
});
