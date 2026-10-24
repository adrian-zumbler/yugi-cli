import { describe, expect, it } from 'vitest';
import {
  combinations,
  computeDeckProbabilities,
  probabilityAtLeastOne,
} from './deck-probabilities.js';
import type { DeckRoles } from './deck-roles.js';

function roles(counts: Partial<DeckRoles['counts']>): DeckRoles {
  return {
    assignments: [],
    counts: {
      starter: 0,
      extender: 0,
      hand_trap: 0,
      non_engine: 0,
      brick: 0,
      ...counts,
    },
  };
}

describe('combinations', () => {
  it('computes exact binomial coefficients', () => {
    expect(combinations(40, 5)).toBe(658008n);
    expect(combinations(28, 5)).toBe(98280n);
    expect(combinations(5, 0)).toBe(1n);
    expect(combinations(3, 5)).toBe(0n);
  });
});

describe('probabilityAtLeastOne', () => {
  it('is 1 - C(N-K,n)/C(N,n)', () => {
    expect(probabilityAtLeastOne(40, 12, 5)).toBeCloseTo(0.8506, 4);
  });
  it('is 0 with no successes', () => {
    expect(probabilityAtLeastOne(40, 0, 5)).toBe(0);
  });
  it('clamps draws to the deck size', () => {
    expect(probabilityAtLeastOne(10, 1, 50)).toBe(1);
  });
});

describe('computeDeckProbabilities', () => {
  it('reports 5 and 6 card hands', () => {
    const p = computeDeckProbabilities(
      roles({ starter: 12, hand_trap: 6, brick: 3 }),
      40,
    );
    expect(p).toMatchObject({
      deckSize: 40,
      starters: 12,
      handTraps: 6,
      bricks: 3,
    });
    expect(p.hands.map((h) => h.handSize)).toEqual([5, 6]);
    const h5 = p.hands[0];
    expect(h5?.atLeastOneStarter).toBeCloseTo(0.8506, 4);
    // (C(37,5) - C(25,5)) / C(40,5)
    expect(h5?.starterAndNoBrick).toBeCloseTo(
      Number(combinations(37, 5) - combinations(25, 5)) / 658008,
      9,
    );
    expect(h5?.atLeastOneBrick).toBeCloseTo(1 - 435897 / 658008, 9);
  });
  it('rejects more tagged cards than the deck holds', () => {
    expect(() =>
      computeDeckProbabilities(roles({ starter: 30, brick: 15 }), 40),
    ).toThrow(RangeError);
  });
});
