import type { Command } from 'commander';
import type { SearchCards } from '../../../application/use-cases/search-cards.js';
import type { Card } from '../../../domain/card.js';
import type { SearchQuery } from '../../../domain/search-query.js';
import { parseRange } from '../parse-range.js';
import { phraseArgument } from '../phrase-argument.js';

interface SearchCommandOptions {
  name?: string;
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
  limit?: string;
  offset?: string;
  json?: boolean;
}

function writeOut(program: Command, text: string): void {
  program.configureOutput().writeOut?.(text);
}

function collect(value: string, previous: string[]): string[] {
  return [...previous, value];
}

function formatCardLine(card: Card): string {
  const segments = [card.type, card.race];

  if (card.attribute !== null) {
    segments.push(card.attribute);
  }
  if (card.level !== null) {
    segments.push(`Level ${card.level}`);
  }
  if (card.linkValue !== null) {
    segments.push(`LINK-${card.linkValue}`);
  }
  if (card.pendulumScale !== null) {
    segments.push(`Scale ${card.pendulumScale}`);
  }
  if (card.atk !== null) {
    segments.push(
      card.def !== null
        ? `ATK ${card.atk} / DEF ${card.def}`
        : `ATK ${card.atk}`,
    );
  }

  return `${card.id}  ${card.name} — ${segments.join(' · ')}\n`;
}

function buildQuery(
  terms: string[],
  options: SearchCommandOptions,
): Partial<SearchQuery> {
  const query: Partial<SearchQuery> = {
    limit: options.limit !== undefined ? Number(options.limit) : 20,
    offset: options.offset !== undefined ? Number(options.offset) : 0,
  };

  const text = terms.map(phraseArgument).join(' ').trim();
  if (text.length > 0) {
    query.text = text;
  }
  if (options.name !== undefined) {
    query.name = phraseArgument(options.name);
  }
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

  return query;
}

export function registerSearchCommand(
  program: Command,
  searchCards: SearchCards,
): void {
  program
    .command('search [terms...]')
    .description('Search the local card catalog by text and structured filters')
    .option('--name <text>', 'restrict full-text matching to the name column')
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
    .option('--limit <n>', 'page size, 1..200 (default 20)')
    .option('--offset <n>', 'zero-based row offset (default 0)')
    .option('--json', 'print the result as JSON')
    .action(async (terms: string[], options: SearchCommandOptions) => {
      try {
        const query = buildQuery(terms, options);
        const result = await searchCards.execute(query);

        if (options.json) {
          writeOut(
            program,
            `${JSON.stringify({
              total: result.total,
              offset: query.offset,
              count: result.cards.length,
              cards: result.cards,
            })}\n`,
          );
          return;
        }

        if (result.cards.length === 0) {
          writeOut(program, 'No cards match.\n');
          return;
        }

        for (const card of result.cards) {
          writeOut(program, formatCardLine(card));
        }

        const offset = query.offset ?? 0;
        writeOut(
          program,
          `Showing ${offset + 1}-${offset + result.cards.length} of ${result.total}\n`,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        program.error(message, { exitCode: 1 });
      }
    });
}
