import type { Card } from '../../domain/card.js';
import type { CatalogVersion } from '../../domain/catalog-version.js';

export interface CardRepository {
  getStoredVersion(): Promise<CatalogVersion | null>;

  /**
   * Atomically replaces the entire local catalog with `cards` and records
   * `version` as the stored catalog version. On failure, the previously
   * stored cards and version are left untouched.
   */
  replaceAll(cards: Card[], version: CatalogVersion): Promise<void>;

  /** Number of cards currently stored locally. */
  countCards(): Promise<number>;
}
