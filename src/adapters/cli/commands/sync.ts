import type { Command } from 'commander';
import type {
  SyncCatalog,
  SyncProgressStage,
} from '../../../application/use-cases/sync-catalog.js';
import type { CatalogVersion } from '../../../domain/catalog-version.js';

interface SyncCommandOptions {
  force?: boolean;
  json?: boolean;
}

function writeOut(program: Command, text: string): void {
  program.configureOutput().writeOut?.(text);
}

function writeErr(program: Command, text: string): void {
  program.configureOutput().writeErr?.(text);
}

function progressMessage(
  stage: SyncProgressStage,
  version: CatalogVersion | undefined,
): string {
  switch (stage) {
    case 'checking':
      return 'Checking catalog version...\n';
    case 'downloading':
      return `Downloading catalog ${version?.version}...\n`;
    case 'storing':
      return 'Storing cards...\n';
  }
}

function formatDuration(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(1)}s`;
}

export function registerSyncCommand(
  program: Command,
  syncCatalog: SyncCatalog,
): void {
  program
    .command('sync')
    .description('Mirror the complete YGOPRODeck card catalog locally')
    .option('--force', 're-download even if the local catalog is current')
    .option('--json', 'print the result as JSON')
    .action(async (options: SyncCommandOptions) => {
      try {
        const result = await syncCatalog.execute({
          force: options.force,
          onProgress: options.json
            ? undefined
            : (stage, version) =>
                writeErr(program, progressMessage(stage, version)),
        });

        if (options.json) {
          writeOut(program, `${JSON.stringify(result)}\n`);
          return;
        }

        const header = `Catalog ${result.version.version} (${result.version.updatedAt})`;
        if (result.status === 'synced') {
          writeOut(
            program,
            `${header}: synced ${result.cardCount} cards in ${formatDuration(result.durationMs)}\n`,
          );
        } else {
          writeOut(
            program,
            `${header}: already up to date (${result.cardCount} cards). Use --force to re-download.\n`,
          );
        }

        if (result.indexStale) {
          writeErr(
            program,
            'Vector index is now stale. Run "yugi-cli index".\n',
          );
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        program.error(message, { exitCode: 1 });
      }
    });
}
