import { CARD_ATTRIBUTES, type Card } from './card.js';
import { splitSentences } from './interaction-evidence.js';
import type { NumericRange, SearchQuery } from './search-query.js';

/** What a parsed sentence does with its target: fetch it to hand, put it on
 * the field via Special Summon, or place it face-down/up via Set. */
export type OutgoingAction = 'search' | 'summon' | 'set';

/** A zone PSCT text names as the source of a search/summon/set effect. */
export type CardZone =
  | 'hand'
  | 'Deck'
  | 'GY'
  | 'Extra Deck'
  | 'banished'
  | 'field';

/**
 * The target of one outgoing effect, resolved as far as the parser can go.
 * Every field beyond `raw` is optional: a spec the parser cannot resolve to
 * any structured field is still returned with only `raw` set, so the
 * evidence (the source sentence) is never lost even when precision isn't
 * possible.
 */
export interface TargetSpec {
  /** The spec text exactly as written between the count and "from your". */
  raw: string;
  /** Exact quoted name, e.g. `Dark Magician`. */
  name?: string;
  /** Quoted archetype, e.g. `Sinful Spoils`. */
  archetype?: string;
  kind?: 'monster' | 'spell' | 'trap' | 'spell/trap' | 'card';
  /** `DARK`, `FIRE`, ... */
  attribute?: string;
  /** `['Spellcaster']`, or alternatives `['Spellcaster', 'Dragon']`. */
  race?: string[];
  level?: NumericRange;
  /** Typeline words: Fusion, Synchro, Xyz, Link, Ritual, Pendulum, Tuner, Normal, Effect. */
  frames?: string[];
}

export interface OutgoingEffect {
  action: OutgoingAction;
  from: CardZone[];
  spec: TargetSpec;
  /** The source card's sentence (evidence). */
  sentence: string;
}

/**
 * Monster race values recognized in PSCT card text, verified against the
 * YGOPRODeck catalog. Ordered so a compound/hyphenated name is tried before
 * a shorter name it contains (`Beast-Warrior`/`Winged Beast` before plain
 * `Beast`), so a spec parse never mis-splits one race into another.
 */
export const MONSTER_RACES = [
  'Beast-Warrior',
  'Winged Beast',
  'Sea Serpent',
  'Creator-God',
  'Divine-Beast',
  'Aqua',
  'Beast',
  'Cyberse',
  'Dinosaur',
  'Dragon',
  'Fairy',
  'Fiend',
  'Fish',
  'Illusion',
  'Insect',
  'Machine',
  'Plant',
  'Psychic',
  'Pyro',
  'Reptile',
  'Rock',
  'Spellcaster',
  'Thunder',
  'Warrior',
  'Wyrm',
  'Zombie',
] as const;

/** Frame/typeline words a spec may carry before its noun keyword. */
const FRAME_WORDS = [
  'Fusion',
  'Synchro',
  'Xyz',
  'Link',
  'Ritual',
  'Pendulum',
  'Tuner',
  'Normal',
  'Effect',
] as const;

// Maps a frame word to the candidate `Card.frameType` values it could mean;
// a superset (e.g. `Pendulum` alone covers both pendulum variants) since
// `matchesSpec`'s own `typeline` check is what enforces real precision.
const FRAME_TYPE_MAP: Readonly<Record<string, readonly string[]>> = {
  Fusion: ['fusion'],
  Synchro: ['synchro'],
  Xyz: ['xyz'],
  Link: ['link'],
  Ritual: ['ritual'],
  Pendulum: ['normal_pendulum', 'effect_pendulum'],
  Normal: ['normal', 'normal_pendulum'],
  Effect: ['effect', 'effect_pendulum'],
};

const NOUN_WORDS: ReadonlyArray<[string, TargetSpec['kind']]> = [
  ['Spell/Trap', 'spell/trap'],
  ['Spell Card', 'spell'],
  ['Trap Card', 'trap'],
  ['Monster Card', 'monster'],
  ['Spell', 'spell'],
  ['Trap', 'trap'],
  ['Monsters', 'monster'],
  ['Monster', 'monster'],
  ['monsters', 'monster'],
  ['monster', 'monster'],
  ['Cards', 'card'],
  ['Card', 'card'],
  ['cards', 'card'],
  ['card', 'card'],
];

const NOUN_PATTERN = new RegExp(
  `^(${NOUN_WORDS.map(([word]) => escapeRegExp(word)).join('|')})\\b`,
);

// A spec that is a back-reference rather than a real target: never resolved
// to a query, always dropped before it becomes an `OutgoingEffect`.
const BACK_REFERENCE_SPECS = new Set([
  'this card',
  'it',
  'them',
  'that monster',
  'that card',
  'the card',
]);

function isBackReference(raw: string): boolean {
  return BACK_REFERENCE_SPECS.has(raw) || raw.startsWith('the ');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const COUNT_PATTERN = '(?:\\d+|up to \\d+)';
const ZONE_NAME_PATTERN = '(?:Extra Deck|hand|Deck|GY|banished|field)';
// A zone list shape ("Deck", "hand or Deck", "hand, Deck, or GY"); the
// pattern itself bounds the match, so it naturally stops before any trailing
// qualifier that isn't part of the zone list.
const ZONE_LIST_PATTERN = `${ZONE_NAME_PATTERN}(?:,\\s*${ZONE_NAME_PATTERN})*(?:,?\\s*(?:or|and)\\s*${ZONE_NAME_PATTERN})?`;

const SEARCH_PATTERN = new RegExp(
  `\\badd\\s+${COUNT_PATTERN}\\s+(.+?)\\s+from\\s+(?:your|their)\\s+(${ZONE_LIST_PATTERN})\\s+to\\s+(?:your|their)\\s+hand\\b`,
  'g',
);
const SUMMON_PATTERN = new RegExp(
  `\\bSpecial Summon\\s+${COUNT_PATTERN}\\s+(.+?)\\s+from\\s+(?:your|their)\\s+(${ZONE_LIST_PATTERN})`,
  'g',
);
const SET_PATTERN = new RegExp(
  `\\bSet\\s+${COUNT_PATTERN}\\s+(.+?)\\s+(?:directly\\s+)?from\\s+(?:your|their)\\s+(${ZONE_LIST_PATTERN})`,
  'g',
);

const ZONE_TOKEN_PATTERN = new RegExp(ZONE_NAME_PATTERN, 'g');

function extractZones(zoneListText: string): CardZone[] {
  const zones: CardZone[] = [];
  for (const match of zoneListText.matchAll(ZONE_TOKEN_PATTERN)) {
    const zone = match[0] as CardZone;
    if (!zones.includes(zone)) {
      zones.push(zone);
    }
  }
  return zones;
}

// Splits "1 X or 1 Y" (two independently-counted targets joined by "or")
// into separate spec fragments; a plain "A or B" alternative inside one spec
// (e.g. a race alternative) has no digit after "or" and is never split.
function splitCompoundSpecText(specText: string): string[] {
  return specText
    .split(new RegExp(`\\s+or\\s+(?=${COUNT_PATTERN}\\s)`))
    .map((fragment) =>
      fragment.replace(new RegExp(`^${COUNT_PATTERN}\\s+`), '').trim(),
    );
}

function kindFromNounWord(word: string): TargetSpec['kind'] {
  const entry = NOUN_WORDS.find(([noun]) => noun === word);
  return entry?.[1];
}

const RACE_ALTERNATION_PATTERN = new RegExp(
  `^(${MONSTER_RACES.map(escapeRegExp).join('|')})(?:\\s+or\\s+(${MONSTER_RACES.map(escapeRegExp).join('|')}))?`,
);

function matchRaces(rest: string): { races: string[]; length: number } | null {
  const match = rest.match(RACE_ALTERNATION_PATTERN);
  if (!match) {
    return null;
  }
  const races = [match[1], match[2]].filter(
    (race): race is string => race !== undefined,
  );
  return { races, length: match[0].length };
}

function matchFrameWord(rest: string): { word: string; length: number } | null {
  for (const word of FRAME_WORDS) {
    if (rest === word || rest.startsWith(`${word} `)) {
      return { word, length: word.length };
    }
  }
  return null;
}

/**
 * Parses one target spec fragment (already isolated from its count and its
 * "from your ..." clause) into structured fields. Grammar:
 * - a quoted string followed by a noun keyword (`monster`, `card`,
 *   `Spell/Trap`, ...) resolves to `archetype` + `kind`;
 * - a quoted string followed by nothing else (or by `,`/`or`) resolves to
 *   `name`;
 * - otherwise: an optional `Level`/`Rank` window, an optional attribute, an
 *   optional race (or race `A or B` alternative), optional frame words, then
 *   a noun keyword resolving `kind`.
 * A spec the grammar cannot place anything into keeps only `raw`; a trailing
 * qualifier after the noun keyword (`with 1500 or less ATK`, `except "X"`)
 * is never parsed further and stays in `raw` only.
 */
function parseTargetSpec(fragment: string): TargetSpec {
  const raw = fragment.trim();
  const spec: TargetSpec = { raw };

  const quotedMatch = raw.match(/^"([^"]+)"\s*(.*)$/);
  if (quotedMatch) {
    const quoted = quotedMatch[1] as string;
    let remainder = (quotedMatch[2] ?? '').trim();

    // A quoted archetype/name may be followed by frame words before its noun
    // keyword too (real wording, e.g. `"Nouvelles" Ritual Monster`,
    // `"Crystron" Tuner`), the same as the unquoted grammar below.
    const frames: string[] = [];
    let frameMatch = matchFrameWord(remainder);
    while (frameMatch) {
      frames.push(frameMatch.word);
      remainder = remainder.slice(frameMatch.length).trimStart();
      frameMatch = matchFrameWord(remainder);
    }

    const nounMatch = remainder.match(NOUN_PATTERN);
    if (nounMatch || frames.length > 0) {
      spec.archetype = quoted;
      if (frames.length > 0) {
        spec.frames = frames;
      }
      // Every frame word is monster-only vocabulary: when one was present
      // but no noun keyword followed it (e.g. `"Crystron" Tuner`), the kind
      // is still unambiguously `monster`.
      spec.kind = nounMatch
        ? kindFromNounWord(nounMatch[1] as string)
        : 'monster';
    } else if (remainder === '' || /^(,|or\b)/.test(remainder)) {
      spec.name = quoted;
    }
    return spec;
  }

  let rest = raw;

  const levelMatch = rest.match(
    /^(Level|Rank)\s+(\d+)(?:\s+or\s+(higher|lower))?\s*/,
  );
  if (levelMatch) {
    const n = Number(levelMatch[2]);
    const suffix = levelMatch[3];
    spec.level =
      suffix === 'higher'
        ? { min: n }
        : suffix === 'lower'
          ? { max: n }
          : { min: n, max: n };
    rest = rest.slice(levelMatch[0].length);
  }

  for (const attribute of CARD_ATTRIBUTES) {
    if (rest === attribute || rest.startsWith(`${attribute} `)) {
      spec.attribute = attribute;
      rest = rest.slice(attribute.length).trimStart();
      break;
    }
  }

  const raceMatch = matchRaces(rest);
  if (raceMatch) {
    spec.race = raceMatch.races;
    // A race is often followed by a literal "-Type" suffix in real PSCT text
    // (e.g. "Beast-Warrior-Type monster"); consume it too when present.
    const afterRace = rest.slice(raceMatch.length);
    const typeSuffixLength = afterRace.startsWith('-Type') ? '-Type'.length : 0;
    rest = rest.slice(raceMatch.length + typeSuffixLength).trimStart();
  }

  const frames: string[] = [];
  let frameMatch = matchFrameWord(rest);
  while (frameMatch) {
    frames.push(frameMatch.word);
    rest = rest.slice(frameMatch.length).trimStart();
    frameMatch = matchFrameWord(rest);
  }
  if (frames.length > 0) {
    spec.frames = frames;
  }

  const nounMatch = rest.match(NOUN_PATTERN);
  if (nounMatch) {
    spec.kind = kindFromNounWord(nounMatch[1] as string);
  } else if (frames.length > 0) {
    // Every frame word is monster-only vocabulary: a bare frame word with no
    // noun keyword after it (e.g. a lone "Tuner") still implies `monster`.
    spec.kind = 'monster';
  }

  return spec;
}

function collectMatches(
  sentence: string,
  pattern: RegExp,
  action: OutgoingAction,
): OutgoingEffect[] {
  const effects: OutgoingEffect[] = [];
  for (const match of sentence.matchAll(pattern)) {
    const specText = match[1] ?? '';
    const zonesText = match[2] ?? '';
    const from = extractZones(zonesText);

    for (const fragment of splitCompoundSpecText(specText)) {
      if (isBackReference(fragment)) {
        continue;
      }
      effects.push({
        action,
        from,
        spec: parseTargetSpec(fragment),
        sentence,
      });
    }
  }
  return effects;
}

/**
 * Parses `card`'s description for PSCT sentences that send another card to
 * the hand (`search`), the field via Special Summon (`summon`), or the
 * field face-down/up via Set (`set`). Each match becomes an `OutgoingEffect`
 * carrying its own sentence as evidence; a spec the grammar cannot resolve
 * still becomes an effect (with only `raw` set), so no effect is silently
 * dropped for being hard to parse — only true back-references are dropped.
 */
export function parseOutgoingEffects(card: Card): OutgoingEffect[] {
  const effects: OutgoingEffect[] = [];
  for (const sentence of splitSentences(card.description)) {
    effects.push(...collectMatches(sentence, SEARCH_PATTERN, 'search'));
    effects.push(...collectMatches(sentence, SUMMON_PATTERN, 'summon'));
    effects.push(...collectMatches(sentence, SET_PATTERN, 'set'));
  }
  return effects;
}

/**
 * Builds a high-recall candidate {@link SearchQuery} for `spec`. A `name`
 * spec returns `{}` (the caller resolves it via `findByName` instead); every
 * other field narrows the search as much as the SQL layer allows, always as
 * a superset — `matchesSpec` is what decides real precision.
 */
export function toSearchQuery(spec: TargetSpec): Partial<SearchQuery> {
  if (spec.name !== undefined) {
    return {};
  }

  const query: Partial<SearchQuery> = {};

  if (spec.archetype !== undefined) {
    query.archetype = spec.archetype;
  }
  if (spec.race !== undefined) {
    query.race = spec.race;
  }
  if (spec.level !== undefined) {
    query.level = spec.level;
  }

  if (spec.kind === 'monster') {
    query.attribute =
      spec.attribute !== undefined ? [spec.attribute] : [...CARD_ATTRIBUTES];
  } else if (spec.kind === 'spell') {
    query.type = ['Spell Card'];
  } else if (spec.kind === 'trap') {
    query.type = ['Trap Card'];
  } else if (spec.kind === 'spell/trap') {
    query.type = ['Spell Card', 'Trap Card'];
  }

  if (spec.frames !== undefined) {
    const frameTypes = new Set<string>();
    let mentionsTuner = false;
    for (const frame of spec.frames) {
      if (frame === 'Tuner') {
        mentionsTuner = true;
        continue;
      }
      for (const frameType of FRAME_TYPE_MAP[frame] ?? []) {
        frameTypes.add(frameType);
      }
    }
    if (frameTypes.size > 0) {
      query.frameType = [...frameTypes];
    }
    if (mentionsTuner) {
      query.text = 'Tuner';
    }
  }

  return query;
}

/**
 * Precision predicate: every field present on `spec` must hold for `card`.
 * `kind: 'card'` alone imposes no constraint (matches anything); `name` and
 * `archetype` are exact matches; `race` matches any listed alternative;
 * `level` is an inclusive window on `card.level`; every frame word in
 * `spec.frames` must appear in `card.typeline`.
 */
export function matchesSpec(card: Card, spec: TargetSpec): boolean {
  if (spec.name !== undefined && card.name !== spec.name) {
    return false;
  }
  if (spec.archetype !== undefined && card.archetype !== spec.archetype) {
    return false;
  }

  if (spec.kind === 'monster' && card.attribute === null) {
    return false;
  }
  if (spec.kind === 'spell' && card.type !== 'Spell Card') {
    return false;
  }
  if (spec.kind === 'trap' && card.type !== 'Trap Card') {
    return false;
  }
  if (
    spec.kind === 'spell/trap' &&
    card.type !== 'Spell Card' &&
    card.type !== 'Trap Card'
  ) {
    return false;
  }

  if (spec.attribute !== undefined && card.attribute !== spec.attribute) {
    return false;
  }
  if (spec.race !== undefined && !spec.race.includes(card.race)) {
    return false;
  }

  if (spec.level !== undefined) {
    if (card.level === null) {
      return false;
    }
    if (spec.level.min !== undefined && card.level < spec.level.min) {
      return false;
    }
    if (spec.level.max !== undefined && card.level > spec.level.max) {
      return false;
    }
  }

  if (spec.frames !== undefined) {
    for (const frame of spec.frames) {
      if (!card.typeline.includes(frame)) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Whether `spec` carries at least one field a search can actually narrow by
 * (beyond `raw`). `kind` alone — `monster`, `spell`, `trap`, `spell/trap`, or
 * `card` — is never enough by itself: for `kind: 'card'` `toSearchQuery`
 * already returns `{}` and `matchesSpec` accepts anything, but the other
 * kinds are just as unconstrained on their own (`Spell/Trap` alone still
 * matches every Spell and every Trap in the catalog; `monster` alone still
 * matches every monster). Only `name`/`archetype`/`attribute`/`race`/`level`/
 * `frames` narrow anything, so `kind` never counts by itself — callers that
 * need to report unparsed specs (e.g. `FindInteractions`) use this to decide
 * whether an effect is usable or belongs in an `unresolved` list.
 */
export function hasStructuredField(spec: TargetSpec): boolean {
  return (
    spec.name !== undefined ||
    spec.archetype !== undefined ||
    spec.attribute !== undefined ||
    spec.race !== undefined ||
    spec.level !== undefined ||
    spec.frames !== undefined
  );
}
