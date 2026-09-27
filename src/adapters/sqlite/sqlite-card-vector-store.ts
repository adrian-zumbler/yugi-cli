import type {
  CardVectorStore,
  CardVectorStoreEntry,
  VectorHit,
  VectorIndexStatus,
} from '../../application/ports/card-vector-store.js';
import { CatalogVersion } from '../../domain/catalog-version.js';
import type { DatabaseHandle } from './database.js';

interface MetaRow {
  value: string;
}

interface VectorHitRow {
  card_id: number | bigint;
  distance: number;
}

const META_MODEL_KEY = 'embedding_model';
const META_DIMENSIONS_KEY = 'embedding_dimensions';
const META_COUNT_KEY = 'embedding_count';
const META_CATALOG_VERSION_KEY = 'embedding_catalog_version';

function toBuffer(vector: Float32Array): Buffer {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
}

/**
 * `CardVectorStore` over a sqlite-vec `vec0` virtual table. The table is
 * derived data tied to a model (not a schema migration): `replaceAll` drops
 * and recreates it with the given dimensions inside one transaction, so the
 * model (and its dimensionality) can change between `index` runs.
 */
export class SqliteCardVectorStore implements CardVectorStore {
  constructor(private readonly handle: DatabaseHandle) {}

  async status(): Promise<VectorIndexStatus | null> {
    const db = this.handle.open();

    const modelRow = db
      .prepare('select value from meta where key = ?')
      .get(META_MODEL_KEY) as MetaRow | undefined;
    if (!modelRow) {
      return null;
    }

    const dimensionsRow = db
      .prepare('select value from meta where key = ?')
      .get(META_DIMENSIONS_KEY) as MetaRow;
    const countRow = db
      .prepare('select value from meta where key = ?')
      .get(META_COUNT_KEY) as MetaRow;
    const catalogVersionRow = db
      .prepare('select value from meta where key = ?')
      .get(META_CATALOG_VERSION_KEY) as MetaRow;

    const parsedVersion = JSON.parse(catalogVersionRow.value) as {
      version: string;
      updatedAt: string;
    };

    return {
      modelId: modelRow.value,
      dimensions: Number(dimensionsRow.value),
      count: Number(countRow.value),
      catalogVersion: new CatalogVersion(
        parsedVersion.version,
        parsedVersion.updatedAt,
      ),
    };
  }

  async replaceAll(
    entries: CardVectorStoreEntry[],
    status: VectorIndexStatus,
  ): Promise<void> {
    const db = this.handle.open();
    const dimensions = status.dimensions;

    if (!Number.isInteger(dimensions) || dimensions <= 0) {
      throw new Error(`invalid vector dimensions: ${dimensions}`);
    }

    const upsertMeta = db.prepare(
      'insert into meta (key, value) values (@key, @value) on conflict (key) do update set value = @value',
    );

    const replace = db.transaction((data: CardVectorStoreEntry[]) => {
      db.exec('drop table if exists card_vectors');
      db.exec(
        `create virtual table card_vectors using vec0(card_id integer primary key, embedding float[${dimensions}])`,
      );

      const insert = db.prepare(
        'insert into card_vectors (card_id, embedding) values (?, ?)',
      );
      for (const entry of data) {
        insert.run(BigInt(entry.cardId), toBuffer(entry.vector));
      }

      upsertMeta.run({ key: META_MODEL_KEY, value: status.modelId });
      upsertMeta.run({
        key: META_DIMENSIONS_KEY,
        value: String(status.dimensions),
      });
      upsertMeta.run({ key: META_COUNT_KEY, value: String(status.count) });
      upsertMeta.run({
        key: META_CATALOG_VERSION_KEY,
        value: JSON.stringify({
          version: status.catalogVersion.version,
          updatedAt: status.catalogVersion.updatedAt,
        }),
      });
    });

    replace(entries);
  }

  async search(vector: Float32Array, k: number): Promise<VectorHit[]> {
    const db = this.handle.open();
    const rows = db
      .prepare(
        'select card_id, distance from card_vectors where embedding match ? and k = ? order by distance',
      )
      .all(toBuffer(vector), k) as VectorHitRow[];

    return rows.map((row) => ({
      cardId: Number(row.card_id),
      distance: row.distance,
    }));
  }
}
