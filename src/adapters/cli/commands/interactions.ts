import type { Command } from 'commander';
import type {
  FindInteractions,
  InteractionGroupResult,
  InteractionHit,
} from '../../../application/use-cases/find-interactions.js';
import type { Card } from '../../../domain/card.js';
import {
  addFilterOptions,
  buildFilterQuery,
  type FilterCommandOptions,
} from '../filter-options.js';

interface InteractionsCommandOptions extends FilterCommandOptions {
  limit?: string;
  json?: boolean;
}

const NUMERIC_IDENTIFIER = /^\d+$/;

function writeOut(program: Command, text: string): void {
  program.configureOutput().writeOut?.(text);
}

function formatHitLine(card: Card): string {
  const segments = [card.type, card.race];

  if (card.attribute !== null) {
    segments.push(card.attribute);
  }
  if (card.level !== null) {
    segments.push(`Level ${card.level}`);
  }

  return `${card.name} (${card.id}) · ${segments.join(' · ')}`;
}

function formatHit(hit: InteractionHit): string {
  return `${formatHitLine(hit.card)}\n  evidence: ${hit.evidence.sentence}`;
}

function formatGroup(group: InteractionGroupResult): string {
  const lines: string[] = [
    `== ${group.group} (${group.hits.length}/${group.total}) ==`,
  ];

  if (group.truncated) {
    lines.push(
      '  truncated: totals are a lower bound (500-candidate pool reached)',
    );
  }

  if (group.hits.length === 0) {
    lines.push('(none)');
  } else {
    for (const hit of group.hits) {
      lines.push(formatHit(hit));
    }
  }

  if (group.unresolved.length > 0) {
    lines.push(`  unresolved: ${group.unresolved.join('; ')}`);
  }

  return lines.join('\n');
}

export function registerInteractionsCommand(
  program: Command,
  findInteractions: FindInteractions,
): void {
  const command = program
    .command('interactions <identifier>')
    .description(
      'Find cards that interact with one card (by name/archetype mention or shared properties), with evidence',
    );

  addFilterOptions(command)
    .option('--limit <n>', 'hits per group, 1..200 (default 20)')
    .option('--json', 'print the result as JSON')
    .action(async (identifier: string, options: InteractionsCommandOptions) => {
      try {
        const result = await findInteractions.execute({
          ...(NUMERIC_IDENTIFIER.test(identifier)
            ? { id: Number(identifier) }
            : { name: identifier }),
          ...(options.limit !== undefined
            ? { limit: Number(options.limit) }
            : {}),
          filters: buildFilterQuery(options),
        });

        if (options.json) {
          writeOut(program, `${JSON.stringify(result)}\n`);
          return;
        }

        const lines: string[] = [
          `Interactions for ${result.card.name} (${result.card.id})`,
          '',
        ];
        for (const group of result.groups) {
          lines.push(formatGroup(group), '');
        }

        writeOut(program, lines.join('\n'));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        program.error(message, { exitCode: 1 });
      }
    });
}
