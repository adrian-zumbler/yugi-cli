import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import {
  computeDeckStats,
  type DeckCard,
  isExtraDeckCard,
  type ResolvedDeck,
} from './deck-stats.js';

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
    attribute: 'DARK',
    level: 4,
    atk: null,
    def: null,
    linkValue: null,
    linkMarkers: [],
    pendulumScale: null,
    pendulumDescription: null,
    monsterDescription: null,
    typeline: ['Dragon', 'Effect'],
    formats: ['TCG', 'OCG'],
    banlist: { tcg: null, ocg: null, goat: null },
    konamiId: null,
    tcgDate: null,
    ocgDate: null,
    hasEffect: true,
    mdRarity: null,
    staple: false,
    imageUrl: null,
    ygoprodeckUrl: 'https://ygoprodeck.com/card',
    alternateIds: [],
    ...overrides,
  };
}

const spell = (id: number, race = 'Normal', extra: Partial<Card> = {}): Card =>
  makeCard({
    id,
    name: `Spell ${id}`,
    type: 'Spell Card',
    frameType: 'spell',
    attribute: null,
    level: null,
    race,
    typeline: [],
    ...extra,
  });
const trap = (id: number): Card =>
  makeCard({
    id,
    name: `Trap ${id}`,
    type: 'Trap Card',
    frameType: 'trap',
    attribute: null,
    level: null,
    race: 'Counter',
    typeline: [],
  });
const synchro = (id: number, extra: Partial<Card> = {}): Card =>
  makeCard({
    id,
    name: `Synchro ${id}`,
    type: 'Synchro Monster',
    frameType: 'synchro',
    level: 8,
    typeline: ['Dragon', 'Synchro', 'Effect'],
    ...extra,
  });

const dc = (card: Card, copies = 1): DeckCard => ({ card, copies });

function filler(count: number): DeckCard[] {
  return Array.from({ length: count }, (_, i) =>
    dc(makeCard({ id: 1000 + i, name: `Filler ${i}`, archetype: 'Filler' })),
  );
}

function deck(parts: Partial<ResolvedDeck>): ResolvedDeck {
  return { name: null, main: [], extra: [], side: [], ...parts };
}

describe('isExtraDeckCard', () => {
  it('is true for Fusion/Synchro/Xyz/Link typelines only', () => {
    expect(isExtraDeckCard(synchro(1))).toBe(true);
    expect(
      isExtraDeckCard(makeCard({ id: 2, name: 'L', typeline: ['Link'] })),
    ).toBe(true);
    expect(isExtraDeckCard(makeCard({ id: 3, name: 'E' }))).toBe(false);
    expect(isExtraDeckCard(spell(4))).toBe(false);
  });
});

describe('computeDeckStats', () => {
  it('counts copies and unique cards per section', () => {
    const stats = computeDeckStats(
      deck({
        main: [dc(spell(1), 3), dc(trap(2), 2)],
        extra: [dc(synchro(3))],
        side: [dc(spell(4), 2)],
      }),
      'tcg',
    );
    expect(stats.counts).toEqual({
      main: { copies: 5, unique: 2 },
      extra: { copies: 1, unique: 1 },
      side: { copies: 2, unique: 1 },
    });
  });

  it('breaks the main deck down by type, kind, level, attribute, race and archetype', () => {
    const tuner = makeCard({
      id: 10,
      name: 'Tuner',
      type: 'Tuner Monster',
      level: 3,
      attribute: 'LIGHT',
      race: 'Psychic',
      archetype: 'Arch',
      typeline: ['Psychic', 'Tuner', 'Effect'],
    });
    const pendulum = makeCard({
      id: 11,
      name: 'Pend',
      type: 'Pendulum Effect Monster',
      frameType: 'effect_pendulum',
      level: 7,
      typeline: ['Dragon', 'Pendulum', 'Effect'],
    });
    const normal = makeCard({
      id: 12,
      name: 'Norm',
      type: 'Normal Monster',
      frameType: 'normal',
      level: 4,
      typeline: ['Dragon', 'Normal'],
    });
    const { main } = computeDeckStats(
      deck({
        main: [
          dc(tuner, 2),
          dc(pendulum),
          dc(normal),
          dc(spell(13, 'Quick-Play'), 3),
          dc(trap(14)),
        ],
      }),
      'tcg',
    );
    expect(main.monsters).toBe(4);
    expect(main.spells).toBe(3);
    expect(main.traps).toBe(1);
    expect(main.byMonsterKind).toEqual({ tuner: 2, pendulum: 1, normal: 1 });
    expect(main.byLevel).toEqual({ '3': 2, '7': 1, '4': 1 });
    expect(main.byAttribute).toEqual({ LIGHT: 2, DARK: 2 });
    expect(main.byRace).toEqual({ Psychic: 2, Dragon: 2 });
    expect(main.bySpellTrapRace).toEqual({ 'Quick-Play': 3, Counter: 1 });
    expect(main.byArchetype).toEqual({ Arch: 2, none: 6 });
  });

  it('breaks the extra deck down by frame and level', () => {
    const xyz = makeCard({
      id: 20,
      name: 'Xyz',
      level: 4,
      typeline: ['Xyz', 'Effect'],
    });
    const link = makeCard({
      id: 21,
      name: 'Link',
      level: null,
      typeline: ['Link', 'Effect'],
    });
    const { extra } = computeDeckStats(
      deck({ extra: [dc(synchro(22), 2), dc(xyz), dc(link)] }),
      'tcg',
    );
    expect(extra.byFrame).toEqual({ fusion: 0, synchro: 2, xyz: 1, link: 1 });
    expect(extra.byLevel).toEqual({ '8': 2, '4': 1 });
  });

  it('reports no violations for a legal deck', () => {
    const stats = computeDeckStats(deck({ main: filler(40) }), 'tcg');
    expect(stats.violations).toEqual([]);
  });

  it('flags a Forbidden card', () => {
    const banned = makeCard({
      id: 1,
      name: 'Banned',
      banlist: { tcg: 'Forbidden', ocg: null, goat: null },
    });
    const { violations } = computeDeckStats(
      deck({ main: [...filler(40), dc(banned)] }),
      'tcg',
    );
    expect(violations.map((v) => [v.kind, v.cardId])).toEqual([
      ['forbidden', 1],
    ]);
    expect(
      computeDeckStats(deck({ main: [...filler(40), dc(banned)] }), 'ocg')
        .violations,
    ).toEqual([]);
  });

  it('flags copies over the Limited, Semi-Limited and default caps', () => {
    const limited = makeCard({
      id: 1,
      name: 'Lim',
      banlist: { tcg: 'Limited', ocg: null, goat: null },
    });
    const semi = makeCard({
      id: 2,
      name: 'Semi',
      banlist: { tcg: 'Semi-Limited', ocg: null, goat: null },
    });
    const free = makeCard({ id: 3, name: 'Free' });
    const { violations } = computeDeckStats(
      deck({ main: [...filler(31), dc(limited, 2), dc(semi, 3), dc(free, 4)] }),
      'tcg',
    );
    expect(violations.map((v) => [v.kind, v.cardId])).toEqual([
      ['copies_over_limit', 1],
      ['copies_over_limit', 2],
      ['copies_over_limit', 3],
    ]);
  });

  it('shares the copy cap between main and side', () => {
    const free = makeCard({ id: 3, name: 'Free' });
    const { violations } = computeDeckStats(
      deck({ main: [...filler(38), dc(free, 2)], side: [dc(free, 2)] }),
      'tcg',
    );
    expect(violations.map((v) => [v.kind, v.section, v.cardId])).toEqual([
      ['copies_over_limit', 'main', 3],
    ]);
  });

  it('flags a card not legal in the format', () => {
    const ocgOnly = makeCard({ id: 5, name: 'OcgOnly', formats: ['OCG'] });
    const { violations } = computeDeckStats(
      deck({ main: [...filler(40), dc(ocgOnly)] }),
      'tcg',
    );
    expect(violations.map((v) => [v.kind, v.cardId])).toEqual([
      ['not_legal_in_format', 5],
    ]);
  });

  it('flags section sizes', () => {
    const { violations } = computeDeckStats(
      deck({
        main: filler(39),
        extra: Array.from({ length: 16 }, (_, i) => dc(synchro(500 + i))),
        side: Array.from({ length: 16 }, (_, i) =>
          dc(makeCard({ id: 600 + i, name: `S${i}` })),
        ),
      }),
      'tcg',
    );
    expect(violations.map((v) => [v.kind, v.section])).toEqual([
      ['section_size', 'main'],
      ['section_size', 'extra'],
      ['section_size', 'side'],
    ]);
    expect(
      computeDeckStats(deck({ main: filler(61) }), 'tcg').violations[0]?.kind,
    ).toBe('section_size');
  });

  it('flags cards in the wrong section', () => {
    const { violations } = computeDeckStats(
      deck({
        main: [...filler(40), dc(synchro(7))],
        extra: [dc(makeCard({ id: 8, name: 'Plain' }))],
        side: [dc(synchro(9))],
      }),
      'tcg',
    );
    expect(violations.map((v) => [v.kind, v.section, v.cardId])).toEqual([
      ['wrong_section', 'main', 7],
      ['wrong_section', 'extra', 8],
      ['wrong_section', 'side', 9],
    ]);
  });
});
