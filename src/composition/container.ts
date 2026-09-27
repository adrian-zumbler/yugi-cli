import { createRequire } from 'node:module';
import { resolveDatabasePath } from '../adapters/config/paths.js';
import { openDatabase } from '../adapters/sqlite/database.js';
import { SqliteCardRepository } from '../adapters/sqlite/sqlite-card-repository.js';
import { YgoprodeckCatalogSource } from '../adapters/ygoprodeck/ygoprodeck-catalog-source.js';
import { GetCatalogStatus } from '../application/use-cases/get-catalog-status.js';

const require = createRequire(import.meta.url);
const packageJson = require('../../package.json') as { version: string };

export interface Container {
  version: string;
  getCatalogStatus: GetCatalogStatus;
}

export function buildContainer(): Container {
  const source = new YgoprodeckCatalogSource();
  const databasePath = resolveDatabasePath(process.env);
  const db = openDatabase(databasePath);
  const repository = new SqliteCardRepository(db);
  const getCatalogStatus = new GetCatalogStatus({ source, repository });

  return {
    version: packageJson.version,
    getCatalogStatus,
  };
}
