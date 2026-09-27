import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CatalogVersion } from '../../domain/catalog-version.js';
import { createDatabaseHandle, type DatabaseHandle } from './database.js';
import { SqliteCardRepository } from './sqlite-card-repository.js';

describe('SqliteCardRepository', () => {
  let dir: string;
  let handle: DatabaseHandle;

  afterEach(() => {
    handle.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function newHandle(): { dbPath: string; handle: DatabaseHandle } {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'cards.db');
    handle = createDatabaseHandle(dbPath);

    return { dbPath, handle };
  }

  it('opens the database lazily, only when a method is called', async () => {
    const { dbPath, handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);

    expect(existsSync(dbPath)).toBe(false);

    const version = await repository.getStoredVersion();

    expect(version).toBeNull();
    expect(existsSync(dbPath)).toBe(true);
  });

  it('returns null when the catalog has never been synced', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);

    const version = await repository.getStoredVersion();

    expect(version).toBeNull();
  });

  it('returns the stored version when the catalog was synced before', async () => {
    const { handle: dbHandle } = newHandle();
    const db = dbHandle.open();
    db.prepare('insert into meta (key, value) values (?, ?)').run(
      'catalog_version',
      '147.17',
    );
    db.prepare('insert into meta (key, value) values (?, ?)').run(
      'catalog_updated_at',
      '2026-09-26 04:02:10',
    );
    const repository = new SqliteCardRepository(dbHandle);

    const version = await repository.getStoredVersion();

    expect(version).toEqual(
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );
  });
});
