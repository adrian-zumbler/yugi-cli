import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabaseHandle, openDatabase } from './database.js';

describe('openDatabase', () => {
  let dir: string;

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('creates the parent directory and opens a database file', () => {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'nested', 'cards.db');

    const db = openDatabase(dbPath);

    expect(existsSync(dbPath)).toBe(true);
    db.close();
  });

  it('creates the meta and cards tables via migrations and records the schema version', () => {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'cards.db');

    const db = openDatabase(dbPath);

    const metaTable = db
      .prepare(
        "select name from sqlite_master where type = 'table' and name = 'meta'",
      )
      .get();
    const cardsTable = db
      .prepare(
        "select name from sqlite_master where type = 'table' and name = 'cards'",
      )
      .get();
    const userVersion = db.pragma('user_version', { simple: true });

    expect(metaTable).toBeDefined();
    expect(cardsTable).toBeDefined();
    expect(userVersion).toBe(3);
    db.close();
  });

  it('loads the sqlite-vec extension', () => {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'cards.db');

    const db = openDatabase(dbPath);
    const result = db.prepare('select vec_version() as v').get() as {
      v: string;
    };

    expect(result.v.startsWith('v')).toBe(true);
    db.close();
  });
});

describe('createDatabaseHandle', () => {
  let dir: string;

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('does not open the database until open() is called', () => {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'cards.db');

    createDatabaseHandle(dbPath);

    expect(existsSync(dbPath)).toBe(false);
  });

  it('opens the database on open() and memoizes the instance', () => {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'cards.db');
    const handle = createDatabaseHandle(dbPath);

    const first = handle.open();
    const second = handle.open();

    expect(existsSync(dbPath)).toBe(true);
    expect(second).toBe(first);
    handle.close();
  });

  it('close() is a no-op when the database was never opened', () => {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'cards.db');
    const handle = createDatabaseHandle(dbPath);

    expect(() => handle.close()).not.toThrow();
  });

  it('close() is idempotent after opening', () => {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'cards.db');
    const handle = createDatabaseHandle(dbPath);
    handle.open();

    handle.close();

    expect(() => handle.close()).not.toThrow();
  });
});
