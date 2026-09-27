import type { Command } from 'commander';
import type { GetCatalogStatus } from '../../../application/use-cases/get-catalog-status.js';

interface StatusCommandOptions {
  json?: boolean;
}

function writeOut(program: Command, text: string): void {
  program.configureOutput().writeOut?.(text);
}

export function registerStatusCommand(
  program: Command,
  getCatalogStatus: GetCatalogStatus,
): void {
  program
    .command('status')
    .description('Report the remote card catalog version')
    .option('--json', 'print the result as JSON')
    .action(async (options: StatusCommandOptions) => {
      try {
        const result = await getCatalogStatus.execute();

        if (options.json) {
          writeOut(program, `${JSON.stringify(result)}\n`);
          return;
        }

        writeOut(
          program,
          `remote: ${result.remote.version} (${result.remote.updatedAt})\n`,
        );
        writeOut(
          program,
          result.local
            ? `local: ${result.local.version.version} (${result.local.version.updatedAt}), ${result.local.cardCount} cards\n`
            : 'local: not synced\n',
        );
        writeOut(program, `state: ${result.state}\n`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        program.error(message, { exitCode: 1 });
      }
    });
}
