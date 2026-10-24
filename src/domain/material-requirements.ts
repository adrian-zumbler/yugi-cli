import type { Card } from './card.js';
import {
  hasStructuredField,
  matchesSpec,
  parseTargetSpec,
  type TargetSpec,
} from './outgoing-effects.js';
import { splitMaterialLine } from './requirement-specs.js';

export type SummonKind = 'fusion' | 'synchro' | 'xyz' | 'link';

/** One counted part of an Extra Deck material line. */
export interface MaterialFragment {
  spec: TargetSpec;
  /** Fewest distinct monsters this fragment needs. */
  min: number;
  /** Most distinct monsters this fragment accepts. */
  max: number;
  /** The part demands a monster without `Tuner` in its typeline. */
  nonTuner: boolean;
}

/** An Extra Deck monster's complete material requirement. */
export interface MaterialRequirement {
  summonKind: SummonKind;
  /** The target's Level; set only for a Synchro, whose materials must sum to it exactly. */
  level: number | null;
  /** The material line as written (evidence). */
  line: string;
  fragments: MaterialFragment[];
}

const SUMMON_KINDS: ReadonlyArray<[string, SummonKind]> = [
  ['Fusion', 'fusion'],
  ['Synchro', 'synchro'],
  ['Xyz', 'xyz'],
  ['Link', 'link'],
];

function parseCount(count: string | null): { min: number; max: number } {
  if (count === null) {
    return { min: 1, max: 1 };
  }
  if (count.endsWith('+') || count.endsWith(' or more')) {
    return { min: Number.parseInt(count, 10), max: Number.POSITIVE_INFINITY };
  }
  const n = Number.parseInt(count.replace('up to ', ''), 10);
  return count.startsWith('up to') ? { min: 0, max: n } : { min: n, max: n };
}

/**
 * Parses `card`'s Extra Deck material line into a {@link MaterialRequirement},
 * or `null` when it has none. Reuses the line detection of `parseRequirements`
 * and `parseTargetSpec` for each part's constraint.
 */
export function parseMaterialRequirement(
  card: Card,
): MaterialRequirement | null {
  const split = splitMaterialLine(card);
  if (split === null) {
    return null;
  }
  const summonKind = SUMMON_KINDS.find(([word]) =>
    card.typeline.includes(word),
  )?.[1] as SummonKind;
  return {
    summonKind,
    level: summonKind === 'synchro' ? card.level : null,
    line: split.line,
    fragments: split.parts.map((part) => ({
      spec: parseTargetSpec(part.text),
      ...parseCount(part.count),
      nonTuner: /\bnon-Tuner/.test(part.text),
    })),
  };
}

/**
 * True when the material line constrains nothing but counts, Level/Rank
 * windows, and the Synchro Tuner/non-Tuner split: no name, archetype,
 * mention, attribute, race, or frame other than `Tuner`, and a monster
 * (or unspecified) kind in every fragment.
 */
export function isGenericMaterial(requirement: MaterialRequirement): boolean {
  return requirement.fragments.every(({ spec }) => {
    const frames = spec.frames ?? [];
    return (
      spec.name === undefined &&
      spec.archetype === undefined &&
      spec.mentions === undefined &&
      spec.attribute === undefined &&
      (spec.race === undefined || spec.race.length === 0) &&
      frames.every((frame) => frame === 'Tuner') &&
      (spec.kind === undefined || spec.kind === 'monster')
    );
  });
}

/** Confidence when every fragment the materials cover is resolved (a structured field or a non-Tuner constraint). */
const STRUCTURED_CONFIDENCE = 0.7;
/** Confidence when any covered fragment is a bare "a monster" part. */
const BARE_CONFIDENCE = 0.5;

/** Distinct board cards chosen to satisfy a requirement, with how sure the match is. */
export interface MaterialMatch {
  materials: Card[];
  confidence: number;
}

function fragmentAccepts(card: Card, fragment: MaterialFragment): boolean {
  // Extra Deck materials are monsters, even for a part with no resolved field.
  if (card.attribute === null) {
    return false;
  }
  if (fragment.nonTuner && card.typeline.includes('Tuner')) {
    return false;
  }
  return matchesSpec(card, fragment.spec);
}

function better(candidate: MaterialMatch, best: MaterialMatch | null): boolean {
  if (best === null) {
    return true;
  }
  if (candidate.confidence !== best.confidence) {
    return candidate.confidence > best.confidence;
  }
  return candidate.materials.length < best.materials.length;
}

/**
 * Finds distinct `board` monsters covering every fragment of `requirement`:
 * each fragment gets between `min` and `max` of them, no card is used twice,
 * a Synchro's chosen Levels sum exactly to the target's Level, and Xyz/Link
 * count only (a Rank is a Level filter on each fragment already; Link rating
 * arithmetic is out of scope). Among valid assignments the most confident one
 * wins, then the one using the fewest cards. `null` when none exists: a board
 * that covers only part of the line is never credited.
 */
export function matchMaterials(
  board: Card[],
  requirement: MaterialRequirement,
): MaterialMatch | null {
  const { fragments } = requirement;
  const accepts = board.map((card) =>
    fragments.map((fragment) => fragmentAccepts(card, fragment)),
  );
  const counts = fragments.map(() => 0);
  const chosen: Array<{ card: Card; fragment: number }> = [];
  let best: MaterialMatch | null = null;

  const evaluate = (): void => {
    if (!fragments.every((f, i) => (counts[i] as number) >= f.min)) {
      return;
    }
    if (chosen.length === 0) {
      return;
    }
    if (requirement.summonKind === 'synchro') {
      const sum = chosen.reduce((total, c) => total + (c.card.level ?? 0), 0);
      if (sum !== requirement.level) {
        return;
      }
    }
    const structured = fragments.every(
      (f, i) =>
        (counts[i] as number) === 0 || f.nonTuner || hasStructuredField(f.spec),
    );
    const candidate = {
      materials: chosen.map((c) => c.card),
      confidence: structured ? STRUCTURED_CONFIDENCE : BARE_CONFIDENCE,
    };
    if (better(candidate, best)) {
      best = candidate;
    }
  };

  const visit = (index: number): void => {
    if (index === board.length) {
      evaluate();
      return;
    }
    visit(index + 1);
    for (let f = 0; f < fragments.length; f++) {
      if (
        accepts[index]?.[f] === true &&
        (counts[f] as number) < (fragments[f] as MaterialFragment).max
      ) {
        counts[f] = (counts[f] as number) + 1;
        chosen.push({ card: board[index] as Card, fragment: f });
        visit(index + 1);
        chosen.pop();
        counts[f] = (counts[f] as number) - 1;
      }
    }
  };
  visit(0);
  return best;
}

/** The distinct `board` monsters satisfying `requirement` in full, or `null` (see {@link matchMaterials}). */
export function satisfyMaterials(
  board: Card[],
  requirement: MaterialRequirement,
): Card[] | null {
  return matchMaterials(board, requirement)?.materials ?? null;
}

/**
 * The fewest additional monsters a board still needs before `requirement`
 * could be satisfied: the sum of every fragment's `min` minus the most slots
 * distinct board monsters can fill. A necessary bound only: the Level sum of a
 * Synchro is not considered, so `0` does not mean {@link satisfyMaterials}
 * would succeed.
 */
export function missingMaterials(
  board: Card[],
  requirement: MaterialRequirement,
): number {
  const { fragments } = requirement;
  const needed = fragments.reduce((total, f) => total + f.min, 0);
  const filled = fragments.map(() => 0);

  const fill = (index: number): number => {
    if (index === board.length) {
      return 0;
    }
    let best = fill(index + 1);
    for (let f = 0; f < fragments.length; f++) {
      const fragment = fragments[f] as MaterialFragment;
      if (
        (filled[f] as number) < fragment.min &&
        fragmentAccepts(board[index] as Card, fragment)
      ) {
        filled[f] = (filled[f] as number) + 1;
        best = Math.max(best, 1 + fill(index + 1));
        filled[f] = (filled[f] as number) - 1;
      }
    }
    return best;
  };
  return needed - fill(0);
}
