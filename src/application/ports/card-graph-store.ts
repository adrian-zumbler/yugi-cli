import type { CardEdge } from '../../domain/card-edges.js';

export interface GraphStatus {
  /** The catalog version (`CatalogVersion.version`) the stored edges were built from. */
  catalogVersion: string;
  /** The `EDGE_EXTRACTOR_VERSION` the stored edges were built with. */
  extractorVersion: number;
  edgeCount: number;
}

export interface CardGraphStore {
  /**
   * Atomically replaces the entire stored graph with `edges`, recording
   * `status` (the store itself computes and stores `edgeCount` from
   * `edges.length`). On failure, the previously stored edges and status are
   * left untouched.
   */
  replaceAll(
    edges: CardEdge[],
    status: Omit<GraphStatus, 'edgeCount'>,
  ): Promise<void>;

  /** `null` when the graph has never been built. */
  getStatus(): Promise<GraphStatus | null>;

  /** Every stored edge whose `srcId` is one of `srcIds`. */
  outgoing(srcIds: number[]): Promise<CardEdge[]>;

  /** Every stored edge whose `dstId` is one of `dstIds`. */
  incoming(dstIds: number[]): Promise<CardEdge[]>;
}
