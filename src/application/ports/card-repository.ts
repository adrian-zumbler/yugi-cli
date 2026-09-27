import type { Card } from '../../domain/card.js';
import type { CatalogVersion } from '../../domain/catalog-version.js';
import type { SearchQuery, SearchResult } from '../../domain/search-query.js';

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

  /** Full-text and structured search over the local catalog. */
  search(query: SearchQuery): Promise<SearchResult>;

  /** Looks up a single card by its numeric id. */
  findById(id: number): Promise<Card | null>;

  /** Looks up a single card by its exact, case-insensitive name. */
  findByName(name: string): Promise<Card | null>;

  /** Every stored card, ordered by id. */
  listAll(): Promise<Card[]>;
}
