/**
 * Activation conditions of an effect sentence, read from the PSCT clause
 * before its first `:`, as far as a combo played on your own turn cares
 * about them. Pure functions over card text, no I/O.
 */
import type { Card } from './card.js';
import {
  hasStructuredField,
  matchesSpec,
  parseTargetSpec,
  type TargetSpec,
} from './outgoing-effects.js';
import { controlConditionSpecs } from './requirement-specs.js';

export interface ActivationCondition {
  /** The clause that can never happen during your own combo, or `null`. */
  impossible: string | null;
  /** Board monsters the effect needs: each spec must match one of them. */
  specs: TargetSpec[];
  /** `If you control no monsters`: nothing but the source may be on the field. */
  emptyBoard: boolean;
  /** The clause text that could not be classified, or `null`. */
  unrecognized: string | null;
}

/** Triggers that need the opponent to act, a battle, or the opponent's turn. */
const IMPOSSIBLE_PATTERNS: RegExp[] = [
  /\bdeclares? an attack\b/i,
  /\b(?:attacks|is attacked|battles)\b/i,
  /\bby battle\b/i,
  /\b(?:Battle Phase|Damage Step|Damage Calculation)\b/i,
  /\bopponent(?:'s)? (?:monster |card )?(?:activates|Normal Summons|Special Summons|Summons|Sets|adds|sends|draws|targets|declares|would)\b/i,
  /\b(?:an|your) opponent's card effect\b/i,
  /\bduring (?:your )?opponent's (?:turn|Main Phase|Standby Phase|End Phase)\b/i,
];

/** Qualifiers that exclude or extend, never require, a battle or Damage Step. */
const NON_REQUIRING_PATTERN =
  /\(?\b(?:except during the Damage Step|except by battle|even during the Damage Step)\b\)?/gi;
/** Top-level alternatives of a clause: `A, or B`, `A or B`. */
const ALTERNATIVE_SEPARATOR = /,?\s+or\s+/i;

/**
 * Whether the clause can never happen during your own combo: after dropping
 * the qualifiers that only exclude or extend a battle, every one of its `or`
 * alternatives needs the opponent, a battle, or the opponent's turn (`sent to
 * the GY by card effect, or by being destroyed by battle` has an own-turn
 * alternative, so it is possible).
 */
function isImpossible(clause: string): boolean {
  return clause
    .replace(NON_REQUIRING_PATTERN, ' ')
    .split(ALTERNATIVE_SEPARATOR)
    .every((branch) => IMPOSSIBLE_PATTERNS.some((p) => p.test(branch)));
}

/** Clause fragments that a combo on your own Main Phase always satisfies. */
const NEUTRAL_PATTERNS: RegExp[] = [
  /\((?:Quick Effect|Ignition Effect|except during the Damage Step)\)/gi,
  /\bOnce per (?:turn|Chain)\b/gi,
  /\b(?:If|When) this card is (?:(?:Normal|Special|Tribute|Flip|Fusion|Synchro|Xyz|Link|Ritual|Pendulum)(?: or (?:Normal|Special|Tribute|Flip|Fusion|Synchro|Xyz|Link|Ritual|Pendulum))* )?Summoned\b(?: from (?:the|your) (?:hand|GY|Extra Deck))?/gi,
  /\b(?:If|When) this card is (?:sent|discarded|banished|added|Tributed|detached|returned|flipped|used as (?:Fusion |Synchro |Xyz |Link )?material)\b[^,:]*/gi,
  /\bthis card is in your (?:hand|GY|Pendulum Zone|Field Zone)\b/gi,
  /\bDuring (?:your|the|each) (?:Main|Standby|End) Phase\b/gi,
];

/** `while a Synchro Monster is on the field` (either side; your own in a combo). */
const ON_FIELD_PATTERN =
  /\bwhile (?:a|an|\d+\+?) (.+?) (?:is|are) on the field\b/gi;
const CONTROL_CLAUSE_PATTERN =
  /\b(?:If|While|When|if|while|when)\s+you\s+control\b\s+(?!no\b)[^:;.]*/g;
const EMPTY_BOARD_PATTERN =
  /\b(?:If|While|if|while) you control no (?:monsters|cards)\b/g;
/** Leftover glue after the known fragments are removed. */
const CONNECTOR_PATTERN = /\b(?:and|or|while|if|when|you|can|also)\b|[,()]/gi;

const NO_CONDITION: ActivationCondition = {
  impossible: null,
  specs: [],
  emptyBoard: false,
  unrecognized: null,
};

/**
 * Classifies the clause before the sentence's first `:`. No `:` means no
 * condition. An impossible clause wins over everything else; otherwise the
 * board specs (`while a X is on the field`, `If you control a X`) and the
 * empty-board clause are extracted, the source card's own triggers and Main
 * Phase timing are dropped as always satisfied, and any meaningful text left
 * over is reported as `unrecognized`.
 */
export function parseActivationCondition(
  sentence: string,
): ActivationCondition {
  const colon = sentence.indexOf(':');
  if (colon === -1) {
    return NO_CONDITION;
  }
  const clause = sentence.slice(0, colon).trim();
  if (isImpossible(clause)) {
    return { ...NO_CONDITION, impossible: clause };
  }

  const specs: TargetSpec[] = [];
  let rest = clause;
  for (const match of clause.matchAll(ON_FIELD_PATTERN)) {
    specs.push(parseTargetSpec(match[1] ?? ''));
  }
  rest = rest.replace(ON_FIELD_PATTERN, ' ');
  // `EMPTY_BOARD_PATTERN` is global (for `replace`), so `test` on it would
  // keep `lastIndex` between calls; a fresh scan through `search` does not.
  const emptyBoard = rest.search(EMPTY_BOARD_PATTERN) !== -1;
  rest = rest.replace(EMPTY_BOARD_PATTERN, ' ');
  specs.push(...controlConditionSpecs(rest));
  rest = rest.replace(CONTROL_CLAUSE_PATTERN, ' ');
  for (const pattern of NEUTRAL_PATTERNS) {
    rest = rest.replace(pattern, ' ');
  }

  const usable = specs.filter(
    (spec) => hasStructuredField(spec) || spec.kind !== undefined,
  );
  const leftover = rest.replace(CONNECTOR_PATTERN, ' ').trim();
  const unrecognized =
    leftover.length > 0 || usable.length < specs.length
      ? clause.replace(/\s*\(except during the Damage Step\)/gi, '').trim()
      : null;
  return { impossible: null, specs: usable, emptyBoard, unrecognized };
}

/**
 * Whether `condition` holds on `board` (the monsters on the field) for an
 * effect of `source`. An impossible condition never holds; each board spec
 * needs a matching monster (the source itself counts); an empty-board
 * condition allows nothing but the source on the field. An unrecognized
 * clause does not block the effect: callers lower its confidence instead.
 */
export function conditionHolds(
  condition: ActivationCondition,
  board: Card[],
  source: Card,
): boolean {
  if (condition.impossible !== null) {
    return false;
  }
  if (condition.emptyBoard && board.some((card) => card.id !== source.id)) {
    return false;
  }
  return condition.specs.every((spec) =>
    board.some((card) => matchesSpec(card, spec)),
  );
}
