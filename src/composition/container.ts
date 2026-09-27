import { createRequire } from 'node:module';
import { resolveDatabasePath } from '../adapters/config/paths.js';
import { createDatabaseHandle } from '../adapters/sqlite/database.js';
import { SqliteCardRepository } from '../adapters/sqlite/sqlite-card-repository.js';
import { YgoprodeckCatalogSource } from '../adapters/ygoprodeck/ygoprodeck-catalog-source.js';
import { GetCard } from '../application/use-cases/get-card.js';
import { GetCatalogStatus } from '../application/use-cases/get-catalog-status.js';
import { SearchCards } from '../application/use-cases/search-cards.js';
import { SyncCatalog } from '../application/use-cases/sync-catalog.js';

const require = createRequire(import.meta.url);
const packageJson = require('../../package.json') as { version: string };

export interface ContainerOverrides {
  fetch?: typeof fetch;
}

export interface Container {
  version: string;
  getCatalogStatus: GetCatalogStatus;
  syncCatalog: SyncCatalog;
  searchCards: SearchCards;
  getCard: GetCard;
  close(): void;
}

export function buildContainer(
  env: NodeJS.ProcessEnv,
  overrides: ContainerOverrides = {},
): Container {
  const source = new YgoprodeckCatalogSource({ fetch: overrides.fetch });
  const databasePath = resolveDatabasePath(env);
  const handle = createDatabaseHandle(databasePath);
  const repository = new SqliteCardRepository(handle);
  const getCatalogStatus = new GetCatalogStatus({ source, repository });
  const syncCatalog = new SyncCatalog({ source, repository });
  const searchCards = new SearchCards({ repository });
  const getCard = new GetCard({ repository });

  return {
    version: packageJson.version,
    getCatalogStatus,
    syncCatalog,
    searchCards,
    getCard,
    close: () => handle.close(),
  };
}
