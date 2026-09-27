import type { CatalogVersion } from '../../domain/catalog-version.js';

export interface VectorIndexStatus {
  modelId: string;
  dimensions: number;
  count: number;
  catalogVersion: CatalogVersion;
}

/** One nearest-neighbor hit: `distance` is ascending (0 = identical). */
export interface VectorHit {
  cardId: number;
  distance: number;
}

export interface CardVectorStoreEntry {
  cardId: number;
  vector: Float32Array;
}

export interface CardVectorStore {
  /** `null` when no vector index has been built yet. */
  status(): Promise<VectorIndexStatus | null>;

  /**
   * Atomically replaces the entire vector index with `entries`, recording
   * `status`. On failure, the previously stored index (if any) is left
   * untouched.
   */
  replaceAll(
    entries: CardVectorStoreEntry[],
    status: VectorIndexStatus,
  ): Promise<void>;

  /** k-nearest-neighbor search, ascending by distance. */
  search(vector: Float32Array, k: number): Promise<VectorHit[]>;
}
