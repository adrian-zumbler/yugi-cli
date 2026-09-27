import { describe, expect, it } from 'vitest';
import { fuseRanks } from './rank-fusion.js';

describe('fuseRanks', () => {
  it('returns an empty array when given no lists', () => {
    expect(fuseRanks([])).toEqual([]);
  });

  it('scores a single list by reciprocal rank, in the same relative order', () => {
    const result = fuseRanks([[10, 20, 30]]);

    expect(result.map((entry) => entry.id)).toEqual([10, 20, 30]);
    expect(result[0]?.score).toBeCloseTo(1 / (60 + 1));
    expect(result[1]?.score).toBeCloseTo(1 / (60 + 2));
    expect(result[2]?.score).toBeCloseTo(1 / (60 + 3));
  });

  it('records the 1-based rank per list, null when absent from a list', () => {
    const result = fuseRanks([
      [10, 20],
      [20, 30],
    ]);

    const byId = new Map(result.map((entry) => [entry.id, entry]));
    expect(byId.get(10)?.ranks).toEqual([1, null]);
    expect(byId.get(20)?.ranks).toEqual([2, 1]);
    expect(byId.get(30)?.ranks).toEqual([null, 2]);
  });

  it('sums reciprocal ranks across lists for an id appearing in more than one', () => {
    const result = fuseRanks([
      [10, 20],
      [20, 30],
    ]);

    const byId = new Map(result.map((entry) => [entry.id, entry.score]));
    expect(byId.get(20)).toBeCloseTo(1 / (60 + 2) + 1 / (60 + 1));
    expect(byId.get(10)).toBeCloseTo(1 / (60 + 1));
    expect(byId.get(30)).toBeCloseTo(1 / (60 + 2));
  });

  it('sorts by score descending', () => {
    const result = fuseRanks([
      [10, 20, 30],
      [30, 20, 10],
    ]);

    // id 20 is rank 2 in both lists: 2/(60+2). id 10 and id 30 are each rank
    // 1 in one list and rank 3 in the other: 1/(60+1) + 1/(60+3). Since 1/x
    // is convex, the latter (extreme ranks) scores slightly higher than the
    // former (middle ranks both times) — a real property of RRF, not a tie.
    expect(result.map((entry) => entry.id)).toEqual([10, 30, 20]);
    expect(result[0]?.score).toBeGreaterThan(result[2]?.score ?? 0);
  });

  it('breaks score ties by id ascending', () => {
    const result = fuseRanks([[5, 1, 3]]);
    // Every id is rank-distinct in a single list, so force a tie with two
    // separate single-item lists giving equal scores at rank 1.
    const tied = fuseRanks([[5], [3]]);

    expect(tied.map((entry) => entry.id)).toEqual([3, 5]);
    expect(result.length).toBe(3);
  });

  it('accepts a custom k, changing the score magnitude', () => {
    const defaultResult = fuseRanks([[10]]);
    const customResult = fuseRanks([[10]], 0);

    expect(defaultResult[0]?.score).toBeCloseTo(1 / 61);
    expect(customResult[0]?.score).toBeCloseTo(1 / 1);
  });

  it('deduplicates an id repeated within the same list, keeping its first (best) rank', () => {
    const result = fuseRanks([[10, 20, 10]]);

    expect(result.map((entry) => entry.id)).toEqual([10, 20]);
    expect(result[0]?.ranks).toEqual([1]);
  });
});
