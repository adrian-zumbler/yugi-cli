import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDatabase } from './database.js';

describe('openDatabase', () => {
  it('creates the parent directory and opens a database file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'nested', 'cards.db');

    const db = openDatabase(dbPath);

    expect(existsSync(dbPath)).toBe(true);
    db.close();
  });

  it('creates the meta table via migrations and records the schema version', () => {
    const dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'cards.db');

    const db = openDatabase(dbPath);

    const table = db
      .prepare(
        "select name from sqlite_master where type = 'table' and name = 'meta'",
      )
      .get();
    const userVersion = db.pragma('user_version', { simple: true });

    expect(table).toBeDefined();
    expect(userVersion).toBe(1);
    db.close();
  });

  it('loads the sqlite-vec extension', () => {
    const dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'cards.db');

    const db = openDatabase(dbPath);
    const result = db.prepare('select vec_version() as v').get() as {
      v: string;
    };

    expect(result.v.startsWith('v')).toBe(true);
    db.close();
  });
});
