import type { Card } from './card.js';
import type { InteractionGroup } from './interaction-queries.js';
import { MONSTER_FRAME_WORDS } from './interaction-queries.js';

/** The evidence a candidate card's own text gives for one `interactions` hit. */
export interface InteractionEvidence {
  /** The sentence of `candidate.description` that proves the interaction. */
  sentence: string;
  /**
   * Which properties of `source` the sentence references, e.g.
   * `['DARK', 'Spellcaster', 'Level 6 or higher']`. Always `[]` for
   * `mentioned_by_name`/`mentioned_by_archetype` (a direct name/archetype
   * quote is not a "property").
   */
  matchedProperties: string[];
}

// Splits on line breaks (\r\n or \n) and on '.'/'!'/'?' followed by
// whitespace, keeping the punctuation with the preceding sentence.
const SENTENCE_BOUNDARY = /\r\n|\n|(?<=[.!?])\s+/;

/**
 * Splits `description` into sentence-like chunks (also reused by
 * `outgoing-effects.ts` so both modules apply the exact same boundary rule).
 */
export function splitSentences(description: string): string[] {
  return description
    .split(SENTENCE_BOUNDARY)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

function findFirstQuoted(
  sentences: string[],
  quoted: string,
): InteractionEvidence | null {
  for (const sentence of sentences) {
    if (sentence.includes(quoted)) {
      return { sentence, matchedProperties: [] };
    }
  }
  return null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// A race word must not be a suffix of a longer race name in the sentence: not
// preceded by a word character or a hyphen (e.g. "Beast-Warrior" must never
// match a plain "Warrior" source), and not preceded by "Winged " (e.g.
// "Winged Beast" must never match a plain "Beast" source).
const RACE_LEFT_BOUNDARY = '(?<![\\w-])(?<!Winged )';

function buildRaceMonsterPattern(race: string): RegExp {
  return new RegExp(`${RACE_LEFT_BOUNDARY}${escapeRegExp(race)} monsters?`);
}

function buildAttributeRacePairPattern(
  attribute: string,
  race: string,
): RegExp {
  return new RegExp(
    `${escapeRegExp(attribute)} ${RACE_LEFT_BOUNDARY}${escapeRegExp(race)}`,
  );
}

// "non-Tuner" must never match a Tuner source; every other frame word is
// searched as a plain substring (real PSCT text never embeds them as a
// suffix the way "non-Tuner" embeds "Tuner").
const TUNER_PATTERN = /(?<!non-)Tuner/;

function matchPropertiesInSentence(source: Card, sentence: string): string[] {
  const matched: string[] = [];

  if (source.attribute !== null) {
    const attribute = source.attribute;
    const race = source.race;
    const pairHit = buildAttributeRacePairPattern(attribute, race).test(
      sentence,
    );

    const attributeHit =
      pairHit ||
      sentence.includes(`${attribute} monster`) ||
      sentence.includes(`${attribute} monsters`) ||
      sentence.includes(`${attribute} Attribute`);
    if (attributeHit) {
      matched.push(attribute);
    }

    const raceHit = pairHit || buildRaceMonsterPattern(race).test(sentence);
    if (raceHit) {
      matched.push(race);
    }
  }

  if (source.level !== null) {
    const level = source.level;
    const keyword = source.typeline.includes('Xyz') ? 'Rank' : 'Level';
    const clausePattern = new RegExp(
      `${keyword} (\\d+)(?: or (higher|lower))?`,
      'g',
    );
    // At most one level/rank entry per sentence: the first satisfied clause
    // in text order (an earlier unsatisfied clause is skipped, not counted).
    for (const match of sentence.matchAll(clausePattern)) {
      const n = Number(match[1]);
      const suffix = match[2];
      const satisfied =
        suffix === 'higher'
          ? level >= n
          : suffix === 'lower'
            ? level <= n
            : level === n;
      if (satisfied) {
        matched.push(match[0]);
        break;
      }
    }
  }

  for (const { typelineWord, phrase } of MONSTER_FRAME_WORDS) {
    if (!source.typeline.includes(typelineWord)) {
      continue;
    }
    const hasPhrase =
      phrase === 'Tuner'
        ? TUNER_PATTERN.test(sentence)
        : sentence.includes(phrase);
    if (hasPhrase) {
      matched.push(phrase);
    }
  }

  return matched;
}

function findBestPropertyMatch(
  source: Card,
  sentences: string[],
): InteractionEvidence | null {
  let best: InteractionEvidence | null = null;

  for (const sentence of sentences) {
    const matchedProperties = matchPropertiesInSentence(source, sentence);
    if (matchedProperties.length === 0) {
      continue;
    }
    if (
      best === null ||
      matchedProperties.length > best.matchedProperties.length
    ) {
      best = { sentence, matchedProperties };
    }
  }

  return best;
}

/**
 * Finds the sentence in `candidate.description` that proves `candidate`
 * interacts with `source` for the given `group`, or `null` when none does.
 * `candidate.id === source.id` is never a hit (self "once per turn" clauses).
 */
export function findInteractionEvidence(
  source: Card,
  candidate: Card,
  group: InteractionGroup,
): InteractionEvidence | null {
  if (candidate.id === source.id) {
    return null;
  }

  const sentences = splitSentences(candidate.description);

  if (group === 'mentioned_by_name') {
    return findFirstQuoted(sentences, `"${source.name}"`);
  }

  if (group === 'mentioned_by_archetype') {
    if (source.archetype === null) {
      return null;
    }
    return findFirstQuoted(sentences, `"${source.archetype}"`);
  }

  return findBestPropertyMatch(source, sentences);
}
