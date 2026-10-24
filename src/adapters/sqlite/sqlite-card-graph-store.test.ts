import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import type { CardEdge } from '../../domain/card-edges.js';
import { createDatabaseHandle, type DatabaseHandle } from './database.js';
import { migrations } from './schema.js';
import { SqliteCardGraphStore } from './sqlite-card-graph-store.js';

function edge(
  overrides: Partial<CardEdge> & Pick<CardEdge, 'srcId' | 'dstId'>,
): CardEdge {
  return {
    kind: 'searches',
    evidence: 'evidence sentence',
    confidence: 0.9,
    ...overrides,
  };
}

describe('SqliteCardGraphStore', () => {
  let dir: string;
  let handle: DatabaseHandle;

  afterEach(() => {
    handle.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function newStore(): SqliteCardGraphStore {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    handle = createDatabaseHandle(join(dir, 'cards.db'));
    return new SqliteCardGraphStore(handle);
  }

  it('reports status as null before any edges are stored', async () => {
    const store = newStore();

    expect(await store.getStatus()).toBeNull();
  });

  it('applies migration v4 on a fresh database, bringing it to user_version 4 with a card_edges table', async () => {
    const store = newStore();
    await store.getStatus();
    const db = handle.open();

    expect(db.pragma('user_version', { simple: true })).toBe(5);
    const table = db
      .prepare(
        "select name from sqlite_master where type = 'table' and name = 'card_edges'",
      )
      .get();
    expect(table).toBeDefined();
  });

  it('applies migration v4 on top of a v3 database, without touching earlier migrations', () => {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'cards.db');
    const rawDb = new Database(dbPath);
    for (const migration of migrations.filter((m) => m.version <= 3)) {
      migration.up(rawDb);
    }
    rawDb.pragma('user_version = 3');
    rawDb.close();

    handle = createDatabaseHandle(dbPath);
    const db = handle.open();

    expect(db.pragma('user_version', { simple: true })).toBe(5);
    const table = db
      .prepare(
        "select name from sqlite_master where type = 'table' and name = 'card_edges'",
      )
      .get();
    expect(table).toBeDefined();
  });

  it('reports status after replaceAll, with the stored catalogVersion/extractorVersion/edgeCount', async () => {
    const store = newStore();
    const edges = [
      edge({ srcId: 1, dstId: 2 }),
      edge({ srcId: 2, dstId: 3, kind: 'summons' }),
    ];

    await store.replaceAll(edges, {
      catalogVersion: '147.20',
      extractorVersion: 1,
    });

    expect(await store.getStatus()).toEqual({
      catalogVersion: '147.20',
      extractorVersion: 1,
      edgeCount: 2,
    });
  });

  it('replaceAll replaces the previous edges rather than appending to them', async () => {
    const store = newStore();
    await store.replaceAll([edge({ srcId: 1, dstId: 2 })], {
      catalogVersion: '147.20',
      extractorVersion: 1,
    });

    await store.replaceAll([edge({ srcId: 5, dstId: 6 })], {
      catalogVersion: '147.21',
      extractorVersion: 1,
    });

    expect(await store.getStatus()).toEqual({
      catalogVersion: '147.21',
      extractorVersion: 1,
      edgeCount: 1,
    });
    expect(await store.outgoing([1])).toEqual([]);
    expect(await store.outgoing([5])).toEqual([edge({ srcId: 5, dstId: 6 })]);
  });

  it('outgoing returns exactly the stored edges for the given src ids', async () => {
    const store = newStore();
    const edges = [
      edge({ srcId: 1, dstId: 2 }),
      edge({ srcId: 1, dstId: 3, kind: 'sets' }),
      edge({ srcId: 2, dstId: 3 }),
    ];
    await store.replaceAll(edges, { catalogVersion: '1', extractorVersion: 1 });

    const hits = await store.outgoing([1]);

    expect(hits).toEqual(expect.arrayContaining([edges[0], edges[1]]));
    expect(hits).toHaveLength(2);
  });

  it('incoming returns exactly the stored edges for the given dst ids', async () => {
    const store = newStore();
    const edges = [
      edge({ srcId: 1, dstId: 9 }),
      edge({ srcId: 2, dstId: 9, kind: 'sets' }),
      edge({ srcId: 3, dstId: 4 }),
    ];
    await store.replaceAll(edges, { catalogVersion: '1', extractorVersion: 1 });

    const hits = await store.incoming([9]);

    expect(hits).toEqual(expect.arrayContaining([edges[0], edges[1]]));
    expect(hits).toHaveLength(2);
  });

  it('outgoing/incoming return [] for an empty id list', async () => {
    const store = newStore();
    await store.replaceAll([edge({ srcId: 1, dstId: 2 })], {
      catalogVersion: '1',
      extractorVersion: 1,
    });

    expect(await store.outgoing([])).toEqual([]);
    expect(await store.incoming([])).toEqual([]);
  });

  it('chunks outgoing/incoming lookups for more than 500 ids', async () => {
    const store = newStore();
    const manyEdges = Array.from({ length: 600 }, (_, index) =>
      edge({ srcId: index, dstId: 999_999 }),
    );
    await store.replaceAll(manyEdges, {
      catalogVersion: '1',
      extractorVersion: 1,
    });

    const srcIds = Array.from({ length: 600 }, (_, index) => index);
    const hits = await store.outgoing(srcIds);

    expect(hits).toHaveLength(600);
    const incomingHits = await store.incoming([999_999]);
    expect(incomingHits).toHaveLength(600);
  });

  it('leaves the previous edges and status intact when replaceAll fails partway through', async () => {
    const store = newStore();
    await store.replaceAll([edge({ srcId: 1, dstId: 2 })], {
      catalogVersion: '1.0',
      extractorVersion: 1,
    });

    // Two edges sharing the same (src_id, dst_id, kind) primary key within
    // the same batch violate the WITHOUT ROWID table's primary key,
    // forcing better-sqlite3's transaction to roll back.
    await expect(
      store.replaceAll(
        [edge({ srcId: 3, dstId: 4 }), edge({ srcId: 3, dstId: 4 })],
        { catalogVersion: '2.0', extractorVersion: 1 },
      ),
    ).rejects.toThrow();

    expect(await store.getStatus()).toEqual({
      catalogVersion: '1.0',
      extractorVersion: 1,
      edgeCount: 1,
    });
    expect(await store.outgoing([1])).toEqual([edge({ srcId: 1, dstId: 2 })]);
  });
});
