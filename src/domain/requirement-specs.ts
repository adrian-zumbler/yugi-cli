import type { Card } from './card.js';
import { splitSentences } from './interaction-evidence.js';
import {
  hasStructuredField,
  type OutgoingEffect,
  parseTargetSpec,
  type TargetSpec,
} from './outgoing-effects.js';

const EXTRA_DECK_FRAMES = ['Fusion', 'Synchro', 'Xyz', 'Link'] as const;

// A material line's own leading quantity, e.g. `1`, `2`, `2+`, `3 or more`, `up to 2`.
const LEADING_COUNT_PATTERN = /^(?:\d+(?: or more|\+)?|up to \d+)\b/;
const LEADING_COUNT_STRIP_PATTERN = /^(?:\d+(?: or more|\+)?|up to \d+)\s+/;

/**
 * The first line of `description`, when `card` is an Extra Deck monster
 * (Fusion/Synchro/Xyz/Link) and that line reads like a material line: it
 * starts with a count or a quoted string, and does not itself contain
 * "Summon" (a Summoning-condition line, not a material line). `null` when
 * `card` has no material line to parse.
 */
function extractMaterialLine(card: Card): string | null {
  const isExtraDeckMonster = EXTRA_DECK_FRAMES.some((frame) =>
    card.typeline.includes(frame),
  );
  if (!isExtraDeckMonster) {
    return null;
  }

  const firstLine = (card.description.split(/\r\n|\n/)[0] ?? '').trim();
  if (firstLine === '' || /Summon/.test(firstLine)) {
    return null;
  }

  const startsWithCount =
    LEADING_COUNT_PATTERN.test(firstLine) || firstLine.startsWith('"');
  if (!startsWithCount) {
    return null;
  }

  return firstLine;
}

/** One ` + `-separated part of an Extra Deck material line. */
export interface MaterialLinePart {
  /** The part's own leading quantity (`1`, `1+`, `2`, `up to 2`), `null` when it has none. */
  count: string | null;
  /** The part with its leading quantity removed, ready for `parseTargetSpec`. */
  text: string;
}

/**
 * Detects `card`'s Extra Deck material line (see {@link extractMaterialLine})
 * and splits it on ` + ` into its parts, each with its leading quantity
 * separated from the spec text. The single place that decides what a material
 * line is, shared by `parseRequirements` and `material-requirements.ts` so the
 * two never disagree. `null` when `card` has no material line.
 */
export function splitMaterialLine(
  card: Card,
): { line: string; parts: MaterialLinePart[] } | null {
  const line = extractMaterialLine(card);
  if (line === null) {
    return null;
  }
  const parts = line.split(' + ').map((part) => {
    const trimmed = part.trim();
    const count =
      trimmed.match(LEADING_COUNT_STRIP_PATTERN)?.[0].trim() ?? null;
    return {
      count,
      text: trimmed.replace(LEADING_COUNT_STRIP_PATTERN, ''),
    };
  });
  return { line, parts };
}

/**
 * Parses `card`'s Extra Deck material line into one target spec per material
 * part, each with its own leading count stripped before parsing. Real material
 * lines mix structured parts (`"Sinful Spoils" monster`, `2 Level 4 monsters`,
 * `1 Tuner`) with generic ones (`1+ non-Tuner monsters`, `2 monsters with the
 * same Type`) that only resolve as far as `parseTargetSpec`'s existing grammar
 * goes — a bare kind or an unrecognized qualifier (`non-Tuner`, `with the same
 * Type`) stays in `raw` only, same as every other target spec in this codebase.
 */
function parseMaterialLine(card: Card): OutgoingEffect[] {
  const split = splitMaterialLine(card);
  if (split === null) {
    return [];
  }

  return split.parts.map((part) => ({
    action: 'material',
    from: [],
    spec: parseTargetSpec(part.text),
    sentence: split.line,
  }));
}

const MATERIAL_CLAUSE_VERBS =
  'banishing|banish|Tributing|Tribute|using|sending|send|discarding|discard';
// The token right after the spec that ends it: "you control", a zone list
// ("from your hand/field/GY", and the two/three-zone combinations real PSCT
// text uses), or "as [Fusion/Synchro/Xyz/Link] material".
const MATERIAL_CLAUSE_TERMINATOR =
  'you control|from your (?:hand, field, or GY|hand or field|hand or GY|field or GY|hand|field|GY)|as (?:Fusion |Synchro |Xyz |Link )?[Mm]aterial';

const MATERIAL_CLAUSE_PATTERN = new RegExp(
  `\\b(?:by\\s+)?(?:${MATERIAL_CLAUSE_VERBS})\\s+(?:\\d+|up to \\d+)\\s+(.+?)\\s+(?:${MATERIAL_CLAUSE_TERMINATOR})\\b`,
  'g',
);

// `<spec> from your <zone(s)> (to the GY)? that mentions "X"`: the zone sits
// between the kind and its mentions qualifier (real wording, e.g. Mirrorjade:
// `send 1 Fusion Monster from your Extra Deck to the GY that mentions "Fallen
// of Albaz" as material`). Captures the spec before the zone and the
// qualifier after it so they can be rejoined for `parseTargetSpec`.
const ZONE_BEFORE_MENTIONS_PATTERN =
  /^(.+?)\s+from\s+your\s+[A-Za-z,/ ]+?(?:\s+to\s+the\s+GY)?\s+(that\s+(?:specifically\s+)?(?:lists|mentions|list|mention)\s+(?:the card\s+)?"[^"]+"(?:\s+in its text)?)$/;

function foldZoneBeforeMentions(raw: string): string {
  const match = raw.match(ZONE_BEFORE_MENTIONS_PATTERN);
  return match ? `${match[1]} ${match[2]}` : raw;
}

/**
 * Parses an in-text material/cost clause out of one sentence, e.g. Dark
 * Magician of Destruction's "...by banishing 1 Level 6 or higher DARK
 * Spellcaster monster you control as material." The spec text is everything
 * between the count and the first terminator (`you control`, a `from your
 * <zone>` clause, or `as ... material`); the terminator itself is not part
 * of the spec.
 */
function parseMaterialClauses(sentence: string): OutgoingEffect[] {
  const effects: OutgoingEffect[] = [];
  for (const match of sentence.matchAll(MATERIAL_CLAUSE_PATTERN)) {
    const raw = foldZoneBeforeMentions((match[1] ?? '').trim());
    effects.push({
      action: 'material',
      from: [],
      spec: parseTargetSpec(raw),
      sentence,
    });
  }
  return effects;
}

// The trigger word must be immediately followed by "you control" (never
// "your opponent controls" — a different subject and verb form entirely, so
// it can never match this pattern) and never by "no" (a "you control no ..."
// clause is never a requirement of the source's own — it is the absence of
// one). The captured spec stops at `:`/`;`/`.`/end — deliberately NOT at a
// comma, since a comma may be part of an attribute/race list `parseTargetSpec`
// itself resolves (`Fiend, Illusion, or Spellcaster monster`); a comma that
// instead introduces a separate trailing clause (`..., while this card is in
// your GY`) is harmless to over-capture, since a noun-keyword spec never
// parses past it anyway (see the noun-reached rule in `parseTargetSpec`).
const CONDITION_PATTERN =
  /\b(?:If|While|When|if|while|when)\s+you\s+control\b\s+(?!no\b)(?:a|an|1|2|3)?\s*([^:;.]+)/g;

/**
 * Splits `raw` on the first top-level " or " into two alternative specs when
 * BOTH halves individually resolve to a structured field (e.g. `"Diabellstar"
 * monster or "Sinful Spoils" Spell/Trap`); otherwise keeps `raw` as one spec,
 * so an "or" that `parseTargetSpec` itself already consumes internally (a
 * Level window's "or higher", a race alternative) is never mis-split.
 */
function parseControlConditionSpecs(raw: string): TargetSpec[] {
  const orIndex = raw.indexOf(' or ');
  if (orIndex !== -1) {
    const left = parseTargetSpec(raw.slice(0, orIndex).trim());
    const right = parseTargetSpec(raw.slice(orIndex + 4).trim());
    if (hasStructuredField(left) && hasStructuredField(right)) {
      return [left, right];
    }
  }
  return [parseTargetSpec(raw)];
}

/**
 * Parses every `(If|While|When) you control <spec>` clause out of one
 * sentence, stopping the spec at the first `:`/`;`/`.`/end. Never matches
 * "your opponent controls" (a different subject) or "you control no ..."
 * (never a requirement of the source's own).
 */
function parseControlConditions(sentence: string): OutgoingEffect[] {
  return controlConditionSpecs(sentence).map((spec) => ({
    action: 'condition',
    from: [],
    spec,
    sentence,
  }));
}

/**
 * The specs of every `(If|While|When) you control <spec>` clause in `text`,
 * with the same grammar `parseRequirements` uses for its `condition` effects.
 * Exported so `activation-conditions.ts` reads a trigger's board condition
 * without a second copy of this grammar.
 */
export function controlConditionSpecs(text: string): TargetSpec[] {
  const specs: TargetSpec[] = [];
  for (const match of text.matchAll(CONDITION_PATTERN)) {
    specs.push(...parseControlConditionSpecs((match[1] ?? '').trim()));
  }
  return specs;
}

/**
 * Parses `card`'s own requirements: what the card demands, rather than what
 * it does. Three sources, each `OutgoingEffect` carrying its own sentence as
 * evidence and `from: []` (a requirement names no zone):
 *
 * - An Extra Deck material line (the first line of `description`, for a
 *   Fusion/Synchro/Xyz/Link card), action `material`.
 * - An in-text material/cost clause (`by banishing/Tributing/... <spec>
 *   you control/from your <zone>/as material`), action `material`.
 * - A `you control` condition (`If/While/When you control <spec>`), action
 *   `condition`.
 *
 * Never throws on unexpected text: a fragment the grammar cannot resolve to
 * any structured field is still returned (with only `raw` set), same as
 * `parseOutgoingEffects`.
 */
export function parseRequirements(card: Card): OutgoingEffect[] {
  const effects: OutgoingEffect[] = [...parseMaterialLine(card)];

  for (const sentence of splitSentences(card.description)) {
    effects.push(...parseMaterialClauses(sentence));
    effects.push(...parseControlConditions(sentence));
  }

  return effects;
}
