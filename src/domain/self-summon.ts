/**
 * Monsters that put themselves on the field (extenders), as far as a path's
 * board cares about them. Pure functions over card text, no I/O.
 */
import {
  type ActivationCondition,
  parseActivationCondition,
} from './activation-conditions.js';
import type { Card } from './card.js';
import { splitSentences } from './interaction-evidence.js';
import {
  hasStructuredField,
  parseTargetSpec,
  type TargetSpec,
} from './outgoing-effects.js';

export interface SelfSummon {
  /**
   * `hand`: the card Special Summons itself from the hand (an ignition,
   * trigger, or inherent summon). `discard`: it Special Summons itself when
   * discarded or sent from the hand to the GY (Fabled Lurrie).
   */
  trigger: 'hand' | 'discard';
  /** What must hold for the summon; never `impossible`. */
  condition: ActivationCondition;
  sentence: string;
}

const DISCARD_TRIGGER_PATTERN =
  /^(?:If|When) this card is (?:discarded|sent from (?:the|your) hand to the GY)\b[^:]*:.*\bSpecial Summon (?:it|this card)\b/i;
const HAND_SUMMON_PATTERN =
  /\bSpecial Summon this card \(?from your hand\)?|\bSpecial Summon this card\b(?=[^.]*\bin your hand\b)/i;
/** `If X, you can Special Summon this card`: an inherent summon with a comma clause. */
const INHERENT_CLAUSE_PATTERN = /^(.*?),\s*you can Special Summon this card\b/i;

/** A self summon that ends up on the other player's side of the field. */
const OPPONENT_FIELD_PATTERN = /\bto your opponent's field\b/i;

/**
 * Whether a self-summon sentence's condition is confirmed for your own combo:
 * never impossible, never on the opponent's field, and fully recognized (an
 * unrecognized clause fails closed, unlike a stored edge, which only loses
 * confidence, since a board transition carries no confidence of its own).
 */
function usable(sentence: string, condition: ActivationCondition): boolean {
  return (
    condition.impossible === null &&
    condition.unrecognized === null &&
    !OPPONENT_FIELD_PATTERN.test(sentence)
  );
}

/**
 * How `card` puts itself on the field, or `null` when it cannot (a Spell or
 * Trap, a revival from the GY, a summon onto the opponent's field, or one
 * whose condition is impossible or unrecognized during your own combo). The
 * first usable sentence wins, a discard trigger first.
 */
export function selfSummonOf(card: Card): SelfSummon | null {
  if (card.attribute === null) {
    return null;
  }
  const sentences = splitSentences(card.description);
  for (const sentence of sentences) {
    if (DISCARD_TRIGGER_PATTERN.test(sentence)) {
      const condition = parseActivationCondition(sentence);
      if (usable(sentence, condition)) {
        return { trigger: 'discard', condition, sentence };
      }
    }
  }
  for (const sentence of sentences) {
    if (!HAND_SUMMON_PATTERN.test(sentence)) {
      continue;
    }
    const condition = parseActivationCondition(asTriggerClause(sentence));
    if (usable(sentence, condition)) {
      return { trigger: 'hand', condition, sentence };
    }
  }
  return null;
}

/**
 * Rewrites an inherent summon (`If you control no monsters, you can Special
 * Summon this card (from your hand)`), which has no `:`, into the trigger
 * shape `parseActivationCondition` reads, so its leading clause is checked.
 */
function asTriggerClause(sentence: string): string {
  if (sentence.includes(':')) {
    return sentence;
  }
  const clause = INHERENT_CLAUSE_PATTERN.exec(sentence);
  return clause === null
    ? sentence
    : `${clause[1]}: ${sentence.slice(clause[0].length - 'Special Summon this card'.length)}`;
}

export interface GySummon {
  /** What must hold for the summon; never `impossible` or unrecognized. */
  condition: ActivationCondition;
  /** The other monster in your GY the cost takes away, or `null` for no cost. */
  cost: TargetSpec | null;
  sentence: string;
}

const GY_SUMMON_PATTERN =
  /\bthis card is in your (?:GY|Graveyard)\b[^:]*:.*\bSpecial Summon this card\b/i;
/** `You can shuffle 1 other LIGHT Fiend monster from your GY into the Deck/Extra Deck`. */
const GY_COST_PATTERN =
  /^\s*You can (?:shuffle|banish|return) 1 other (.+?) from your (?:GY|Graveyard)\b[^;]*$/i;

/**
 * How `card` Special Summons itself while it is in the GY (`If this card is
 * in your GY: You can shuffle 1 other LIGHT Fiend monster from your GY into
 * the Deck/Extra Deck; Special Summon this card`, Fiendsmith Engraver), or
 * `null` when it cannot. Fails closed like {@link selfSummonOf}: an impossible
 * or unrecognized condition, a summon onto the opponent's field, and any cost
 * other than taking one other monster out of your GY are all `null`.
 */
export function gySummonOf(card: Card): GySummon | null {
  if (card.attribute === null) {
    return null;
  }
  for (const sentence of splitSentences(card.description)) {
    if (!GY_SUMMON_PATTERN.test(sentence)) {
      continue;
    }
    const condition = parseActivationCondition(sentence);
    if (!usable(sentence, condition)) {
      continue;
    }
    const effect = sentence.slice(sentence.indexOf(':') + 1);
    const separator = effect.indexOf(';');
    if (separator === -1) {
      return { condition, cost: null, sentence };
    }
    const paid = GY_COST_PATTERN.exec(effect.slice(0, separator));
    if (paid === null) {
      continue;
    }
    const cost = parseTargetSpec(paid[1] ?? '');
    if (hasStructuredField(cost) || cost.kind !== undefined) {
      return { condition, cost, sentence };
    }
  }
  return null;
}
