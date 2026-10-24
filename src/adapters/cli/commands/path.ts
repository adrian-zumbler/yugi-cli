import type { Command } from 'commander';
import type {
  CardPath,
  FindPaths,
} from '../../../application/use-cases/find-paths.js';

interface PathCommandOptions {
  maxSteps?: string;
  minConfidence?: string;
  limit?: string;
  format?: string;
  via?: string[];
  json?: boolean;
}

const NUMERIC_IDENTIFIER = /^\d+$/;

function toCardRef(identifier: string): { id: number } | { name: string } {
  return NUMERIC_IDENTIFIER.test(identifier)
    ? { id: Number(identifier) }
    : { name: identifier };
}

function writeOut(program: Command, text: string): void {
  program.configureOutput().writeOut?.(text);
}

function formatPath(path: CardPath, index: number): string {
  const lines = [
    `#${index + 1} score ${path.score.toFixed(3)} (${path.steps.length} ${path.steps.length === 1 ? 'step' : 'steps'})`,
  ];
  path.steps.forEach((step, i) => {
    const materials =
      step.materials === undefined
        ? ''
        : ` [materials: ${step.materials.map((m) => m.name).join(' + ')}]`;
    lines.push(
      `  ${i + 1}. ${step.from.name} --(${step.kind} ${step.confidence})--> ${step.to.name}: "${step.evidence}"${materials}`,
    );
  });
  return lines.join('\n');
}

export function registerPathCommand(
  program: Command,
  findPaths: FindPaths,
): void {
  program
    .command('path <from> <to>')
    .description(
      'Find candidate card-to-card lines over the card graph, ranked by confidence',
    )
    .option('--max-steps <n>', 'maximum edges per path, 1..6 (default 4)')
    .option(
      '--min-confidence <x>',
      'drop steps below this confidence, 0..1 (default 0.5)',
    )
    .option('--limit <n>', 'maximum paths to return, 1..50 (default 10)')
    .option(
      '--format <name>',
      'keep every card on a path legal in this format, e.g. "tcg" (a Forbidden card is never used)',
    )
    .option(
      '--via <card>',
      'waypoint card (name or id) the path must pass through, in order; repeatable',
      (value: string, previous: string[] = []) => [...previous, value],
    )
    .option('--json', 'print the result as JSON')
    .action(async (from: string, to: string, options: PathCommandOptions) => {
      try {
        const result = await findPaths.execute({
          from: toCardRef(from),
          to: toCardRef(to),
          ...(options.maxSteps !== undefined
            ? { maxSteps: Number(options.maxSteps) }
            : {}),
          ...(options.minConfidence !== undefined
            ? { minConfidence: Number(options.minConfidence) }
            : {}),
          ...(options.limit !== undefined
            ? { limit: Number(options.limit) }
            : {}),
          ...(options.format !== undefined ? { format: options.format } : {}),
          ...(options.via !== undefined
            ? { via: options.via.map(toCardRef) }
            : {}),
        });

        if (options.json) {
          writeOut(program, `${JSON.stringify(result)}\n`);
          return;
        }

        const lines = [
          `Paths from ${result.from.name} (${result.from.id}) to ${result.to.name} (${result.to.id}): ${result.paths.length} found`,
          '',
        ];
        result.paths.forEach((path, i) => {
          lines.push(formatPath(path, i), '');
        });
        if (result.truncated) {
          lines.push(
            'truncated: the search hit a bound, so better paths may exist',
            '',
          );
        }
        writeOut(program, lines.join('\n'));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        program.error(message, { exitCode: 1 });
      }
    });
}
