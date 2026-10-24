import { describe, expect, it } from 'vitest';
import type { Card } from '../../domain/card.js';
import { CatalogVersion } from '../../domain/catalog-version.js';
import type { SearchQuery, SearchResult } from '../../domain/search-query.js';
import type { CardRepository } from '../ports/card-repository.js';
import type {
  CardVectorStore,
  VectorHit,
  VectorIndexStatus,
} from '../ports/card-vector-store.js';
import type { Embedder, EmbeddingKind } from '../ports/embedder.js';
import {
  AskQuestion,
  VectorIndexMissingError,
  VectorIndexStaleError,
} from './ask-question.js';
import { CatalogEmptyError, InvalidSearchQueryError } from './search-cards.js';

const CATALOG_VERSION = new CatalogVersion('147.17', '2026-09-26 04:02:10');

function makeCard(id: number, overrides: Partial<Card> = {}): Card {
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
    ...overrides,
  };
}

function fakeEmbedder(modelId = 'Xenova/multilingual-e5-small'): {
  embedder: Embedder;
  embedCalls: { texts: string[]; kind: EmbeddingKind }[];
} {
  const embedCalls: { texts: string[]; kind: EmbeddingKind }[] = [];
  const embedder: Embedder = {
    modelId,
    dimensions: 4,
    embed: async (texts, kind) => {
      embedCalls.push({ texts, kind });
      return texts.map(() => new Float32Array([1, 2, 3, 4]));
    },
  };
  return { embedder, embedCalls };
}

function fakeVectorStore(options: {
  status?: VectorIndexStatus | null;
  hits?: VectorHit[];
}): {
  vectorStore: CardVectorStore;
  searchCalls: { vector: Float32Array; k: number }[];
} {
  const searchCalls: { vector: Float32Array; k: number }[] = [];
  const vectorStore: CardVectorStore = {
    status: async () => options.status ?? null,
    replaceAll: async () => {},
    search: async (vector, k) => {
      searchCalls.push({ vector, k });
      return options.hits ?? [];
    },
  };
  return { vectorStore, searchCalls };
}

function fakeRepository(options: {
  cardCount?: number;
  catalogVersion?: CatalogVersion | null;
  textSearchResult?: SearchResult;
  idsSearchResult?: SearchResult;
}): {
  repository: CardRepository;
  searchCalls: Partial<SearchQuery>[];
} {
  const searchCalls: Partial<SearchQuery>[] = [];
  const repository: CardRepository = {
    getStoredVersion: async () => options.catalogVersion ?? null,
    replaceAll: async () => {},
    countCards: async () => options.cardCount ?? 1,
    search: async (query) => {
      searchCalls.push(query);
      if (query.ids !== undefined) {
        return options.idsSearchResult ?? { total: 0, cards: [] };
      }
      return options.textSearchResult ?? { total: 0, cards: [] };
    },
    findById: async () => null,
    findByName: async () => null,
    listAll: async () => [],
  };
  return { repository, searchCalls };
}

function baseDeps(
  overrides: {
    cardCount?: number;
    catalogVersion?: CatalogVersion | null;
    vectorStatus?: VectorIndexStatus | null;
    hits?: VectorHit[];
    textSearchResult?: SearchResult;
    idsSearchResult?: SearchResult;
  } = {},
) {
  const { embedder, embedCalls } = fakeEmbedder();
  const { vectorStore, searchCalls: vectorSearchCalls } = fakeVectorStore({
    status:
      overrides.vectorStatus !== undefined
        ? overrides.vectorStatus
        : {
            modelId: 'Xenova/multilingual-e5-small',
            dimensions: 4,
            count: 1,
            catalogVersion: CATALOG_VERSION,
          },
    hits: overrides.hits ?? [],
  });
  const { repository, searchCalls: repoSearchCalls } = fakeRepository({
    cardCount: overrides.cardCount ?? 1,
    catalogVersion: overrides.catalogVersion ?? CATALOG_VERSION,
    textSearchResult: overrides.textSearchResult,
    idsSearchResult: overrides.idsSearchResult,
  });

  return {
    embedder,
    embedCalls,
    vectorStore,
    vectorSearchCalls,
    repository,
    repoSearchCalls,
  };
}

describe('AskQuestion', () => {
  it('rejects a limit outside 1..50', async () => {
    const { embedder, vectorStore, repository } = baseDeps();
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    await expect(
      useCase.execute({ question: 'q', limit: 0 }),
    ).rejects.toBeInstanceOf(InvalidSearchQueryError);
    await expect(useCase.execute({ question: 'q', limit: 51 })).rejects.toThrow(
      /limit/,
    );
  });

  it('rejects an invalid filter range, naming the field', async () => {
    const { embedder, vectorStore, repository } = baseDeps();
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    await expect(
      useCase.execute({
        question: 'q',
        filters: { level: { min: 8, max: 4 } },
      }),
    ).rejects.toThrow(/level/);
  });

  it('throws CatalogEmptyError without touching the embedder or vector store when the catalog is empty', async () => {
    const { embedder, embedCalls, vectorStore, repository } = baseDeps({
      cardCount: 0,
    });
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    await expect(useCase.execute({ question: 'q' })).rejects.toBeInstanceOf(
      CatalogEmptyError,
    );
    expect(embedCalls).toHaveLength(0);
  });

  it('throws VectorIndexMissingError when no vector index has been built', async () => {
    const { embedder, vectorStore, repository } = baseDeps({
      vectorStatus: null,
    });
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    await expect(useCase.execute({ question: 'q' })).rejects.toBeInstanceOf(
      VectorIndexMissingError,
    );
    await expect(useCase.execute({ question: 'q' })).rejects.toThrow(
      'No vector index. Run "yugi-cli index" first.',
    );
  });

  it('throws VectorIndexStaleError naming both catalog versions when the index was built for a different one', async () => {
    const indexedVersion = new CatalogVersion('147.16', '2026-09-25 00:00:00');
    const { embedder, vectorStore, repository } = baseDeps({
      catalogVersion: CATALOG_VERSION,
      vectorStatus: {
        modelId: 'test-model',
        dimensions: 4,
        count: 1,
        catalogVersion: indexedVersion,
      },
    });
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    await expect(useCase.execute({ question: 'q' })).rejects.toBeInstanceOf(
      VectorIndexStaleError,
    );
    await expect(useCase.execute({ question: 'q' })).rejects.toThrow(
      'Vector index was built for catalog 147.16 but the local catalog is 147.17. Run "yugi-cli index".',
    );
  });

  it('embeds the question as a query (not a passage)', async () => {
    const { embedder, embedCalls, vectorStore, repository } = baseDeps();
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    await useCase.execute({ question: 'a level 8 ritual monster' });

    expect(embedCalls).toEqual([
      { texts: ['a level 8 ritual monster'], kind: 'query' },
    ]);
  });

  it('searches the vector store with k=200', async () => {
    const { embedder, vectorStore, vectorSearchCalls, repository } = baseDeps();
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    await useCase.execute({ question: 'q' });

    expect(vectorSearchCalls[0]?.k).toBe(200);
  });

  it('searches text with the extracted question terms, textMode "any", and a candidate depth of 200', async () => {
    const { embedder, vectorStore, repository, repoSearchCalls } = baseDeps();
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    await useCase.execute({
      question: 'Dame las cartas que puedan buscar un ritual level 8 a la mano',
    });

    expect(repoSearchCalls[0]).toEqual({
      text: 'buscar ritual level 8 mano',
      textMode: 'any',
      limit: 200,
      offset: 0,
    });
  });

  it('skips the text leg entirely when no terms remain after extraction, but still loads candidates', async () => {
    const { embedder, vectorStore, repository, repoSearchCalls } = baseDeps({
      hits: [{ cardId: 1, distance: 0.1 }],
      idsSearchResult: { total: 1, cards: [makeCard(1)] },
    });
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    const result = await useCase.execute({ question: 'dame las' });

    const textLegCalls = repoSearchCalls.filter(
      (call) => call.text !== undefined,
    );
    expect(textLegCalls).toHaveLength(0);
    const idsLegCalls = repoSearchCalls.filter(
      (call) => call.ids !== undefined,
    );
    expect(idsLegCalls).toHaveLength(1);
    expect(result.cards[0]?.textRank).toBeNull();
  });

  it('fuses vector and text hits, attaching vectorRank/textRank per card', async () => {
    const cardA = makeCard(1, { name: 'Card A' });
    const cardB = makeCard(2, { name: 'Card B' });
    const cardC = makeCard(3, { name: 'Card C' });
    const { embedder, vectorStore, repository } = baseDeps({
      hits: [
        { cardId: 1, distance: 0.1 },
        { cardId: 2, distance: 0.2 },
      ],
      textSearchResult: { total: 2, cards: [cardB, cardC] },
      idsSearchResult: { total: 3, cards: [cardA, cardB, cardC] },
    });
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    const result = await useCase.execute({ question: 'ritual monster' });

    const byId = new Map(result.cards.map((entry) => [entry.card.id, entry]));
    expect(byId.get(1)).toMatchObject({ vectorRank: 1, textRank: null });
    expect(byId.get(2)).toMatchObject({ vectorRank: 2, textRank: 1 });
    expect(byId.get(3)).toMatchObject({ vectorRank: null, textRank: 2 });
    // Card 2 is ranked in both lists, so it should score highest.
    expect(result.cards[0]?.card.id).toBe(2);
  });

  it('passes structured filters through to the ids-restricted search, alongside the fused candidate ids', async () => {
    const cardA = makeCard(1);
    const { embedder, vectorStore, repository, repoSearchCalls } = baseDeps({
      hits: [{ cardId: 1, distance: 0.1 }],
      idsSearchResult: { total: 1, cards: [cardA] },
    });
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    await useCase.execute({
      question: 'q',
      filters: { type: ['Spell Card'], banTcg: 'Forbidden' },
    });

    const idsCall = repoSearchCalls.find((call) => call.ids !== undefined);
    expect(idsCall).toMatchObject({
      ids: [1],
      type: ['Spell Card'],
      banTcg: 'Forbidden',
    });
  });

  it('drops a fused candidate that the filtered ids search does not return (excluded by a filter)', async () => {
    const cardA = makeCard(1);
    const { embedder, vectorStore, repository } = baseDeps({
      hits: [
        { cardId: 1, distance: 0.1 },
        { cardId: 2, distance: 0.2 },
      ],
      // Card 2 was fused in, but the filtered ids search only returns card 1
      // (card 2 was excluded by a structured filter).
      idsSearchResult: { total: 1, cards: [cardA] },
    });
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    const result = await useCase.execute({
      question: 'q',
      filters: { type: ['Spell Card'] },
    });

    expect(result.cards.map((entry) => entry.card.id)).toEqual([1]);
  });

  it('slices results to the given limit, defaulting to 10', async () => {
    const cards = Array.from({ length: 15 }, (_, index) => makeCard(index + 1));
    const hits = cards.map((card, index) => ({
      cardId: card.id,
      distance: index,
    }));
    const { embedder, vectorStore, repository } = baseDeps({
      hits,
      idsSearchResult: { total: cards.length, cards },
    });
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    const defaultResult = await useCase.execute({ question: 'q' });
    const limitedResult = await useCase.execute({ question: 'q', limit: 3 });

    expect(defaultResult.cards).toHaveLength(10);
    expect(limitedResult.cards).toHaveLength(3);
  });

  it('echoes the question and the embedder modelId in the result', async () => {
    const { embedder, vectorStore, repository } = baseDeps();
    const useCase = new AskQuestion({ repository, vectorStore, embedder });

    const result = await useCase.execute({ question: 'dame las cartas' });

    expect(result.question).toBe('dame las cartas');
    expect(result.modelId).toBe('Xenova/multilingual-e5-small');
  });
});
