/**
 * Cost clauses of an effect sentence, as far as a path's board cares about
 * them. Pure functions over card text, no I/O.
 */

/** `Tribute this card`, `banish this card`, `send this card to the GY`, ... */
const SELF_COST_PATTERN =
  /\b(?:Tribute|banish|send|return|shuffle|detach) this card\b([^;,.]*)/i;
/** A self cost paid from a zone other than the field leaves the board alone. */
const OFF_FIELD_ZONE_PATTERN = /\bfrom (?:your|the) (?:GY|Graveyard|hand)\b/i;

/**
 * Whether activating this effect removes its own card from the field as a cost
 * (`During the Main Phase (Quick Effect): You can Tribute this card; ...`).
 * Only the cost part of the sentence (before its first `;`) counts; a cost
 * paid from the GY or the hand (`You can banish this card from your GY; ...`)
 * is not a field cost, and a sentence without a `;` has no cost.
 */
export function costRemovesSelfFromField(sentence: string): boolean {
  const separator = sentence.indexOf(';');
  if (separator === -1) {
    return false;
  }
  const match = SELF_COST_PATTERN.exec(sentence.slice(0, separator));
  if (match === null) {
    return false;
  }
  return !OFF_FIELD_ZONE_PATTERN.test(match[1] ?? '');
}

/** `banish this card from your GY`, `shuffle this card from your GY into the Deck`, ... */
const GY_SELF_COST_PATTERN =
  /\b(?:banish|shuffle|return|send) this card from your (?:GY|Graveyard)\b/i;

/**
 * Whether the effect is activated from the GY by paying its own card from
 * there as the cost (`You can banish this card from your GY; Fusion Summon
 * ...`, Fiendsmith's Tract), so a Spell/Trap already used earlier in a line
 * can still activate it once. Only the cost part (before the first `;`)
 * counts.
 */
export function activatesFromGy(sentence: string): boolean {
  const separator = sentence.indexOf(';');
  return (
    separator !== -1 && GY_SELF_COST_PATTERN.test(sentence.slice(0, separator))
  );
}

/** `discard this card`, `send this card from your hand to the GY`, ... */
const HAND_SELF_COST_PATTERN =
  /\bdiscard this card\b|\b(?:send|banish|shuffle|return|Tribute) this card from your hand\b/i;

/**
 * Whether the effect is activated from the hand by paying its own card from
 * there as the cost (`You can discard this card; add 1 "Fiendsmith"
 * Spell/Trap ...`, Fiendsmith Engraver; `You can send this card from your
 * hand to the GY; ...`, Fabled Grimro): a card on the field cannot activate
 * it, and the card is gone once it is paid. Only the cost part (before the
 * first `;`) counts, so a search that `then discard[s] 1 card` is not one.
 */
export function costPaysSelfFromHand(sentence: string): boolean {
  const separator = sentence.indexOf(';');
  return (
    separator !== -1 &&
    HAND_SELF_COST_PATTERN.test(sentence.slice(0, separator))
  );
}

/** A self cost that leaves its card in the GY (not banished, shuffled, or detached). */
const GY_BOUND_SELF_COST_PATTERN = /\b(?:Tribute|discard|send) this card\b/i;

/**
 * Whether paying this effect's own-card cost puts that card in the GY
 * (`Tribute this card`, `discard this card`, `send this card ... to the GY`),
 * where a later GY effect can use it. Only the cost part (before the first
 * `;`) counts.
 */
export function costSendsSelfToGy(sentence: string): boolean {
  const separator = sentence.indexOf(';');
  return (
    separator !== -1 &&
    GY_BOUND_SELF_COST_PATTERN.test(sentence.slice(0, separator))
  );
}

/** A trigger or condition that a card resting in the GY can still meet. */
const GY_ACTIVATION_PATTERN =
  /\bthis card is in (?:your|the) (?:GY|Graveyard)\b|\bthis card is (?:sent|discarded)\b[^:]*\bto the (?:GY|Graveyard)\b/i;

/**
 * Whether a monster that is in the GY can use this effect: it pays itself
 * from there (see {@link activatesFromGy}), or its clause before the `:` is
 * about being in, or having been sent to, the GY (`If this card is in your
 * GY: ...`, `If this card is sent to the GY: ...`). Every other effect needs
 * the card on the field or in the hand.
 */
export function monsterActsFromGy(sentence: string): boolean {
  const colon = sentence.indexOf(':');
  return (
    activatesFromGy(sentence) ||
    (colon !== -1 && GY_ACTIVATION_PATTERN.test(sentence.slice(0, colon)))
  );
}
