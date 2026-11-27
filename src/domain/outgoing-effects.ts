import { CARD_ATTRIBUTES, type Card } from './card.js';
import { splitSentences } from './interaction-evidence.js';
import type { NumericRange, SearchQuery } from './search-query.js';

/**
 * What a parsed sentence does with its target: fetch it to hand, put it on
 * the field via Special Summon, or place it face-down/up via Set — or, for a
 * requirement spec (`parseRequirements`, `requirement-specs.ts`), what it
 * demands the source card have: `material` (an Extra Deck material line or an
 * in-text material/cost clause) or `condition` (a "you control" clause). A
 * requirement effect always has `from: []` (it names no zone). `send` (a
 * card sent from the Deck or Extra Deck to the GY) comes only from
 * `parseSendEffects`, never from `parseOutgoingEffects`.
 */
export type OutgoingAction =
  | 'search'
  | 'summon'
  | 'set'
  | 'send'
  | 'material'
  | 'condition';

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
  /** `['DARK']`, or alternatives `['LIGHT', 'DARK']`. */
  attribute?: string[];
  /** `['Spellcaster']`, or alternatives `['Spellcaster', 'Dragon']`. */
  race?: string[];
  level?: NumericRange;
  /** Typeline words: Fusion, Synchro, Xyz, Link, Ritual, Pendulum, Tuner, Normal, Effect. */
  frames?: string[];
  /** The exact quoted card name a matching candidate's own text must quote, e.g. `Dark Magician`. */
  mentions?: string;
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

/**
 * Turns a phrase into a safe FTS query fragment: a phrase containing
 * whitespace is wrapped in double quotes (with any inner double quotes
 * stripped first, since FTS5 phrases cannot escape them). A single word is
 * returned unquoted. Shared by `toSearchQuery` (a `mentions` spec's quoted
 * name candidate phrase) and `find-interactions.ts` (every derived
 * `InteractionQuery` phrase), so both build FTS text the exact same way.
 */
export function quotePhrase(phrase: string): string {
  if (!/\s/.test(phrase)) {
    return phrase;
  }
  return `"${phrase.replace(/"/g, '')}"`;
}

const COUNT_PATTERN = '(?:\\d+|up to \\d+)';
const ZONE_NAME_PATTERN = '(?:Extra Deck|hand|Deck|GY|banished|field)';
// A zone list shape ("Deck", "hand or Deck", "hand, Deck, or GY"); the
// pattern itself bounds the match, so it naturally stops before any trailing
// qualifier that isn't part of the zone list.
const ZONE_LIST_PATTERN = `${ZONE_NAME_PATTERN}(?:,\\s*${ZONE_NAME_PATTERN})*(?:,?\\s*(?:or|and)\\s*${ZONE_NAME_PATTERN})?`;

// A trailing dependent clause after "to your hand" that quotes a card name
// the target must itself mention (real wording, e.g. Magician's Rod: "...to
// your hand, that specifically lists the card "Dark Magician" in its
// text."). Captured separately since it falls outside the "from your <zone>
// to your hand" span the base pattern otherwise isolates as the spec text.
const TRAILING_MENTIONS_CLAUSE_PATTERN =
  '(,?\\s*that\\s+(?:specifically\\s+)?(?:lists|mentions|list|mention)\\s+(?:the card\\s+)?"[^"]+"(?:\\s+in its text)?)';

const SEARCH_PATTERN = new RegExp(
  `\\b[Aa]dd\\s+${COUNT_PATTERN}\\s+(.+?)\\s+from\\s+(?:your|their)\\s+(${ZONE_LIST_PATTERN})\\s+to\\s+(?:your|their)\\s+hand\\b(?:${TRAILING_MENTIONS_CLAUSE_PATTERN})?`,
  'g',
);
// `Special Summon` plus the four Extra Deck summon verbs and `Ritual Summon`:
// each puts the quoted target on the field the same way for graph purposes.
const SUMMON_VERB_PATTERN = '(?:Special|Fusion|Synchro|Xyz|Link|Ritual) Summon';
const SUMMON_PATTERN = new RegExp(
  `\\b${SUMMON_VERB_PATTERN}\\s+${COUNT_PATTERN}\\s+(.+?)\\s+from\\s+(?:your|their)\\s+(${ZONE_LIST_PATTERN})`,
  'g',
);
// `send 1 "Fiendsmith" card from your Deck to the GY`: a tutor to the GY.
const SEND_PATTERN = new RegExp(
  `\\b[Ss]end\\s+${COUNT_PATTERN}\\s+(.+?)\\s+from\\s+(?:your|their)\\s+(${ZONE_LIST_PATTERN})\\s+to\\s+the\\s+(?:GY|Graveyard)\\b`,
  'g',
);
const SET_PATTERN = new RegExp(
  `\\bSet\\s+${COUNT_PATTERN}\\s+(.+?)\\s+(?:directly\\s+)?from\\s+(?:your|their)\\s+(${ZONE_LIST_PATTERN})`,
  'g',
);

// A trailing "as material" after the spec text, before the zone ("Fusion
// Summon 1 Fusion Monster that mentions "X" as material from your Extra
// Deck"); it describes how the summon is done, never the target itself.
const TRAILING_AS_MATERIAL_PATTERN =
  /\s+as\s+(?:(?:Fusion|Synchro|Xyz|Link)\s+)?[Mm]aterial$/;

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

/**
 * Matches one item of a word alternation at the start of `text`: `word`
 * itself, or (when `allowTypeSuffix`) `word-Type` — real PSCT text sometimes
 * suffixes a race with `-Type` (e.g. `Spellcaster-Type`), never an
 * attribute. Bounded by a following space, comma, or end of string so a word
 * is never matched as a prefix of a longer one.
 */
function matchOneListItem(
  text: string,
  words: readonly string[],
  allowTypeSuffix: boolean,
): { word: string; length: number } | null {
  for (const word of words) {
    if (allowTypeSuffix) {
      const withType = `${word}-Type`;
      if (
        text === withType ||
        text.startsWith(`${withType} `) ||
        text.startsWith(`${withType},`)
      ) {
        return { word, length: withType.length };
      }
    }
    if (
      text === word ||
      text.startsWith(`${word} `) ||
      text.startsWith(`${word},`)
    ) {
      return { word, length: word.length };
    }
  }
  return null;
}

/**
 * Matches a word alternation at the start of `text` against `words`: a
 * single value, a two-way `A or B`, or a comma list `A, B, or C` / `A, B or
 * C` (Oxford comma optional). Used for both `attribute` (`CARD_ATTRIBUTES`,
 * never a `-Type` suffix) and `race` (`MONSTER_RACES`, `-Type` suffix
 * allowed on any item) alternations in {@link parseTargetSpec}.
 */
function matchWordAlternation(
  text: string,
  words: readonly string[],
  allowTypeSuffix: boolean,
): { values: string[]; length: number } | null {
  const first = matchOneListItem(text, words, allowTypeSuffix);
  if (!first) {
    return null;
  }

  const values = [first.word];
  let pos = first.length;

  for (;;) {
    const remaining = text.slice(pos);
    const commaOrSeparator = remaining.match(/^,\s*or\s+/);
    const orSeparator = !commaOrSeparator && remaining.match(/^\s+or\s+/);
    const commaSeparator =
      !commaOrSeparator && !orSeparator ? remaining.match(/^,\s*/) : null;
    const separator = commaOrSeparator ?? orSeparator ?? commaSeparator;
    if (!separator) {
      break;
    }

    const afterSeparator = remaining.slice(separator[0].length);
    const next = matchOneListItem(afterSeparator, words, allowTypeSuffix);
    if (!next) {
      break;
    }

    values.push(next.word);
    pos += separator[0].length + next.length;

    if (commaOrSeparator || orSeparator) {
      break;
    }
  }

  return { values, length: pos };
}

// A trailing qualifier that quotes a card name the target must itself
// mention, e.g. "that mentions \"Dark Magician\"" or "that specifically
// lists the card \"Dark Magician\" in its text" — matched right after a
// kind's noun keyword, in either order of these two clauses.
const MENTIONS_QUOTED_PATTERN =
  /^\s*that\s+(?:specifically\s+)?(?:lists|mentions|list|mention)\s+(?:the card\s+)?"([^"]+)"(?:\s+in its text)?/;

// The back-reference form of the same clause ("card that mentions it"): "it"
// refers to a previously-resolved quoted name in the same compound spec, so
// this is only ever resolved by the caller (`collectMatches`), never here.
const MENTIONS_IT_PATTERN = /\bthat\s+(?:mentions|mention)\s+it\b/;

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
 * is never parsed further and stays in `raw` only. Exported so
 * `requirement-specs.ts` reuses the exact same grammar for a material-line or
 * condition-clause fragment, instead of duplicating it.
 */
export function parseTargetSpec(fragment: string): TargetSpec {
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

    // A quoted archetype may follow the Level window (`Level 5 "Madolche"
    // monsters`), before any Attribute/Race/frame words.
    const archetypeMatch = rest.match(/^"([^"]+)"\s*/);
    if (archetypeMatch) {
      spec.archetype = archetypeMatch[1];
      rest = rest.slice(archetypeMatch[0].length);
    }
  }

  const attributeMatch = matchWordAlternation(rest, CARD_ATTRIBUTES, false);
  if (attributeMatch) {
    spec.attribute = attributeMatch.values;
    rest = rest.slice(attributeMatch.length).trimStart();
  }

  const raceMatch = matchWordAlternation(rest, MONSTER_RACES, true);
  if (raceMatch) {
    spec.race = raceMatch.values;
    rest = rest.slice(raceMatch.length).trimStart();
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
    const afterNoun = rest.slice(nounMatch[0].length);
    const mentionsMatch = afterNoun.match(MENTIONS_QUOTED_PATTERN);
    if (mentionsMatch) {
      spec.mentions = mentionsMatch[1];
    }
  } else if (frames.length > 0 && rest === '') {
    // Every frame word is monster-only vocabulary: a bare frame word with no
    // noun keyword after it (e.g. a lone "Tuner") still implies `monster`,
    // but only when nothing but the frame word(s) was there at all — the
    // noun-reached rule below still applies when frames were consumed but
    // unrecognized text remains after them.
    spec.kind = 'monster';
  } else if (rest !== '') {
    // Noun-reached rule: the grammar never consumed through to a noun
    // keyword (`monster(s)`, `card(s)`, `Spell`, `Trap`, `Spell/Trap`, ...)
    // or a bare, fully-consumed frame word, so whatever was parsed so far
    // (level/attribute/race/frames) cannot be trusted as a complete, precise
    // spec — e.g. "DARK Dragon that was Special Summoned" never reaches a
    // noun after consuming "DARK Dragon", leaving "that was Special
    // Summoned" unrecognized. Fail closed to `{ raw }` only (unresolved)
    // rather than report a partially-parsed, potentially wrong spec.
    return { raw };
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
    // Only SEARCH_PATTERN carries this optional trailing group; `undefined`
    // for SUMMON_PATTERN/SET_PATTERN matches.
    const trailingClause = match[3];
    const from = extractZones(zonesText);
    const fragments = splitCompoundSpecText(specText);

    // Tracks the most recent fragment resolved to an exact quoted name, so a
    // later "X that mentions it" fragment in the same compound spec can
    // resolve its back-reference to that name (real wording, e.g. Dark
    // Magician of Destruction's `"Dark Magician" or 1 card that mentions it`).
    let previousQuotedName: string | undefined;

    fragments.forEach((fragment, index) => {
      if (isBackReference(fragment)) {
        return;
      }
      const isLast = index === fragments.length - 1;
      const fragmentText =
        isLast && trailingClause !== undefined
          ? `${fragment} ${trailingClause.replace(/^,?\s*/, '')}`
          : fragment;
      const spec = parseTargetSpec(
        fragmentText.replace(TRAILING_AS_MATERIAL_PATTERN, ''),
      );

      if (
        spec.mentions === undefined &&
        previousQuotedName !== undefined &&
        MENTIONS_IT_PATTERN.test(fragment)
      ) {
        spec.mentions = previousQuotedName;
      }
      if (spec.name !== undefined) {
        previousQuotedName = spec.name;
      }

      effects.push({ action, from, spec, sentence });
    });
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
 * Parses `card`'s description for sentences that send another card from the
 * Deck or Extra Deck to the GY (`send 1 "Fiendsmith" card from your Deck to
 * the GY`, Lacrima the Crimson Tears), each as a `send` effect. A send from
 * only the hand or the field is a cost, not a way to reach a chosen card, so
 * it is not returned. Kept apart from {@link parseOutgoingEffects} so the
 * callers that group effects by search/summon/set are unaffected.
 */
export function parseSendEffects(card: Card): OutgoingEffect[] {
  return splitSentences(card.description)
    .flatMap((sentence) => collectMatches(sentence, SEND_PATTERN, 'send'))
    .filter((effect) =>
      effect.from.some((zone) => zone === 'Deck' || zone === 'Extra Deck'),
    );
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

  if (spec.mentions !== undefined) {
    query.text = quotePhrase(spec.mentions);
  }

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
    query.attribute = spec.attribute ?? [...CARD_ATTRIBUTES];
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

  if (
    spec.attribute !== undefined &&
    (card.attribute === null || !spec.attribute.includes(card.attribute))
  ) {
    return false;
  }
  if (spec.race !== undefined && !spec.race.includes(card.race)) {
    return false;
  }
  if (
    spec.mentions !== undefined &&
    !card.description.includes(`"${spec.mentions}"`)
  ) {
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
    spec.frames !== undefined ||
    spec.mentions !== undefined
  );
}

const EXTRA_DECK_TYPELINE_WORDS = ['Fusion', 'Synchro', 'Xyz', 'Link'] as const;

/**
 * Zone-precision predicate shared by `extractEdges` and `FindInteractions`:
 * a `search`/`summon`/`set` effect whose source zones are non-empty and only
 * `hand` and/or `Deck` can never produce a Fusion/Synchro/Xyz/Link monster,
 * since those live in the Extra Deck (`add 1 ... monster from your Deck`
 * cannot reach a Synchro). Any other zone (`GY`, `banished`, `field`,
 * `Extra Deck`) keeps matching them, and so does an effect with no zone
 * (requirements). Pendulum Extra Deck cases are out of scope. Complements
 * {@link matchesSpec}, which only checks the spec's own fields.
 */
export function effectAllowsCard(effect: OutgoingEffect, card: Card): boolean {
  const onlyMainDeckZones =
    effect.from.length > 0 &&
    effect.from.every((zone) => zone === 'hand' || zone === 'Deck');
  if (!onlyMainDeckZones) {
    return true;
  }
  return !EXTRA_DECK_TYPELINE_WORDS.some((word) =>
    card.typeline.includes(word),
  );
}
