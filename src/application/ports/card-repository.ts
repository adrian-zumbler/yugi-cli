import type { CatalogVersion } from '../../domain/catalog-version.js';

export interface CardRepository {
  getStoredVersion(): Promise<CatalogVersion | null>;
}
