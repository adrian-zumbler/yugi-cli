import type { Command } from 'commander';
import type { IndexCatalog } from '../../../application/use-cases/index-catalog.js';
import { shortModelId } from '../short-model-id.js';

interface IndexCommandOptions {
  force?: boolean;
  json?: boolean;
}

function writeOut(program: Command, text: string): void {
  program.configureOutput().writeOut?.(text);
}

function writeErr(program: Command, text: string): void {
  program.configureOutput().writeErr?.(text);
}

function formatDuration(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(1)}s`;
}

export function registerIndexCommand(
  program: Command,
  indexCatalog: IndexCatalog,
): void {
  program
    .command('index')
    .description(
      'Embed the local card catalog and store it in the vector index',
    )
    .option('--force', 'rebuild even if the vector index is already up to date')
    .option('--json', 'print the result as JSON')
    .action(async (options: IndexCommandOptions) => {
      try {
        if (!options.json) {
          writeErr(program, 'Loading model...\n');
        }

        let lastReportedTenth = -1;
        const result = await indexCatalog.execute({
          force: options.force,
          onProgress: options.json
            ? undefined
            : (done, total) => {
                const tenth = total > 0 ? Math.floor((done * 10) / total) : 10;
                if (tenth !== lastReportedTenth || done === total) {
                  lastReportedTenth = tenth;
                  writeErr(program, `Embedding ${done}/${total} cards...\n`);
                }
              },
        });

        if (options.json) {
          writeOut(program, `${JSON.stringify(result)}\n`);
          return;
        }

        if (result.status === 'indexed') {
          writeOut(
            program,
            `Indexed ${result.cardCount} cards with ${shortModelId(result.modelId)} (${result.dimensions} dims) in ${formatDuration(result.durationMs)}\n`,
          );
        } else {
          writeOut(
            program,
            `Vector index already up to date (${result.cardCount} cards, ${shortModelId(result.modelId)}). Use --force to rebuild.\n`,
          );
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        program.error(message, { exitCode: 1 });
      }
    });
}
