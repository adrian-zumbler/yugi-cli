import { describe, expect, it } from 'vitest';
import { CatalogVersion } from '../../domain/catalog-version.js';
import type { CardCatalogSource } from '../ports/card-catalog-source.js';
import type { CardRepository } from '../ports/card-repository.js';
import type {
  CardVectorStore,
  VectorIndexStatus,
} from '../ports/card-vector-store.js';
import { GetCatalogStatus } from './get-catalog-status.js';

function fakeSource(remote: CatalogVersion): CardCatalogSource {
  return { fetchVersion: async () => remote, fetchCatalog: async () => [] };
}

function fakeVectorStore(status: VectorIndexStatus | null): CardVectorStore {
  return {
    status: async () => status,
    replaceAll: async () => {},
    search: async () => [],
  };
}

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

describe('GetCatalogStatus', () => {
  it('returns the remote catalog version reported by the source', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const useCase = new GetCatalogStatus({
      source: fakeSource(remote),
      repository: fakeRepository(null),
      vectorStore: fakeVectorStore(null),
    });

    const result = await useCase.execute();

    expect(result.remote).toEqual(remote);
  });

  it('reports state not-synced when the catalog was never synced locally', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const useCase = new GetCatalogStatus({
      source: fakeSource(remote),
      repository: fakeRepository(null),
      vectorStore: fakeVectorStore(null),
    });

    const result = await useCase.execute();

    expect(result.local).toBeNull();
    expect(result.state).toBe('not-synced');
  });

  it('reports state up-to-date when the local version matches the remote version', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const local = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const useCase = new GetCatalogStatus({
      source: fakeSource(remote),
      repository: fakeRepository(local, 14586),
      vectorStore: fakeVectorStore(null),
    });

    const result = await useCase.execute();

    expect(result.local).toEqual({ version: local, cardCount: 14586 });
    expect(result.state).toBe('up-to-date');
  });

  it('reports state outdated when the local version differs from the remote version', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const local = new CatalogVersion('147.16', '2026-09-25 00:00:00');
    const useCase = new GetCatalogStatus({
      source: fakeSource(remote),
      repository: fakeRepository(local, 14000),
      vectorStore: fakeVectorStore(null),
    });

    const result = await useCase.execute();

    expect(result.state).toBe('outdated');
    expect(result.local).toEqual({ version: local, cardCount: 14000 });
  });

  it('does not query the local card count when the catalog was never synced', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    let countCardsCalls = 0;
    const repository: CardRepository = {
      getStoredVersion: async () => null,
      replaceAll: async () => {},
      countCards: async () => {
        countCardsCalls += 1;
        return 0;
      },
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
    const useCase = new GetCatalogStatus({
      source: fakeSource(remote),
      repository,
      vectorStore: fakeVectorStore(null),
    });

    await useCase.execute();

    expect(countCardsCalls).toBe(0);
  });

  it('returns vectors as null when no vector index has been built', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const useCase = new GetCatalogStatus({
      source: fakeSource(remote),
      repository: fakeRepository(remote, 14586),
      vectorStore: fakeVectorStore(null),
    });

    const result = await useCase.execute();

    expect(result.vectors).toBeNull();
  });

  it('returns the vector index status when one has been built', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const vectorStatus: VectorIndexStatus = {
      modelId: 'Xenova/multilingual-e5-small',
      dimensions: 384,
      count: 14586,
      catalogVersion: remote,
    };
    const useCase = new GetCatalogStatus({
      source: fakeSource(remote),
      repository: fakeRepository(remote, 14586),
      vectorStore: fakeVectorStore(vectorStatus),
    });

    const result = await useCase.execute();

    expect(result.vectors).toEqual(vectorStatus);
  });
});
