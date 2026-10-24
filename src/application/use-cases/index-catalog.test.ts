import { describe, expect, it } from 'vitest';
import type { Card } from '../../domain/card.js';
import { CatalogVersion } from '../../domain/catalog-version.js';
import type { CardRepository } from '../ports/card-repository.js';
import type {
  CardVectorStore,
  CardVectorStoreEntry,
  VectorIndexStatus,
} from '../ports/card-vector-store.js';
import type { Embedder, EmbeddingKind } from '../ports/embedder.js';
import { CatalogEmptyError, IndexCatalog } from './index-catalog.js';
import { CatalogEmptyError as SearchCardsCatalogEmptyError } from './search-cards.js';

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
  cards: Card[],
  catalogVersion: CatalogVersion | null,
): CardRepository {
  return {
    getStoredVersion: async () => catalogVersion,
    replaceAll: async () => {},
    countCards: async () => cards.length,
    search: async () => {
      throw new Error('not used in these tests');
    },
    findById: async () => {
      throw new Error('not used in these tests');
    },
    findByName: async () => {
      throw new Error('not used in these tests');
    },
    listAll: async () => cards,
  };
}

function fakeVectorStore(initialStatus: VectorIndexStatus | null): {
  vectorStore: CardVectorStore;
  replaceAllCalls: {
    entries: CardVectorStoreEntry[];
    status: VectorIndexStatus;
  }[];
} {
  let status = initialStatus;
  const replaceAllCalls: {
    entries: CardVectorStoreEntry[];
    status: VectorIndexStatus;
  }[] = [];

  const vectorStore: CardVectorStore = {
    status: async () => status,
    replaceAll: async (entries, newStatus) => {
      replaceAllCalls.push({ entries, status: newStatus });
      status = newStatus;
    },
    search: async () => [],
  };

  return { vectorStore, replaceAllCalls };
}

function fakeEmbedder(dimensions: number): {
  embedder: Embedder;
  embedCalls: { texts: string[]; kind: EmbeddingKind }[];
} {
  const embedCalls: { texts: string[]; kind: EmbeddingKind }[] = [];
  const embedder: Embedder = {
    modelId: 'test-model',
    dimensions,
    embed: async (texts, kind) => {
      embedCalls.push({ texts, kind });
      return texts.map((_, index) => new Float32Array(dimensions).fill(index));
    },
  };
  return { embedder, embedCalls };
}

const buildPassage = (card: Card): string => `passage:${card.name}`;

describe('IndexCatalog', () => {
  it('throws CatalogEmptyError without touching the embedder or vector store when the catalog is empty', async () => {
    const repository = fakeRepository([], null);
    const { vectorStore, replaceAllCalls } = fakeVectorStore(null);
    const { embedder, embedCalls } = fakeEmbedder(4);
    const useCase = new IndexCatalog({
      repository,
      vectorStore,
      embedder,
      buildPassage,
    });

    await expect(useCase.execute({})).rejects.toBeInstanceOf(CatalogEmptyError);
    await expect(useCase.execute({})).rejects.toThrow(
      'Catalog is empty. Run "yugi-cli sync" first.',
    );
    expect(embedCalls).toHaveLength(0);
    expect(replaceAllCalls).toHaveLength(0);
  });

  it('reuses the same CatalogEmptyError class as SearchCards, not a separate one', () => {
    expect(CatalogEmptyError).toBe(SearchCardsCatalogEmptyError);
  });

  it('skips when model, dimensions, catalog version, and count all match the existing index', async () => {
    const catalogVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = [makeCard(1), makeCard(2)];
    const repository = fakeRepository(cards, catalogVersion);
    const { vectorStore, replaceAllCalls } = fakeVectorStore({
      modelId: 'test-model',
      dimensions: 4,
      count: 2,
      catalogVersion,
    });
    const { embedder, embedCalls } = fakeEmbedder(4);
    const useCase = new IndexCatalog({
      repository,
      vectorStore,
      embedder,
      buildPassage,
    });

    const result = await useCase.execute({});

    expect(result).toEqual({
      status: 'skipped',
      modelId: 'test-model',
      dimensions: 4,
      cardCount: 2,
      durationMs: expect.any(Number),
    });
    expect(embedCalls).toHaveLength(0);
    expect(replaceAllCalls).toHaveLength(0);
  });

  it('does not skip when the model id differs', async () => {
    const catalogVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = [makeCard(1)];
    const repository = fakeRepository(cards, catalogVersion);
    const { vectorStore, replaceAllCalls } = fakeVectorStore({
      modelId: 'other-model',
      dimensions: 4,
      count: 1,
      catalogVersion,
    });
    const { embedder } = fakeEmbedder(4);
    const useCase = new IndexCatalog({
      repository,
      vectorStore,
      embedder,
      buildPassage,
    });

    const result = await useCase.execute({});

    expect(result.status).toBe('indexed');
    expect(replaceAllCalls).toHaveLength(1);
  });

  it('does not skip when the dimensions differ', async () => {
    const catalogVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = [makeCard(1)];
    const repository = fakeRepository(cards, catalogVersion);
    const { vectorStore, replaceAllCalls } = fakeVectorStore({
      modelId: 'test-model',
      dimensions: 8,
      count: 1,
      catalogVersion,
    });
    const { embedder } = fakeEmbedder(4);
    const useCase = new IndexCatalog({
      repository,
      vectorStore,
      embedder,
      buildPassage,
    });

    const result = await useCase.execute({});

    expect(result.status).toBe('indexed');
    expect(replaceAllCalls).toHaveLength(1);
  });

  it('does not skip when the catalog version differs', async () => {
    const cards = [makeCard(1)];
    const repository = fakeRepository(
      cards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );
    const { vectorStore, replaceAllCalls } = fakeVectorStore({
      modelId: 'test-model',
      dimensions: 4,
      count: 1,
      catalogVersion: new CatalogVersion('147.16', '2026-09-25 00:00:00'),
    });
    const { embedder } = fakeEmbedder(4);
    const useCase = new IndexCatalog({
      repository,
      vectorStore,
      embedder,
      buildPassage,
    });

    const result = await useCase.execute({});

    expect(result.status).toBe('indexed');
    expect(replaceAllCalls).toHaveLength(1);
  });

  it('does not skip when the card count differs', async () => {
    const catalogVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = [makeCard(1), makeCard(2)];
    const repository = fakeRepository(cards, catalogVersion);
    const { vectorStore, replaceAllCalls } = fakeVectorStore({
      modelId: 'test-model',
      dimensions: 4,
      count: 1,
      catalogVersion,
    });
    const { embedder } = fakeEmbedder(4);
    const useCase = new IndexCatalog({
      repository,
      vectorStore,
      embedder,
      buildPassage,
    });

    const result = await useCase.execute({});

    expect(result.status).toBe('indexed');
    expect(replaceAllCalls).toHaveLength(1);
  });

  it('re-indexes with force even when everything matches', async () => {
    const catalogVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = [makeCard(1), makeCard(2)];
    const repository = fakeRepository(cards, catalogVersion);
    const { vectorStore, replaceAllCalls } = fakeVectorStore({
      modelId: 'test-model',
      dimensions: 4,
      count: 2,
      catalogVersion,
    });
    const { embedder } = fakeEmbedder(4);
    const useCase = new IndexCatalog({
      repository,
      vectorStore,
      embedder,
      buildPassage,
    });

    const result = await useCase.execute({ force: true });

    expect(result.status).toBe('indexed');
    expect(replaceAllCalls).toHaveLength(1);
  });

  it('embeds passages built from each card, storing one vector entry per card id', async () => {
    const catalogVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = [makeCard(10), makeCard(20)];
    const repository = fakeRepository(cards, catalogVersion);
    const { vectorStore, replaceAllCalls } = fakeVectorStore(null);
    const { embedder, embedCalls } = fakeEmbedder(4);
    const useCase = new IndexCatalog({
      repository,
      vectorStore,
      embedder,
      buildPassage,
    });

    await useCase.execute({});

    expect(embedCalls[0]).toEqual({
      texts: ['passage:Card 10', 'passage:Card 20'],
      kind: 'passage',
    });
    expect(replaceAllCalls).toHaveLength(1);
    expect(replaceAllCalls[0]?.entries.map((entry) => entry.cardId)).toEqual([
      10, 20,
    ]);
    expect(replaceAllCalls[0]?.status).toEqual({
      modelId: 'test-model',
      dimensions: 4,
      count: 2,
      catalogVersion,
    });
  });

  it('embeds in batches of 32, reporting progress after each batch', async () => {
    const catalogVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = Array.from({ length: 70 }, (_, index) => makeCard(index + 1));
    const repository = fakeRepository(cards, catalogVersion);
    const { vectorStore } = fakeVectorStore(null);
    const { embedder, embedCalls } = fakeEmbedder(4);
    const useCase = new IndexCatalog({
      repository,
      vectorStore,
      embedder,
      buildPassage,
    });
    const progressCalls: [number, number][] = [];

    await useCase.execute({
      onProgress: (done, total) => progressCalls.push([done, total]),
    });

    expect(embedCalls.map((call) => call.texts.length)).toEqual([32, 32, 6]);
    expect(progressCalls).toEqual([
      [32, 70],
      [64, 70],
      [70, 70],
    ]);
  });

  it('returns the indexed status with the embedder model, dimensions, and card count', async () => {
    const catalogVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = [makeCard(1), makeCard(2), makeCard(3)];
    const repository = fakeRepository(cards, catalogVersion);
    const { vectorStore } = fakeVectorStore(null);
    const { embedder } = fakeEmbedder(4);
    const useCase = new IndexCatalog({
      repository,
      vectorStore,
      embedder,
      buildPassage,
    });

    const result = await useCase.execute({});

    expect(result).toEqual({
      status: 'indexed',
      modelId: 'test-model',
      dimensions: 4,
      cardCount: 3,
      durationMs: expect.any(Number),
    });
  });
});
