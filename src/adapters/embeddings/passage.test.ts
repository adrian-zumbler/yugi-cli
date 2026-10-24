import { describe, expect, it } from 'vitest';
import type { Card } from '../../domain/card.js';
import { buildPassage } from './passage.js';

function makeCard(overrides: Partial<Card> & { id: number }): Card {
  return {
    name: 'Test Card',
    type: 'Effect Monster',
    frameType: 'effect',
    humanReadableType: 'Effect Monster',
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

describe('buildPassage', () => {
  it('joins name, human-readable type, race+attribute, and description with ". "', () => {
    const card = makeCard({
      id: 1,
      name: 'Blue-Eyes White Dragon',
      humanReadableType: 'Normal Monster',
      race: 'Dragon',
      attribute: 'LIGHT',
      description: 'A legendary dragon.',
    });

    expect(buildPassage(card)).toBe(
      'Blue-Eyes White Dragon. Normal Monster. Dragon LIGHT. A legendary dragon.',
    );
  });

  it('omits the attribute when the card has none, keeping the bare race', () => {
    const card = makeCard({
      id: 2,
      name: 'Nekroz Kaleidoscope',
      humanReadableType: 'Ritual Spell Card',
      race: 'Ritual',
      attribute: null,
      description: 'Add 1 Ritual Monster from your Deck to your hand.',
    });

    expect(buildPassage(card)).toBe(
      'Nekroz Kaleidoscope. Ritual Spell Card. Ritual. Add 1 Ritual Monster from your Deck to your hand.',
    );
  });

  it('appends "Archetype: <name>" when the card has an archetype', () => {
    const card = makeCard({
      id: 3,
      name: 'Nekroz of Valkyrus',
      humanReadableType: 'Effect Monster',
      race: 'Spellcaster',
      attribute: 'WATER',
      archetype: 'Nekroz',
      description: 'A powerful Ritual Monster.',
    });

    expect(buildPassage(card)).toBe(
      'Nekroz of Valkyrus. Effect Monster. Spellcaster WATER. Archetype: Nekroz. A powerful Ritual Monster.',
    );
  });
});
