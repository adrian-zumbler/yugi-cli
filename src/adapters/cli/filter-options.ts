import type { Command } from 'commander';
import type { SearchQuery } from '../../domain/search-query.js';
import { parseRange } from './parse-range.js';

/**
 * The structured filter options shared by `search` and `question`: type,
 * frame, race, attribute, archetype, the numeric ranges, format, banlist,
 * hasEffect, and genericMaterial. Text-matching options (`--name`, positional terms) and
 * pagination (`--limit`/`--offset`) are command-specific and stay out of
 * this shared surface.
 */
export interface FilterCommandOptions {
  type: string[];
  frame: string[];
  race: string[];
  attribute: string[];
  archetype?: string;
  level?: string;
  atk?: string;
  def?: string;
  link?: string;
  scale?: string;
  format?: string;
  banTcg?: string;
  banOcg?: string;
  effect?: boolean;
  genericMaterial?: boolean;
}

function collect(value: string, previous: string[]): string[] {
  return [...previous, value];
}

/** Registers the shared structured filter options on `command`. */
export function addFilterOptions(command: Command): Command {
  return command
    .option(
      '--type <type>',
      'filter by exact Card.type, e.g. "Spell Card" (repeatable)',
      collect,
      [],
    )
    .option(
      '--frame <frameType>',
      'filter by exact Card.frameType, e.g. "effect" (repeatable)',
      collect,
      [],
    )
    .option(
      '--race <race>',
      'filter by exact Card.race, e.g. "Ritual" (repeatable)',
      collect,
      [],
    )
    .option(
      '--attribute <attribute>',
      'filter by exact Card.attribute, e.g. "DARK" (repeatable)',
      collect,
      [],
    )
    .option('--archetype <name>', 'filter by exact archetype, case-insensitive')
    .option('--level <range>', 'level range: n, min-max, min-, or -max')
    .option('--atk <range>', 'ATK range')
    .option('--def <range>', 'DEF range')
    .option('--link <range>', 'Link value range')
    .option('--scale <range>', 'Pendulum Scale range')
    .option('--format <name>', 'filter by play format, e.g. "Master Duel"')
    .option('--ban-tcg <status>', 'filter by exact TCG banlist status')
    .option('--ban-ocg <status>', 'filter by exact OCG banlist status')
    .option('--effect', 'only cards that have an effect')
    .option('--no-effect', 'only cards that do not have an effect')
    .option(
      '--generic-material',
      'only Extra Deck monsters whose materials constrain only counts, Level/Rank, and Tuner/non-Tuner',
    )
    .option(
      '--no-generic-material',
      'exclude Extra Deck monsters with generic materials',
    );
}

/** Builds the structured-filter part of a {@link SearchQuery} from parsed options. */
export function buildFilterQuery(
  options: FilterCommandOptions,
): Partial<SearchQuery> {
  const query: Partial<SearchQuery> = {};

  if (options.type.length > 0) {
    query.type = options.type;
  }
  if (options.frame.length > 0) {
    query.frameType = options.frame;
  }
  if (options.race.length > 0) {
    query.race = options.race;
  }
  if (options.attribute.length > 0) {
    query.attribute = options.attribute;
  }
  if (options.archetype !== undefined) {
    query.archetype = options.archetype;
  }
  if (options.level !== undefined) {
    query.level = parseRange(options.level);
  }
  if (options.atk !== undefined) {
    query.atk = parseRange(options.atk);
  }
  if (options.def !== undefined) {
    query.def = parseRange(options.def);
  }
  if (options.link !== undefined) {
    query.linkValue = parseRange(options.link);
  }
  if (options.scale !== undefined) {
    query.pendulumScale = parseRange(options.scale);
  }
  if (options.format !== undefined) {
    query.format = options.format;
  }
  if (options.banTcg !== undefined) {
    query.banTcg = options.banTcg;
  }
  if (options.banOcg !== undefined) {
    query.banOcg = options.banOcg;
  }
  if (options.effect !== undefined) {
    query.hasEffect = options.effect;
  }
  if (options.genericMaterial !== undefined) {
    query.genericMaterial = options.genericMaterial;
  }

  return query;
}
