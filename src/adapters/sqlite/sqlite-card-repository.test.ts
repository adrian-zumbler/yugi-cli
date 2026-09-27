import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { Card } from '../../domain/card.js';
import { CatalogVersion } from '../../domain/catalog-version.js';
import { parseCatalogCard } from '../ygoprodeck/parse-catalog-card.js';
import { createDatabaseHandle, type DatabaseHandle } from './database.js';
import { migrations } from './schema.js';
import {
  cardRowToCard,
  SqliteCardRepository,
} from './sqlite-card-repository.js';

const fixturePath = fileURLToPath(
  new URL('../ygoprodeck/fixtures/catalog-sample.json', import.meta.url),
);
const fixtureCards: Card[] = (
  JSON.parse(readFileSync(fixturePath, 'utf8')) as { data: unknown[] }
).data.map((dto) => parseCatalogCard(dto));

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

  it('countCards() is 0 on a fresh database', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);

    const count = await repository.countCards();

    expect(count).toBe(0);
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

  it('replaceAll stores the cards and the version', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');

    await repository.replaceAll(fixtureCards, version);

    expect(await repository.countCards()).toBe(fixtureCards.length);
    expect(await repository.getStoredVersion()).toEqual(version);
  });

  it('a second replaceAll replaces the catalog rather than appending to it', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    const firstVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const secondVersion = new CatalogVersion('147.18', '2026-09-27 00:00:00');

    await repository.replaceAll(fixtureCards, firstVersion);
    await repository.replaceAll(fixtureCards.slice(0, 1), secondVersion);

    expect(await repository.countCards()).toBe(1);
    expect(await repository.getStoredVersion()).toEqual(secondVersion);
  });

  it('round-trips every Card field through storage', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');

    await repository.replaceAll(fixtureCards, version);

    const db = dbHandle.open();
    for (const card of fixtureCards) {
      const row = db.prepare('select * from cards where id = ?').get(card.id);
      expect(row).toBeDefined();
      expect(cardRowToCard(row as never)).toEqual(card);
    }
  });

  it('rebuilds the FTS index so a description word matches after replaceAll', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');

    await repository.replaceAll(fixtureCards, version);

    const db = dbHandle.open();
    const matches = db
      .prepare('select rowid from cards_fts where cards_fts match ?')
      .all('ritual') as Array<{ rowid: number }>;
    expect(matches.map((row) => row.rowid)).toContain(51124303); // Nekroz Kaleidoscope
  });

  it('a second replaceAll with different cards makes the old ones no longer match', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    const firstVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const secondVersion = new CatalogVersion('147.18', '2026-09-27 00:00:00');

    await repository.replaceAll(fixtureCards, firstVersion);
    const db = dbHandle.open();
    const beforeMatches = db
      .prepare('select rowid from cards_fts where cards_fts match ?')
      .all('ritual');
    expect(beforeMatches).not.toEqual([]);

    // Keep only the Link monster (A Bao A Qu); drop Nekroz Kaleidoscope.
    await repository.replaceAll([fixtureCards[0] as Card], secondVersion);

    const afterMatches = db
      .prepare('select rowid from cards_fts where cards_fts match ?')
      .all('ritual');
    expect(afterMatches).toEqual([]);
  });

  it('leaves the previous catalog and version intact when the transaction fails', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    const originalVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');

    await repository.replaceAll(fixtureCards, originalVersion);

    const duplicateId = fixtureCards[0] as Card;
    const brokenBatch = [...fixtureCards, duplicateId];
    const newVersion = new CatalogVersion('147.18', '2026-09-27 00:00:00');

    await expect(
      repository.replaceAll(brokenBatch, newVersion),
    ).rejects.toThrow();

    expect(await repository.countCards()).toBe(fixtureCards.length);
    expect(await repository.getStoredVersion()).toEqual(originalVersion);
  });
});

describe('cards table migration', () => {
  let dir: string;

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('applies migration v2 (cards table) on top of an existing v1 database', async () => {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'cards.db');

    // Simulate a database created by the bootstrap feature: only migration
    // v1 (the `meta` table) has run, before the `cards` table existed.
    const Database = (await import('better-sqlite3')).default;
    const seed = new Database(dbPath);
    const v1Only = migrations.filter((migration) => migration.version === 1);
    for (const migration of v1Only) {
      migration.up(seed);
    }
    seed.pragma('user_version = 1');
    seed.close();

    const handle = createDatabaseHandle(dbPath);
    const db = handle.open();

    const table = db
      .prepare(
        "select name from sqlite_master where type = 'table' and name = 'cards'",
      )
      .get();
    expect(table).toBeDefined();
    expect(db.pragma('user_version', { simple: true })).toBe(3);
    handle.close();
  });

  it('applies migration v3 (cards_fts) on top of an existing v2 database, indexing its rows', async () => {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'cards.db');

    // Simulate a database created by the catalog-sync feature: migrations
    // v1 and v2 have run (meta + cards tables, cards already populated),
    // before the cards_fts index existed.
    const Database = (await import('better-sqlite3')).default;
    const seed = new Database(dbPath);
    const v1AndV2 = migrations.filter((migration) => migration.version <= 2);
    for (const migration of v1AndV2) {
      migration.up(seed);
    }
    const insertCard = seed.prepare(`
      insert into cards (
        id, name, type, frame_type, human_readable_type, description, race,
        archetype, attribute, level, atk, def, link_value, link_markers,
        pendulum_scale, pendulum_description, monster_description, typeline,
        formats, ban_tcg, ban_ocg, ban_goat, konami_id, tcg_date, ocg_date,
        has_effect, md_rarity, staple, image_url, ygoprodeck_url
      ) values (
        @id, @name, @type, @frame_type, @human_readable_type, @description,
        @race, @archetype, @attribute, @level, @atk, @def, @link_value,
        @link_markers, @pendulum_scale, @pendulum_description,
        @monster_description, @typeline, @formats, @ban_tcg, @ban_ocg,
        @ban_goat, @konami_id, @tcg_date, @ocg_date, @has_effect, @md_rarity,
        @staple, @image_url, @ygoprodeck_url
      )
    `);
    insertCard.run({
      id: 51124303,
      name: 'Nekroz Kaleidoscope',
      type: 'Spell Card',
      frame_type: 'spell',
      human_readable_type: 'Ritual Spell',
      description:
        'This card can be used to Ritual Summon any "Nekroz" Ritual Monsters.',
      race: 'Ritual',
      archetype: 'Nekroz',
      attribute: null,
      level: null,
      atk: null,
      def: null,
      link_value: null,
      link_markers: '[]',
      pendulum_scale: null,
      pendulum_description: null,
      monster_description: null,
      typeline: '[]',
      formats: '[]',
      ban_tcg: null,
      ban_ocg: null,
      ban_goat: null,
      konami_id: null,
      tcg_date: null,
      ocg_date: null,
      has_effect: 1,
      md_rarity: null,
      staple: 0,
      image_url: null,
      ygoprodeck_url: 'https://ygoprodeck.com/card/nekroz-kaleidoscope-4351',
    });
    seed.pragma('user_version = 2');
    seed.close();

    const handle = createDatabaseHandle(dbPath);
    const db = handle.open();

    const table = db
      .prepare(
        "select name from sqlite_master where type = 'table' and name = 'cards_fts'",
      )
      .get();
    expect(table).toBeDefined();
    expect(db.pragma('user_version', { simple: true })).toBe(3);

    const matches = db
      .prepare('select rowid from cards_fts where cards_fts match ?')
      .all('ritual');
    expect(matches).toEqual([{ rowid: 51124303 }]);
    handle.close();
  });
});
