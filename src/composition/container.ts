import { createRequire } from 'node:module';
import { resolveDatabasePath } from '../adapters/config/paths.js';
import { createDatabaseHandle } from '../adapters/sqlite/database.js';
import { SqliteCardRepository } from '../adapters/sqlite/sqlite-card-repository.js';
import { YgoprodeckCatalogSource } from '../adapters/ygoprodeck/ygoprodeck-catalog-source.js';
import { GetCatalogStatus } from '../application/use-cases/get-catalog-status.js';

const require = createRequire(import.meta.url);
const packageJson = require('../../package.json') as { version: string };

export interface ContainerOverrides {
  fetch?: typeof fetch;
}

export interface Container {
  version: string;
  getCatalogStatus: GetCatalogStatus;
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

  return {
    version: packageJson.version,
    getCatalogStatus,
    close: () => handle.close(),
  };
}
