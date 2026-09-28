import type { Card } from './card.js';

/**
 * A category of `interactions` hit. `mentioned_by_name`/`mentioned_by_archetype`
 * are direct textual references; `enabled_by_properties` are cards whose text
 * references one of the source card's properties (attribute, race, level/rank
 * window, or extra-deck/Tuner frame) rather than its name.
 */
export type InteractionGroup =
  | 'mentioned_by_name'
  | 'mentioned_by_archetype'
  | 'enabled_by_properties'
  | 'it_searches'
  | 'it_summons'
  | 'it_sets'
  | 'it_requires';

/** One full-text phrase query derived from a card, run through `CardRepository.search`. */
export interface InteractionQuery {
  group: InteractionGroup;
  /** Human-readable label, e.g. `phrase "DARK Spellcaster"`. */
  label: string;
  /** Phrases that must all appear (AND); each becomes a quoted phrase in `SearchQuery.text`. */
  phrases: string[];
}

/**
 * Monster frame words worth searching for, derived from `Card.typeline` (the
 * API's own title-cased words, e.g. `Xyz`, not `card.type`'s "XYZ Monster"
 * spelling, which never appears verbatim in PSCT card text). `Tuner` is
 * searched bare; every other word becomes `"<word> Monster"`.
 */
const MONSTER_FRAME_WORDS: ReadonlyArray<{
  typelineWord: string;
  phrase: string;
}> = [
  { typelineWord: 'Fusion', phrase: 'Fusion Monster' },
  { typelineWord: 'Synchro', phrase: 'Synchro Monster' },
  { typelineWord: 'Xyz', phrase: 'Xyz Monster' },
  { typelineWord: 'Link', phrase: 'Link Monster' },
  { typelineWord: 'Ritual', phrase: 'Ritual Monster' },
  { typelineWord: 'Pendulum', phrase: 'Pendulum Monster' },
  { typelineWord: 'Tuner', phrase: 'Tuner' },
];

function phraseQuery(
  group: InteractionGroup,
  phrase: string,
): InteractionQuery {
  return { group, label: `phrase "${phrase}"`, phrases: [phrase] };
}

function derivePropertyQueries(card: Card): InteractionQuery[] {
  const attribute = card.attribute as string;
  const race = card.race;
  const queries: InteractionQuery[] = [
    phraseQuery('enabled_by_properties', `${attribute} ${race}`),
    phraseQuery('enabled_by_properties', `${race} monster`),
    phraseQuery('enabled_by_properties', `${race} monsters`),
    phraseQuery('enabled_by_properties', `${attribute} monster`),
    phraseQuery('enabled_by_properties', `${attribute} monsters`),
  ];

  if (card.level !== null) {
    const keyword = card.typeline.includes('Xyz') ? 'Rank' : 'Level';
    queries.push(
      phraseQuery('enabled_by_properties', `${keyword} ${card.level}`),
      phraseQuery('enabled_by_properties', 'or higher'),
      phraseQuery('enabled_by_properties', 'or lower'),
    );
  }

  for (const { typelineWord, phrase } of MONSTER_FRAME_WORDS) {
    if (card.typeline.includes(typelineWord)) {
      queries.push(phraseQuery('enabled_by_properties', phrase));
    }
  }

  return queries;
}

/**
 * Derives the full-text phrase queries used to find cards that interact with
 * `card`: name mentions, archetype mentions, and (for monsters only, i.e.
 * `card.attribute !== null`) property-based candidate phrases. These are
 * cheap, high-recall candidates; `findInteractionEvidence` does the real
 * precision filtering on each candidate's own text.
 */
export function deriveInteractionQueries(card: Card): InteractionQuery[] {
  const queries: InteractionQuery[] = [
    phraseQuery('mentioned_by_name', card.name),
  ];

  if (card.archetype !== null) {
    queries.push(phraseQuery('mentioned_by_archetype', card.archetype));
  }

  if (card.attribute !== null) {
    queries.push(...derivePropertyQueries(card));
  }

  return queries;
}

export { MONSTER_FRAME_WORDS };
