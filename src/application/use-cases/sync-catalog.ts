import type { CatalogVersion } from '../../domain/catalog-version.js';
import type { CardCatalogSource } from '../ports/card-catalog-source.js';
import type { CardRepository } from '../ports/card-repository.js';
import type { CardVectorStore } from '../ports/card-vector-store.js';

export type SyncProgressStage = 'checking' | 'downloading' | 'storing';

export interface SyncCatalogDeps {
  source: CardCatalogSource;
  repository: CardRepository;
  vectorStore: CardVectorStore;
  /** Injectable clock for deterministic `durationMs` in tests. */
  now?: () => number;
}

export interface SyncCatalogOptions {
  /** Re-download and replace the local catalog even if versions match. */
  force?: boolean;
  /**
   * Called for each stage in order. `version` is additionally passed once
   * it is known (from the `downloading` stage onward), so a caller can
   * report e.g. "Downloading catalog 147.17...".
   */
  onProgress?: (stage: SyncProgressStage, version?: CatalogVersion) => void;
}

export interface SyncCatalogResult {
  status: 'synced' | 'skipped';
  version: CatalogVersion;
  cardCount: number;
  durationMs: number;
  /** True when this sync changed the catalog version and an existing vector index was built for a different one. */
  indexStale: boolean;
}

export class SyncCatalog {
  private readonly now: () => number;

  constructor(private readonly deps: SyncCatalogDeps) {
    this.now = deps.now ?? Date.now;
  }

  async execute(options: SyncCatalogOptions): Promise<SyncCatalogResult> {
    const startedAt = this.now();
    options.onProgress?.('checking');

    const remoteVersion = await this.deps.source.fetchVersion();
    const storedVersion = await this.deps.repository.getStoredVersion();

    if (
      !options.force &&
      storedVersion !== null &&
      remoteVersion.equals(storedVersion)
    ) {
      const cardCount = await this.deps.repository.countCards();
      return {
        status: 'skipped',
        version: remoteVersion,
        cardCount,
        durationMs: this.now() - startedAt,
        indexStale: false,
      };
    }

    options.onProgress?.('downloading', remoteVersion);
    const cards = await this.deps.source.fetchCatalog();

    options.onProgress?.('storing', remoteVersion);
    await this.deps.repository.replaceAll(cards, remoteVersion);

    const vectorStatus = await this.deps.vectorStore.status();
    const indexStale =
      vectorStatus !== null &&
      !vectorStatus.catalogVersion.equals(remoteVersion);

    return {
      status: 'synced',
      version: remoteVersion,
      cardCount: cards.length,
      durationMs: this.now() - startedAt,
      indexStale,
    };
  }
}
