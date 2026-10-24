import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { deriveInteractionQueries } from './interaction-queries.js';

function makeCard(
  overrides: Partial<Card> & { id: number; name: string },
): Card {
  return {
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

describe('deriveInteractionQueries', () => {
  it('derives a mentioned_by_name query using the card own name', () => {
    const card = makeCard({ id: 1, name: 'A Feint Plan', type: 'Trap Card' });

    const queries = deriveInteractionQueries(card);

    expect(queries).toContainEqual({
      group: 'mentioned_by_name',
      label: 'phrase "A Feint Plan"',
      phrases: ['A Feint Plan'],
    });
  });

  it('derives a mentioned_by_archetype query when the card has an archetype', () => {
    const card = makeCard({
      id: 89631139,
      name: 'Blue-Eyes White Dragon',
      archetype: 'Blue-Eyes',
    });

    const queries = deriveInteractionQueries(card);

    expect(queries).toContainEqual({
      group: 'mentioned_by_archetype',
      label: 'phrase "Blue-Eyes"',
      phrases: ['Blue-Eyes'],
    });
  });

  it('omits mentioned_by_archetype entirely when the card has no archetype', () => {
    const card = makeCard({ id: 1, name: 'A Feint Plan', archetype: null });

    const queries = deriveInteractionQueries(card);

    expect(queries.some((q) => q.group === 'mentioned_by_archetype')).toBe(
      false,
    );
  });

  it('derives no enabled_by_properties queries for a Spell/Trap (attribute null)', () => {
    const card = makeCard({
      id: 46052429,
      name: 'Advanced Ritual Art',
      type: 'Spell Card',
      frameType: 'spell',
      race: 'Ritual',
      attribute: null,
    });

    const queries = deriveInteractionQueries(card);

    expect(queries.some((q) => q.group === 'enabled_by_properties')).toBe(
      false,
    );
  });

  it('derives attribute/race property phrases for a monster (Diabellstar the Black Witch)', () => {
    const diabellstar = makeCard({
      id: 72270339,
      name: 'Diabellstar the Black Witch',
      race: 'Spellcaster',
      attribute: 'DARK',
      level: 7,
      archetype: 'Diabellstar',
      typeline: ['Spellcaster', 'Effect'],
    });

    const queries = deriveInteractionQueries(diabellstar);
    const propertyPhrases = queries
      .filter((q) => q.group === 'enabled_by_properties')
      .map((q) => q.phrases[0]);

    expect(propertyPhrases).toEqual(
      expect.arrayContaining([
        'DARK Spellcaster',
        'Spellcaster monster',
        'Spellcaster monsters',
        'DARK monster',
        'DARK monsters',
      ]),
    );
  });

  it('derives a Level phrase plus generic or-higher/or-lower phrases when level is set', () => {
    const diabellstar = makeCard({
      id: 72270339,
      name: 'Diabellstar the Black Witch',
      race: 'Spellcaster',
      attribute: 'DARK',
      level: 7,
      typeline: ['Spellcaster', 'Effect'],
    });

    const queries = deriveInteractionQueries(diabellstar);
    const propertyPhrases = queries
      .filter((q) => q.group === 'enabled_by_properties')
      .map((q) => q.phrases[0]);

    expect(propertyPhrases).toEqual(
      expect.arrayContaining(['Level 7', 'or higher', 'or lower']),
    );
  });

  it('omits Level/or-higher/or-lower phrases when level is null', () => {
    const card = makeCard({
      id: 14558127,
      name: 'Ash Blossom & Joyous Spring',
      race: 'Zombie',
      attribute: 'FIRE',
      level: null,
      typeline: ['Zombie', 'Tuner', 'Effect'],
    });

    const queries = deriveInteractionQueries(card);
    const propertyPhrases = queries
      .filter((q) => q.group === 'enabled_by_properties')
      .map((q) => q.phrases[0]);

    expect(propertyPhrases).not.toEqual(
      expect.arrayContaining(['Level null', 'or higher', 'or lower']),
    );
  });

  it('uses Rank instead of Level for an Xyz source (Number 39: Utopia)', () => {
    const utopia = makeCard({
      id: 84013237,
      name: 'Number 39: Utopia',
      type: 'XYZ Monster',
      frameType: 'xyz',
      race: 'Warrior',
      attribute: 'LIGHT',
      level: 4,
      archetype: 'Utopia',
      typeline: ['Warrior', 'Xyz', 'Effect'],
    });

    const queries = deriveInteractionQueries(utopia);
    const propertyPhrases = queries
      .filter((q) => q.group === 'enabled_by_properties')
      .map((q) => q.phrases[0]);

    expect(propertyPhrases).toContain('Rank 4');
    expect(propertyPhrases).not.toContain('Level 4');
  });

  it('derives frame word phrases from typeline (Fusion/Synchro/Xyz/Link/Ritual/Pendulum/Tuner)', () => {
    const formulaSynchron = makeCard({
      id: 50091196,
      name: 'Formula Synchron',
      type: 'Synchro Tuner Monster',
      frameType: 'synchro',
      race: 'Machine',
      attribute: 'LIGHT',
      level: 2,
      archetype: 'Synchron',
      typeline: ['Machine', 'Synchro', 'Tuner', 'Effect'],
    });

    const queries = deriveInteractionQueries(formulaSynchron);
    const propertyPhrases = queries
      .filter((q) => q.group === 'enabled_by_properties')
      .map((q) => q.phrases[0]);

    expect(propertyPhrases).toEqual(
      expect.arrayContaining(['Synchro Monster', 'Tuner']),
    );
    expect(propertyPhrases).not.toContain('Fusion Monster');
    expect(propertyPhrases).not.toContain('Xyz Monster');
  });

  it('derives only the Tuner phrase for a Main Deck Tuner monster with no extra-deck frame (Ash Blossom & Joyous Spring)', () => {
    const ashBlossom = makeCard({
      id: 14558127,
      name: 'Ash Blossom & Joyous Spring',
      type: 'Tuner Monster',
      frameType: 'effect',
      race: 'Zombie',
      attribute: 'FIRE',
      level: 3,
      typeline: ['Zombie', 'Tuner', 'Effect'],
    });

    const queries = deriveInteractionQueries(ashBlossom);
    const propertyPhrases = queries
      .filter((q) => q.group === 'enabled_by_properties')
      .map((q) => q.phrases[0]);

    expect(propertyPhrases).toContain('Tuner');
    for (const word of [
      'Fusion Monster',
      'Synchro Monster',
      'Xyz Monster',
      'Link Monster',
      'Ritual Monster',
      'Pendulum Monster',
    ]) {
      expect(propertyPhrases).not.toContain(word);
    }
  });

  it('derives the full, exact query set for Diabellstar the Black Witch (real catalog fields)', () => {
    const diabellstar = makeCard({
      id: 72270339,
      name: 'Diabellstar the Black Witch',
      type: 'Effect Monster',
      frameType: 'effect',
      race: 'Spellcaster',
      archetype: 'Diabellstar',
      attribute: 'DARK',
      level: 7,
      typeline: ['Spellcaster', 'Effect'],
    });

    const queries = deriveInteractionQueries(diabellstar);

    expect(queries).toEqual([
      {
        group: 'mentioned_by_name',
        label: 'phrase "Diabellstar the Black Witch"',
        phrases: ['Diabellstar the Black Witch'],
      },
      {
        group: 'mentioned_by_archetype',
        label: 'phrase "Diabellstar"',
        phrases: ['Diabellstar'],
      },
      {
        group: 'enabled_by_properties',
        label: 'phrase "DARK Spellcaster"',
        phrases: ['DARK Spellcaster'],
      },
      {
        group: 'enabled_by_properties',
        label: 'phrase "Spellcaster monster"',
        phrases: ['Spellcaster monster'],
      },
      {
        group: 'enabled_by_properties',
        label: 'phrase "Spellcaster monsters"',
        phrases: ['Spellcaster monsters'],
      },
      {
        group: 'enabled_by_properties',
        label: 'phrase "DARK monster"',
        phrases: ['DARK monster'],
      },
      {
        group: 'enabled_by_properties',
        label: 'phrase "DARK monsters"',
        phrases: ['DARK monsters'],
      },
      {
        group: 'enabled_by_properties',
        label: 'phrase "Level 7"',
        phrases: ['Level 7'],
      },
      {
        group: 'enabled_by_properties',
        label: 'phrase "or higher"',
        phrases: ['or higher'],
      },
      {
        group: 'enabled_by_properties',
        label: 'phrase "or lower"',
        phrases: ['or lower'],
      },
    ]);
  });
});
