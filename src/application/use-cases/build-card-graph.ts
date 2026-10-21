import {
  EDGE_EXTRACTOR_VERSION,
  type EdgeExtractionReport,
  extractEdges,
} from '../../domain/card-edges.js';
import type { CardGraphStore, GraphStatus } from '../ports/card-graph-store.js';
import type { CardRepository } from '../ports/card-repository.js';
import { CatalogEmptyError } from './search-cards.js';

export { CatalogEmptyError };

export interface BuildCardGraphDeps {
  repository: CardRepository;
  graphStore: CardGraphStore;
  now?: () => number;
}

export type ProgressStage = 'loading' | 'extracting' | 'storing';
export interface ProgressEvent {
  stage: ProgressStage;
}

export interface BuildCardGraphOptions {
  /** Rebuild the graph even if it already matches the current catalog version and extractor version. */
  force?: boolean;
  onProgress?: (event: ProgressEvent) => void;
}

export interface BuildCardGraphResult {
  built: boolean;
  status: GraphStatus;
  /** Present only when `built` is true (a skip never re-extracts, so there is no fresh report to show). */
  report?: Omit<EdgeExtractionReport, 'edges'>;
  elapsedMs: number;
}

/**
 * Encodes a `CatalogVersion` the same way `SqliteCardVectorStore` encodes
 * its own `embedding_catalog_version` meta value, so both derived stores
 * compare catalog versions against the exact same string representation
 * (see `GraphStatus.catalogVersion`, `application/ports/card-graph-store.ts`).
 * Exported so `FindPaths` (`find-paths.ts`) reuses the exact same encoding
 * to detect a stale graph, instead of a second implementation.
 */
export function encodeCatalogVersion(catalogVersion: {
  version: string;
  updatedAt: string;
}): string {
  return JSON.stringify({
    version: catalogVersion.version,
    updatedAt: catalogVersion.updatedAt,
  });
}

export class BuildCardGraph {
  private readonly now: () => number;

  constructor(private readonly deps: BuildCardGraphDeps) {
    this.now = deps.now ?? Date.now;
  }

  async execute(
    options: BuildCardGraphOptions = {},
  ): Promise<BuildCardGraphResult> {
    const startedAt = this.now();
    const { repository, graphStore } = this.deps;

    const cardCount = await repository.countCards();
    if (cardCount === 0) {
      throw new CatalogEmptyError();
    }

    const catalogVersion = await repository.getStoredVersion();
    if (!catalogVersion) {
      throw new CatalogEmptyError();
    }

    const catalogVersionKey = encodeCatalogVersion(catalogVersion);

    if (!options.force) {
      const existingStatus = await graphStore.getStatus();
      if (
        existingStatus &&
        existingStatus.catalogVersion === catalogVersionKey &&
        existingStatus.extractorVersion === EDGE_EXTRACTOR_VERSION &&
        existingStatus.edgeCount > 0
      ) {
        return {
          built: false,
          status: existingStatus,
          elapsedMs: this.now() - startedAt,
        };
      }
    }

    options.onProgress?.({ stage: 'loading' });
    const cards = await repository.listAll();

    options.onProgress?.({ stage: 'extracting' });
    const { edges, ...report } = extractEdges(cards);

    options.onProgress?.({ stage: 'storing' });
    await graphStore.replaceAll(edges, {
      catalogVersion: catalogVersionKey,
      extractorVersion: EDGE_EXTRACTOR_VERSION,
    });

    return {
      built: true,
      status: {
        catalogVersion: catalogVersionKey,
        extractorVersion: EDGE_EXTRACTOR_VERSION,
        edgeCount: edges.length,
      },
      report,
      elapsedMs: this.now() - startedAt,
    };
  }
}
