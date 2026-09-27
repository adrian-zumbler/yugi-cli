import type { CatalogVersion } from '../../domain/catalog-version.js';

export interface CardCatalogSource {
  fetchVersion(): Promise<CatalogVersion>;
}
