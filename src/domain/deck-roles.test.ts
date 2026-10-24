import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import type { DeckEdge, DeckGraph } from './deck-graph.js';
import { classifyDeckRoles } from './deck-roles.js';
import type { DeckCard, ResolvedDeck } from './deck-stats.js';

function makeCard(
  overrides: Partial<Card> & { id: number; name: string },
): Card {
  return {
    type: 'Effect Monster',
    frameType: 'effect',
    humanReadableType: 'Effect Monster',
    description: 'desc',
    race: 'Spellcaster',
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
    typeline: ['Spellcaster', 'Effect'],
    formats: [],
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

const deckOf = (...main: DeckCard[]): ResolvedDeck => ({
  name: null,
  main,
  extra: [],
  side: [],
});

function graphWith(edges: DeckEdge[]): DeckGraph {
  return {
    cards: [],
    edges,
    materialOptions: [],
    report: { structuredSpecs: 0, broadSpecsSkipped: 0, unresolvedSpecs: 0 },
  } as unknown as DeckGraph;
}

const emptyGraph = graphWith([]);

const ash = makeCard({
  id: 1,
  name: 'Ash Blossom',
  description:
    'When a card or effect is activated that includes any of these effects (Quick Effect): You can discard this card; negate that effect. You can only use this once per turn.',
});
const regina = makeCard({
  id: 2,
  name: 'Regina',
  description:
    'If this card is in your hand (Quick Effect): You can send 1 other "Elfnote" card from your hand to the GY; Special Summon this card.',
});
const lucina = makeCard({ id: 3, name: 'Lucina', description: 'Searches.' });
const grave = makeCard({
  id: 4,
  name: 'Gravewalker',
  description: 'You can Special Summon this card from your GY.',
});
const filler = makeCard({ id: 5, name: 'Filler' });

const edge = (from: Card, to: Card, kind: DeckEdge['kind']): DeckEdge => ({
  from: { id: from.id, name: from.name },
  to: { id: to.id, name: to.name },
  kind,
  evidence: `${from.name} ${kind} ${to.name}`,
  confidence: 1,
});

describe('classifyDeckRoles', () => {
  it('flags a hand trap with the Quick Effect sentence as evidence', () => {
    const { assignments } = classifyDeckRoles(
      deckOf({ card: ash, copies: 3 }),
      emptyGraph,
    );
    expect(assignments).toEqual([
      {
        card: { id: 1, name: 'Ash Blossom' },
        copies: 3,
        role: 'hand_trap',
        source: 'heuristic',
        evidence:
          'When a card or effect is activated that includes any of these effects (Quick Effect): You can discard this card; negate that effect',
      },
    ]);
  });

  it('does not treat a Quick Effect that sends another card as a hand trap', () => {
    const [a] = classifyDeckRoles(
      deckOf({ card: regina, copies: 1 }),
      emptyGraph,
    ).assignments;
    expect(a?.role).not.toBe('hand_trap');
  });

  it('marks a card with searches/summons edges as starter, with that evidence', () => {
    const graph = graphWith([
      edge(lucina, filler, 'material_for'),
      edge(lucina, filler, 'searches'),
    ]);
    const [a] = classifyDeckRoles(
      deckOf({ card: lucina, copies: 2 }),
      graph,
    ).assignments;
    expect(a).toMatchObject({
      role: 'starter',
      source: 'heuristic',
      evidence: 'Lucina searches Filler',
    });
  });

  it('marks a self-summoning monster as extender and the rest as non_engine', () => {
    const roles = classifyDeckRoles(
      deckOf({ card: grave, copies: 1 }, { card: filler, copies: 2 }),
      emptyGraph,
    );
    expect(roles.assignments.map((a) => a.role)).toEqual([
      'extender',
      'non_engine',
    ]);
    expect(roles.assignments[0]?.evidence).toBe(
      'You can Special Summon this card from your GY',
    );
    expect(roles.counts).toEqual({
      starter: 0,
      extender: 1,
      hand_trap: 0,
      non_engine: 2,
      brick: 0,
    });
  });

  it('lets tags override by name (case-insensitive) or by id', () => {
    const roles = classifyDeckRoles(
      deckOf({ card: ash, copies: 3 }, { card: filler, copies: 1 }),
      emptyGraph,
      { ' ash BLOSSOM ': 'brick', '5': 'starter', Unknown: 'brick' },
    );
    expect(roles.assignments).toMatchObject([
      { role: 'brick', source: 'tag', evidence: null },
      { role: 'starter', source: 'tag', evidence: null },
    ]);
    expect(roles.counts.brick).toBe(3);
    expect(roles.counts.starter).toBe(1);
  });
});
