import type { Card } from '../../domain/card.js';
import type { CardRepository } from '../ports/card-repository.js';
import type { CardVectorStore } from '../ports/card-vector-store.js';
import type { Embedder } from '../ports/embedder.js';

const BATCH_SIZE = 32;
/** Text used to discover the embedder's current dimensions without embedding the whole catalog, when it isn't already known. */
const DIMENSION_PROBE_TEXT = 'dimension probe';

/** Raised when indexing is attempted before the local catalog is populated. */
export class CatalogEmptyError extends Error {
  constructor() {
    super('Catalog is empty. Run "yugi-cli sync" first.');
    this.name = 'CatalogEmptyError';
  }
}

export interface IndexCatalogDeps {
  repository: CardRepository;
  vectorStore: CardVectorStore;
  embedder: Embedder;
  /** Builds the text embedded for one card. Injected so this use case never imports a concrete adapter. */
  buildPassage: (card: Card) => string;
  now?: () => number;
}

export interface IndexCatalogOptions {
  /** Rebuild the vector index even if it already matches the current model/catalog. */
  force?: boolean;
  onProgress?: (done: number, total: number) => void;
}

export interface IndexCatalogResult {
  status: 'indexed' | 'skipped';
  modelId: string;
  dimensions: number;
  cardCount: number;
  durationMs: number;
}

export class IndexCatalog {
  private readonly now: () => number;

  constructor(private readonly deps: IndexCatalogDeps) {
    this.now = deps.now ?? Date.now;
  }

  async execute(
    options: IndexCatalogOptions = {},
  ): Promise<IndexCatalogResult> {
    const startedAt = this.now();
    const { repository, vectorStore, embedder, buildPassage } = this.deps;

    const cardCount = await repository.countCards();
    if (cardCount === 0) {
      throw new CatalogEmptyError();
    }

    const catalogVersion = await repository.getStoredVersion();
    if (!catalogVersion) {
      throw new CatalogEmptyError();
    }

    if (!options.force) {
      const existingStatus = await vectorStore.status();
      if (
        existingStatus &&
        existingStatus.modelId === embedder.modelId &&
        existingStatus.count === cardCount &&
        existingStatus.catalogVersion.equals(catalogVersion)
      ) {
        const dimensions = await this.resolveDimensions();
        if (existingStatus.dimensions === dimensions) {
          return {
            status: 'skipped',
            modelId: embedder.modelId,
            dimensions,
            cardCount,
            durationMs: this.now() - startedAt,
          };
        }
      }
    }

    const cards = await repository.listAll();
    const entries: { cardId: number; vector: Float32Array }[] = [];

    for (let start = 0; start < cards.length; start += BATCH_SIZE) {
      const batch = cards.slice(start, start + BATCH_SIZE);
      const passages = batch.map(buildPassage);
      const vectors = await embedder.embed(passages, 'passage');

      batch.forEach((card, index) => {
        const vector = vectors[index];
        if (vector) {
          entries.push({ cardId: card.id, vector });
        }
      });

      options.onProgress?.(
        Math.min(start + BATCH_SIZE, cards.length),
        cards.length,
      );
    }

    const dimensions = embedder.dimensions;
    await vectorStore.replaceAll(entries, {
      modelId: embedder.modelId,
      dimensions,
      count: cards.length,
      catalogVersion,
    });

    return {
      status: 'indexed',
      modelId: embedder.modelId,
      dimensions,
      cardCount: cards.length,
      durationMs: this.now() - startedAt,
    };
  }

  /**
   * Returns the embedder's current output dimensionality. `Embedder.dimensions`
   * is 0 until the first `embed()` call (the real transformers.js adapter
   * only knows it once the model has loaded), so this triggers one cheap,
   * throwaway embed to force that discovery when it isn't already known —
   * without which every fresh CLI invocation would see `dimensions === 0`
   * and never recognize an up-to-date index as skippable.
   */
  private async resolveDimensions(): Promise<number> {
    if (this.deps.embedder.dimensions > 0) {
      return this.deps.embedder.dimensions;
    }
    await this.deps.embedder.embed([DIMENSION_PROBE_TEXT], 'passage');
    return this.deps.embedder.dimensions;
  }
}
