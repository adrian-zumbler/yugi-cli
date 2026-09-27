import { createRequire } from 'node:module';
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
  const getCatalogStatus = new GetCatalogStatus({ source });

  return {
    version: packageJson.version,
    getCatalogStatus,
  };
}
