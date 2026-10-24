import type { DeckRoles } from './deck-roles.js';

const HAND_SIZES = [5, 6] as const;
const SCALE = 10n ** 12n;

export function combinations(n: number, k: number): bigint {
  if (k < 0 || k > n) return 0n;
  const m = Math.min(k, n - k);
  let result = 1n;
  for (let i = 1; i <= m; i++) {
    result = (result * BigInt(n - m + i)) / BigInt(i);
  }
  return result;
}

function ratio(numerator: bigint, denominator: bigint): number {
  return Number((numerator * SCALE) / denominator) / Number(SCALE);
}

/** P(at least one of `successes` cards among `draws` drawn from `deckSize`). */
export function probabilityAtLeastOne(
  deckSize: number,
  successes: number,
  draws: number,
): number {
  if (successes <= 0) return 0;
  const n = Math.min(draws, deckSize);
  const total = combinations(deckSize, n);
  return ratio(total - combinations(deckSize - successes, n), total);
}

export interface OpeningHandOdds {
  handSize: number;
  atLeastOneStarter: number;
  atLeastOneHandTrap: number;
  atLeastOneBrick: number;
  starterAndNoBrick: number;
}

export interface DeckProbabilities {
  deckSize: number;
  starters: number;
  handTraps: number;
  bricks: number;
  hands: OpeningHandOdds[];
}

export function computeDeckProbabilities(
  roles: DeckRoles,
  deckSize: number,
): DeckProbabilities {
  const starters = roles.counts.starter;
  const handTraps = roles.counts.hand_trap;
  const bricks = roles.counts.brick;
  if (starters + bricks > deckSize || handTraps > deckSize) {
    throw new RangeError(
      `role counts exceed the main deck size (${deckSize} cards)`,
    );
  }
  const hands = HAND_SIZES.map((handSize): OpeningHandOdds => {
    const n = Math.min(handSize, deckSize);
    const total = combinations(deckSize, n);
    const noBrick = combinations(deckSize - bricks, n);
    const noBrickNoStarter = combinations(deckSize - bricks - starters, n);
    return {
      handSize,
      atLeastOneStarter: probabilityAtLeastOne(deckSize, starters, handSize),
      atLeastOneHandTrap: probabilityAtLeastOne(deckSize, handTraps, handSize),
      atLeastOneBrick: probabilityAtLeastOne(deckSize, bricks, handSize),
      starterAndNoBrick: ratio(noBrick - noBrickNoStarter, total),
    };
  });
  return { deckSize, starters, handTraps, bricks, hands };
}
