import type { Command } from 'commander';
import type {
  AskedCard,
  AskQuestion,
} from '../../../application/use-cases/ask-question.js';
import {
  addFilterOptions,
  buildFilterQuery,
  type FilterCommandOptions,
} from '../filter-options.js';

interface QuestionCommandOptions extends FilterCommandOptions {
  limit?: string;
  json?: boolean;
}

function writeOut(program: Command, text: string): void {
  program.configureOutput().writeOut?.(text);
}

function formatRank(rank: number | null): string {
  return rank === null ? '-' : String(rank);
}

function formatAskedCardLine(index: number, entry: AskedCard): string {
  const { card } = entry;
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

  const typeLine = segments.join(' · ');
  const score = entry.score.toFixed(4);

  return `${index}. ${card.id}  ${card.name} — ${typeLine}  (score ${score}, vector #${formatRank(entry.vectorRank)}, text #${formatRank(entry.textRank)})\n`;
}

export function registerQuestionCommand(
  program: Command,
  askQuestion: AskQuestion,
): void {
  const command = program
    .command('question <text>')
    .description(
      'Answer a natural-language question about the local catalog with hybrid (vector + text) retrieval',
    );

  addFilterOptions(command)
    .option('--limit <n>', 'result count, 1..50 (default 10)')
    .option('--json', 'print the result as JSON')
    .action(async (text: string, options: QuestionCommandOptions) => {
      try {
        const result = await askQuestion.execute({
          question: text,
          ...(options.limit !== undefined
            ? { limit: Number(options.limit) }
            : {}),
          filters: buildFilterQuery(options),
        });

        if (options.json) {
          writeOut(program, `${JSON.stringify(result)}\n`);
          return;
        }

        if (result.cards.length === 0) {
          writeOut(program, 'No cards match.\n');
          return;
        }

        result.cards.forEach((entry, index) => {
          writeOut(program, formatAskedCardLine(index + 1, entry));
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        program.error(message, { exitCode: 1 });
      }
    });
}
