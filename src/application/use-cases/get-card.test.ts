import { describe, expect, it } from 'vitest';
import type { Card } from '../../domain/card.js';
import type { CardRepository } from '../ports/card-repository.js';
import { CardNotFoundError, GetCard } from './get-card.js';

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: 51124303,
    name: 'Nekroz Kaleidoscope',
    type: 'Spell Card',
    frameType: 'spell',
    humanReadableType: 'Ritual Spell',
    description: 'desc',
    race: 'Ritual',
    archetype: 'Nekroz',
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
    hasEffect: true,
    mdRarity: null,
    staple: false,
    imageUrl: null,
    ygoprodeckUrl: 'https://ygoprodeck.com/card/nekroz-kaleidoscope-4351',
    alternateIds: [],
    ...overrides,
  };
}

function fakeRepository(
  overrides: Partial<CardRepository> = {},
): CardRepository {
  return {
    getStoredVersion: async () => null,
    replaceAll: async () => {},
    countCards: async () => 1,
    search: async () => ({ total: 0, cards: [] }),
    findById: async () => null,
    findByName: async () => null,
    listAll: async () => [],
    ...overrides,
  };
}

describe('GetCard', () => {
  it('returns the card found by id', async () => {
    const card = makeCard();
    const repository = fakeRepository({ findById: async () => card });
    const useCase = new GetCard({ repository });

    const result = await useCase.execute({ id: 51124303 });

    expect(result).toEqual(card);
  });

  it('returns the card found by name', async () => {
    const card = makeCard();
    const repository = fakeRepository({ findByName: async () => card });
    const useCase = new GetCard({ repository });

    const result = await useCase.execute({ name: 'Nekroz Kaleidoscope' });

    expect(result).toEqual(card);
  });

  it('throws CardNotFoundError when no card matches the given id', async () => {
    const repository = fakeRepository({ findById: async () => null });
    const useCase = new GetCard({ repository });

    await expect(useCase.execute({ id: 999999999 })).rejects.toBeInstanceOf(
      CardNotFoundError,
    );
  });

  it('throws CardNotFoundError when no card matches the given name', async () => {
    const repository = fakeRepository({ findByName: async () => null });
    const useCase = new GetCard({ repository });

    await expect(
      useCase.execute({ name: 'no such card' }),
    ).rejects.toBeInstanceOf(CardNotFoundError);
    await expect(useCase.execute({ name: 'no such card' })).rejects.toThrow(
      /no such card/,
    );
  });
});
