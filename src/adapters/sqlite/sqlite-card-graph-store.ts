import type {
  CardGraphStore,
  GraphStatus,
} from '../../application/ports/card-graph-store.js';
import type { CardEdge, EdgeKind } from '../../domain/card-edges.js';
import type { DatabaseHandle } from './database.js';

interface MetaRow {
  value: string;
}

interface CardEdgeRow {
  src_id: number;
  dst_id: number;
  kind: string;
  evidence: string;
  confidence: number;
}

const META_CATALOG_VERSION_KEY = 'graph_catalog_version';
const META_EXTRACTOR_VERSION_KEY = 'graph_extractor_version';
const META_EDGE_COUNT_KEY = 'graph_edge_count';

// SQLite's own bound-parameter limit (`SQLITE_MAX_VARIABLE_NUMBER`) can be as
// low as 999 on some builds; chunking id lookups well under that keeps every
// `outgoing`/`incoming` query safe regardless of the underlying build.
const ID_CHUNK_SIZE = 500;

function chunk<T>(values: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < values.length; start += size) {
    chunks.push(values.slice(start, start + size));
  }
  return chunks;
}

function rowToEdge(row: CardEdgeRow): CardEdge {
  return {
    srcId: row.src_id,
    dstId: row.dst_id,
    kind: row.kind as EdgeKind,
    evidence: row.evidence,
    confidence: row.confidence,
  };
}

/**
 * `CardGraphStore` over the fixed-shape `card_edges` table (schema v4,
 * `src/adapters/sqlite/schema.ts`). Unlike `SqliteCardVectorStore`'s
 * `card_vectors` (derived, model-dependent, recreated by `replaceAll`
 * itself), `card_edges`'s shape never changes across a rebuild: `replaceAll`
 * only deletes and re-inserts rows, inside one transaction, and upserts
 * three `meta` keys (`graph_catalog_version`, `graph_extractor_version`,
 * `graph_edge_count`).
 */
export class SqliteCardGraphStore implements CardGraphStore {
  constructor(private readonly handle: DatabaseHandle) {}

  async getStatus(): Promise<GraphStatus | null> {
    const db = this.handle.open();

    const catalogVersionRow = db
      .prepare('select value from meta where key = ?')
      .get(META_CATALOG_VERSION_KEY) as MetaRow | undefined;
    if (!catalogVersionRow) {
      return null;
    }

    const extractorVersionRow = db
      .prepare('select value from meta where key = ?')
      .get(META_EXTRACTOR_VERSION_KEY) as MetaRow;
    const edgeCountRow = db
      .prepare('select value from meta where key = ?')
      .get(META_EDGE_COUNT_KEY) as MetaRow;

    return {
      catalogVersion: catalogVersionRow.value,
      extractorVersion: Number(extractorVersionRow.value),
      edgeCount: Number(edgeCountRow.value),
    };
  }

  async replaceAll(
    edges: CardEdge[],
    status: Omit<GraphStatus, 'edgeCount'>,
  ): Promise<void> {
    const db = this.handle.open();

    const insertEdge = db.prepare(`
      insert into card_edges (src_id, dst_id, kind, evidence, confidence)
      values (@srcId, @dstId, @kind, @evidence, @confidence)
    `);
    const upsertMeta = db.prepare(
      'insert into meta (key, value) values (@key, @value) on conflict (key) do update set value = @value',
    );

    const replace = db.transaction((edgesToStore: CardEdge[]) => {
      db.prepare('delete from card_edges').run();

      for (const cardEdge of edgesToStore) {
        insertEdge.run(cardEdge);
      }

      upsertMeta.run({
        key: META_CATALOG_VERSION_KEY,
        value: status.catalogVersion,
      });
      upsertMeta.run({
        key: META_EXTRACTOR_VERSION_KEY,
        value: String(status.extractorVersion),
      });
      upsertMeta.run({
        key: META_EDGE_COUNT_KEY,
        value: String(edgesToStore.length),
      });
    });

    replace(edges);
  }

  async outgoing(srcIds: number[]): Promise<CardEdge[]> {
    return this.lookup('src_id', srcIds);
  }

  async incoming(dstIds: number[]): Promise<CardEdge[]> {
    return this.lookup('dst_id', dstIds);
  }

  private lookup(column: 'src_id' | 'dst_id', ids: number[]): CardEdge[] {
    if (ids.length === 0) {
      return [];
    }

    const db = this.handle.open();
    const edges: CardEdge[] = [];

    for (const idChunk of chunk(ids, ID_CHUNK_SIZE)) {
      const placeholders = idChunk.map(() => '?').join(', ');
      const rows = db
        .prepare(
          `select * from card_edges where ${column} in (${placeholders})`,
        )
        .all(...idChunk) as CardEdgeRow[];
      edges.push(...rows.map(rowToEdge));
    }

    return edges;
  }
}
