import { describe, expect, it } from 'vitest';
import type { Card } from '../../domain/card.js';
import type { SearchQuery, SearchResult } from '../../domain/search-query.js';
import type { CardRepository } from '../ports/card-repository.js';
import {
  CatalogEmptyError,
  InvalidSearchQueryError,
  SearchCards,
} from './search-cards.js';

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

function fakeRepository(options: {
  cardCount?: number;
  result?: SearchResult;
}): {
  repository: CardRepository;
  searchCalls: SearchQuery[];
} {
  const searchCalls: SearchQuery[] = [];
  const repository: CardRepository = {
    getStoredVersion: async () => null,
    replaceAll: async () => {},
    countCards: async () => options.cardCount ?? 1,
    search: async (query) => {
      searchCalls.push(query);
      return options.result ?? { total: 0, cards: [] };
    },
    findById: async () => null,
    findByName: async () => null,
    listAll: async () => [],
  };
  return { repository, searchCalls };
}

describe('SearchCards', () => {
  it('defaults limit to 20 and offset to 0 when omitted', async () => {
    const { repository, searchCalls } = fakeRepository({});
    const useCase = new SearchCards({ repository });

    await useCase.execute({});

    expect(searchCalls).toEqual([{ limit: 20, offset: 0 }]);
  });

  it('passes given fields through alongside the defaults', async () => {
    const { repository, searchCalls } = fakeRepository({});
    const useCase = new SearchCards({ repository });

    await useCase.execute({ text: 'ritual', limit: 5 });

    expect(searchCalls).toEqual([{ text: 'ritual', limit: 5, offset: 0 }]);
  });

  it('rejects a limit outside 1..200', async () => {
    const { repository } = fakeRepository({});
    const useCase = new SearchCards({ repository });

    await expect(useCase.execute({ limit: 0 })).rejects.toBeInstanceOf(
      InvalidSearchQueryError,
    );
    await expect(useCase.execute({ limit: 201 })).rejects.toThrow(/limit/);
  });

  it('rejects a negative offset', async () => {
    const { repository } = fakeRepository({});
    const useCase = new SearchCards({ repository });

    await expect(useCase.execute({ offset: -1 })).rejects.toThrow(/offset/);
  });

  it('rejects a numeric range whose min is greater than its max, naming the field', async () => {
    const { repository } = fakeRepository({});
    const useCase = new SearchCards({ repository });

    await expect(
      useCase.execute({ level: { min: 8, max: 4 } }),
    ).rejects.toThrow(/level/);
  });

  it('throws CatalogEmptyError with the sync hint when the catalog is empty, without querying', async () => {
    const { repository, searchCalls } = fakeRepository({ cardCount: 0 });
    const useCase = new SearchCards({ repository });

    await expect(useCase.execute({})).rejects.toBeInstanceOf(CatalogEmptyError);
    await expect(useCase.execute({})).rejects.toThrow(
      'Catalog is empty. Run "yugi-cli sync" first.',
    );
    expect(searchCalls).toHaveLength(0);
  });

  it('returns the repository search result when the catalog is not empty', async () => {
    const cards = [makeCard(1), makeCard(2)];
    const { repository } = fakeRepository({
      cardCount: 2,
      result: { total: 2, cards },
    });
    const useCase = new SearchCards({ repository });

    const result = await useCase.execute({});

    expect(result).toEqual({ total: 2, cards });
  });
});
