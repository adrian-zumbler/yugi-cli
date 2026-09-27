import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CatalogVersion } from '../../domain/catalog-version.js';
import { createDatabaseHandle, type DatabaseHandle } from './database.js';
import { SqliteCardVectorStore } from './sqlite-card-vector-store.js';

const DIMENSIONS = 4;

function makeVector(seed: number): Float32Array {
  return new Float32Array([seed, seed + 1, seed + 2, seed + 3]);
}

function makeStatus(overrides?: {
  count?: number;
  catalogVersion?: CatalogVersion;
}) {
  return {
    modelId: 'test-model',
    dimensions: DIMENSIONS,
    count: overrides?.count ?? 2,
    catalogVersion:
      overrides?.catalogVersion ??
      new CatalogVersion('1.0', '2026-01-01 00:00:00'),
  };
}

describe('SqliteCardVectorStore', () => {
  let dir: string;
  let handle: DatabaseHandle;

  afterEach(() => {
    handle.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function newStore(): SqliteCardVectorStore {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    handle = createDatabaseHandle(join(dir, 'cards.db'));
    return new SqliteCardVectorStore(handle);
  }

  it('reports status as null before any vectors are stored', async () => {
    const store = newStore();

    expect(await store.status()).toBeNull();
  });

  it('reports status after replaceAll, with the stored model/dimensions/count/catalogVersion', async () => {
    const store = newStore();
    const catalogVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');

    await store.replaceAll(
      [
        { cardId: 1, vector: makeVector(1) },
        { cardId: 2, vector: makeVector(10) },
      ],
      makeStatus({ count: 2, catalogVersion }),
    );

    expect(await store.status()).toEqual({
      modelId: 'test-model',
      dimensions: DIMENSIONS,
      count: 2,
      catalogVersion,
    });
  });

  it('replaceAll replaces the previous vectors and recreates the table for new dimensions', async () => {
    const store = newStore();

    await store.replaceAll(
      [{ cardId: 1, vector: makeVector(1) }],
      makeStatus({ count: 1 }),
    );

    const newDimensions = 6;
    await store.replaceAll(
      [{ cardId: 2, vector: new Float32Array([1, 2, 3, 4, 5, 6]) }],
      {
        modelId: 'other-model',
        dimensions: newDimensions,
        count: 1,
        catalogVersion: new CatalogVersion('2.0', '2026-01-02 00:00:00'),
      },
    );

    const status = await store.status();
    expect(status?.dimensions).toBe(newDimensions);
    expect(status?.count).toBe(1);
    expect(status?.modelId).toBe('other-model');

    // The old card (id 1, 4-dim) is gone; only the new one is searchable.
    const hits = await store.search(new Float32Array([1, 2, 3, 4, 5, 6]), 5);
    expect(hits).toEqual([{ cardId: 2, distance: 0 }]);
  });

  it('search returns hits ascending by distance, nearest first', async () => {
    const store = newStore();

    await store.replaceAll(
      [
        { cardId: 1, vector: new Float32Array([0, 0, 0, 0]) },
        { cardId: 2, vector: new Float32Array([1, 0, 0, 0]) },
        { cardId: 3, vector: new Float32Array([10, 0, 0, 0]) },
      ],
      makeStatus({ count: 3 }),
    );

    const hits = await store.search(new Float32Array([0, 0, 0, 0]), 3);

    expect(hits.map((hit) => hit.cardId)).toEqual([1, 2, 3]);
    const distances = hits.map((hit) => hit.distance);
    expect(distances[0]).toBe(0);
    expect(distances[1]).toBeLessThan(distances[2] ?? Number.POSITIVE_INFINITY);
  });

  it('search respects k, returning only the k nearest hits', async () => {
    const store = newStore();

    await store.replaceAll(
      [
        { cardId: 1, vector: new Float32Array([0, 0, 0, 0]) },
        { cardId: 2, vector: new Float32Array([1, 0, 0, 0]) },
        { cardId: 3, vector: new Float32Array([10, 0, 0, 0]) },
      ],
      makeStatus({ count: 3 }),
    );

    const hits = await store.search(new Float32Array([0, 0, 0, 0]), 1);

    expect(hits).toHaveLength(1);
    expect(hits[0]?.cardId).toBe(1);
  });

  it('round-trips card ids as ordinary numbers, not bigints', async () => {
    const store = newStore();

    await store.replaceAll(
      [{ cardId: 4731783, vector: makeVector(1) }],
      makeStatus({ count: 1 }),
    );

    const hits = await store.search(makeVector(1), 1);

    expect(hits[0]?.cardId).toBe(4731783);
    expect(typeof hits[0]?.cardId).toBe('number');
  });

  it('leaves the previous index and meta intact when a batch fails partway through', async () => {
    const store = newStore();
    const originalCatalogVersion = new CatalogVersion(
      '1.0',
      '2026-01-01 00:00:00',
    );

    await store.replaceAll(
      [{ cardId: 1, vector: makeVector(1) }],
      makeStatus({ count: 1, catalogVersion: originalCatalogVersion }),
    );

    // A duplicate card id within the same batch violates the vec0 table's
    // primary key, forcing better-sqlite3's transaction to roll back.
    await expect(
      store.replaceAll(
        [
          { cardId: 2, vector: makeVector(2) },
          { cardId: 2, vector: makeVector(3) },
        ],
        makeStatus({
          count: 2,
          catalogVersion: new CatalogVersion('2.0', '2026-01-02 00:00:00'),
        }),
      ),
    ).rejects.toThrow();

    const status = await store.status();
    expect(status?.count).toBe(1);
    expect(status?.catalogVersion).toEqual(originalCatalogVersion);

    const hits = await store.search(makeVector(1), 5);
    expect(hits).toEqual([{ cardId: 1, distance: 0 }]);
  });
});
