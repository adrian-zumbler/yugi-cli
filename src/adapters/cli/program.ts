import { Command } from 'commander';
import type { GetCatalogStatus } from '../../application/use-cases/get-catalog-status.js';
import type { SyncCatalog } from '../../application/use-cases/sync-catalog.js';
import { registerStatusCommand } from './commands/status.js';
import { registerSyncCommand } from './commands/sync.js';

export interface BuildProgramDeps {
  version: string;
  getCatalogStatus: GetCatalogStatus;
  syncCatalog: SyncCatalog;
}

export function buildProgram(deps: BuildProgramDeps): Command {
  const program = new Command();

  program.name('yugi-cli');
  program.version(deps.version);

  registerStatusCommand(program, deps.getCatalogStatus);
  registerSyncCommand(program, deps.syncCatalog);

  return program;
}
