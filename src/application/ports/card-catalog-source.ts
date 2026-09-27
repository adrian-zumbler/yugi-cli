import type { Card } from '../../domain/card.js';
import type { CatalogVersion } from '../../domain/catalog-version.js';

export interface CardCatalogSource {
  fetchVersion(): Promise<CatalogVersion>;

  /** Fetches the complete card catalog in one request. */
  fetchCatalog(): Promise<Card[]>;
}
