import type { Command } from 'commander';
import type { SearchCards } from '../../../application/use-cases/search-cards.js';
import type { Card } from '../../../domain/card.js';
import type { SearchQuery } from '../../../domain/search-query.js';
import {
  addFilterOptions,
  buildFilterQuery,
  type FilterCommandOptions,
} from '../filter-options.js';
import { phraseArgument } from '../phrase-argument.js';

interface SearchCommandOptions extends FilterCommandOptions {
  name?: string;
  limit?: string;
  offset?: string;
  json?: boolean;
}

function writeOut(program: Command, text: string): void {
  program.configureOutput().writeOut?.(text);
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
    ...buildFilterQuery(options),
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

  return query;
}

export function registerSearchCommand(
  program: Command,
  searchCards: SearchCards,
): void {
  const command = program
    .command('search [terms...]')
    .description('Search the local card catalog by text and structured filters')
    .option('--name <text>', 'restrict full-text matching to the name column');

  addFilterOptions(command)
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
