import { Command } from 'commander';
import type { GetCard } from '../../application/use-cases/get-card.js';
import type { GetCatalogStatus } from '../../application/use-cases/get-catalog-status.js';
import type { IndexCatalog } from '../../application/use-cases/index-catalog.js';
import type { SearchCards } from '../../application/use-cases/search-cards.js';
import type { SyncCatalog } from '../../application/use-cases/sync-catalog.js';
import { registerCardCommand } from './commands/card.js';
import { registerIndexCommand } from './commands/index.js';
import { registerSearchCommand } from './commands/search.js';
import { registerStatusCommand } from './commands/status.js';
import { registerSyncCommand } from './commands/sync.js';

export interface BuildProgramDeps {
  version: string;
  getCatalogStatus: GetCatalogStatus;
  syncCatalog: SyncCatalog;
  searchCards: SearchCards;
  getCard: GetCard;
  indexCatalog: IndexCatalog;
}

export function buildProgram(deps: BuildProgramDeps): Command {
  const program = new Command();

  program.name('yugi-cli');
  program.version(deps.version);

  registerStatusCommand(program, deps.getCatalogStatus);
  registerSyncCommand(program, deps.syncCatalog);
  registerSearchCommand(program, deps.searchCards);
  registerCardCommand(program, deps.getCard);
  registerIndexCommand(program, deps.indexCatalog);

  return program;
}
