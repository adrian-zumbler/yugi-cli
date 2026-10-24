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

  it('search() matches a description word ("ritual summon" -> Nekroz Kaleidoscope)', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({
      text: 'ritual summon',
      limit: 20,
      offset: 0,
    });

    expect(result.total).toBe(1);
    expect(result.cards.map((card) => card.id)).toEqual([51124303]);
  });

  it('search() with --name restricts the match to the name column', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({
      name: 'nekroz',
      limit: 20,
      offset: 0,
    });

    expect(result.total).toBe(1);
    expect(result.cards.map((card) => card.id)).toEqual([51124303]);
  });

  it('search() ranks a name match above a description-only match for the same term', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({
      text: 'gear',
      limit: 20,
      offset: 0,
    });

    expect(result.total).toBe(2);
    expect(result.cards.map((card) => card.id)).toEqual([
      44052075, // Ancient Gear Token: name + archetype match
      300302022, // Ancient Fusion: description-only match
    ]);
  });

  it('search() restricts results to exactly the given ids, out of the whole catalog', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({
      ids: [51124303, 89631139],
      limit: 20,
      offset: 0,
    });

    expect(result.total).toBe(2);
    expect(new Set(result.cards.map((card) => card.id))).toEqual(
      new Set([51124303, 89631139]),
    );
  });

  it('search() with an explicit empty ids array matches nothing, not everything', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({ ids: [], limit: 20, offset: 0 });

    expect(result.total).toBe(0);
    expect(result.cards).toEqual([]);
  });

  it('search() combines ids with another structured filter (AND semantics)', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({
      ids: [51124303, 89631139, 68170903],
      type: ['Spell Card', 'Normal Monster'],
      limit: 20,
      offset: 0,
    });

    expect(result.total).toBe(2);
    expect(new Set(result.cards.map((card) => card.id))).toEqual(
      new Set([51124303, 89631139]),
    );
  });

  it('search() with textMode "any" matches a card containing at least one of the terms', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({
      text: 'nekroz nonexistentword123',
      textMode: 'any',
      limit: 20,
      offset: 0,
    });

    expect(result.total).toBe(1);
    expect(result.cards.map((card) => card.id)).toEqual([51124303]);
  });

  it('search() defaults textMode to "all" (every term must match)', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({
      text: 'nekroz nonexistentword123',
      limit: 20,
      offset: 0,
    });

    expect(result.total).toBe(0);
  });

  it('search() filters by an array of exact type values', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({
      type: ['Trap Card'],
      limit: 20,
      offset: 0,
    });

    expect(result.total).toBe(1);
    expect(result.cards.map((card) => card.id)).toEqual([68170903]);
  });

  it('search() filters by a level range, including an open-ended minimum', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const exact = await repository.search({
      level: { min: 8, max: 8 },
      limit: 20,
      offset: 0,
    });
    expect(exact.cards.map((card) => card.id)).toEqual([89631139]);

    const openEnded = await repository.search({
      level: { min: 5 },
      limit: 20,
      offset: 0,
    });
    expect(openEnded.total).toBe(1);
    expect(openEnded.cards.map((card) => card.id)).toEqual([89631139]);
  });

  it('search() filters by an array of exact attribute values', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({
      attribute: ['DARK'],
      limit: 20,
      offset: 0,
    });

    expect(result.total).toBe(2);
    expect(result.cards.map((card) => card.id).sort()).toEqual(
      [4731783, 15308295].sort(),
    );
  });

  it('search() filters by archetype, case-insensitively', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({
      archetype: 'nekroz',
      limit: 20,
      offset: 0,
    });

    expect(result.total).toBe(1);
    expect(result.cards.map((card) => card.id)).toEqual([51124303]);
  });

  it('search() filters by a play format via the JSON formats column', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({
      format: 'GOAT',
      limit: 20,
      offset: 0,
    });

    expect(result.total).toBe(2);
    expect(result.cards.map((card) => card.id).sort()).toEqual(
      [89631139, 68170903].sort(),
    );
  });

  it('search() filters by TCG banlist status', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({
      banTcg: 'Forbidden',
      limit: 20,
      offset: 0,
    });

    expect(result.total).toBe(1);
    expect(result.cards.map((card) => card.id)).toEqual([62320425]);
  });

  it('search() filters by hasEffect', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({
      hasEffect: false,
      limit: 20,
      offset: 0,
    });

    expect(result.total).toBe(1);
    expect(result.cards.map((card) => card.id)).toEqual([89631139]);
  });

  it('search() filters by genericMaterial, keeping total exact', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    const extraDeck = (id: number, line: string): Card => ({
      ...(fixtureCards[0] as Card),
      id,
      name: `Extra ${id}`,
      typeline: ['Xyz', 'Effect'],
      description: `${line}\nSome effect text.`,
    });
    await repository.replaceAll(
      [
        ...fixtureCards,
        extraDeck(900001, '2 Level 5 monsters'),
        extraDeck(900002, '2 Level 5 LIGHT monsters'),
      ],
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const generic = await repository.search({
      genericMaterial: true,
      limit: 20,
      offset: 0,
    });
    const notGeneric = await repository.search({
      genericMaterial: false,
      limit: 1,
      offset: 0,
    });

    // 4731783 is a fixture Link whose line ("2+ monsters, including a Fiend
    // monster") has an unparsed qualifier, so it counts as generic by the
    // strict rule.
    expect(generic.total).toBe(2);
    expect(generic.cards.map((card) => card.id).sort((a, b) => a - b)).toEqual([
      900001, 4731783,
    ]);
    expect(notGeneric.total).toBe(fixtureCards.length);
  });

  it('search() orders by name when no text is given, and applies limit/offset', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const firstPage = await repository.search({ limit: 3, offset: 0 });
    expect(firstPage.total).toBe(8);
    expect(firstPage.cards.map((card) => card.id)).toEqual([
      4731783, // A Bao A Qu, the Lightless Shadow
      68170903, // A Feint Plan
      15308295, // Abyss Actor - Comic Relief
    ]);

    const secondPage = await repository.search({ limit: 3, offset: 3 });
    expect(secondPage.total).toBe(8);
    expect(secondPage.cards.map((card) => card.id)).toEqual([
      62320425, // Agido the Ancient Sentinel
      300302022, // Ancient Fusion
      44052075, // Ancient Gear Token
    ]);
  });

  it('search() reports the full match total while cards is limited to the page size', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const result = await repository.search({ limit: 2, offset: 0 });

    expect(result.total).toBe(8);
    expect(result.cards).toHaveLength(2);
  });

  it('findById() returns the matching card, or null when it does not exist', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const found = await repository.findById(51124303);
    expect(found?.name).toBe('Nekroz Kaleidoscope');

    const missing = await repository.findById(999999999);
    expect(missing).toBeNull();
  });

  it('findById() resolves an alternate-art id to the primary card and round-trips alternateIds', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    const primary: Card = {
      ...(fixtureCards[0] as Card),
      id: 14558127,
      alternateIds: [14558128],
    };
    const other: Card = {
      ...(fixtureCards[1] as Card),
      id: 14558200,
      alternateIds: [],
    };
    await repository.replaceAll(
      [primary, other],
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const viaAlternate = await repository.findById(14558128);
    const viaPrimary = await repository.findById(14558127);

    expect(viaAlternate?.id).toBe(14558127);
    expect(viaAlternate?.alternateIds).toEqual([14558128]);
    expect(viaPrimary).toEqual(viaAlternate);
    expect((await repository.listAll()).map((c) => c.alternateIds)).toEqual([
      [14558128],
      [],
    ]);
  });

  it('replaceAll() drops alternate ids that are no longer in the catalog', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const card = fixtureCards[0] as Card;
    await repository.replaceAll([{ ...card, alternateIds: [777] }], version);

    await repository.replaceAll([{ ...card, alternateIds: [] }], version);

    expect(await repository.findById(777)).toBeNull();
  });

  it('findByName() returns the matching card by exact, case-insensitive name, or null', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const found = await repository.findByName('nekroz kaleidoscope');
    expect(found?.id).toBe(51124303);

    const missing = await repository.findByName('no such card');
    expect(missing).toBeNull();
  });

  it('listAll() returns every stored card ordered by id', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);
    await repository.replaceAll(
      fixtureCards,
      new CatalogVersion('147.17', '2026-09-26 04:02:10'),
    );

    const all = await repository.listAll();

    expect(all).toHaveLength(fixtureCards.length);
    const ids = all.map((card) => card.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(new Set(ids)).toEqual(new Set(fixtureCards.map((card) => card.id)));
  });

  it('listAll() returns an empty array when the catalog is empty', async () => {
    const { handle: dbHandle } = newHandle();
    const repository = new SqliteCardRepository(dbHandle);

    expect(await repository.listAll()).toEqual([]);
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
    expect(db.pragma('user_version', { simple: true })).toBe(6);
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
    expect(db.pragma('user_version', { simple: true })).toBe(6);

    const matches = db
      .prepare('select rowid from cards_fts where cards_fts match ?')
      .all('ritual');
    expect(matches).toEqual([{ rowid: 51124303 }]);
    handle.close();
  });
  it('applies migration v5 on top of a v4 database, backfilling generic_material for existing rows', async () => {
    dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    const dbPath = join(dir, 'cards.db');

    const Database = (await import('better-sqlite3')).default;
    const seed = new Database(dbPath);
    for (const migration of migrations.filter((m) => m.version <= 4)) {
      migration.up(seed);
    }
    const insertCard = seed.prepare(`
      insert into cards (
        id, name, type, frame_type, human_readable_type, description, race,
        link_markers, typeline, formats, has_effect, staple, ygoprodeck_url
      ) values (
        @id, @name, 'Effect Monster', 'xyz', 'Xyz Monster', @description,
        'Warrior', '[]', '["Xyz","Effect"]', '[]', 1, 0, 'https://example.test'
      )
    `);
    insertCard.run({
      id: 1,
      name: 'Generic Xyz',
      description: '2 Level 5 monsters\nSome effect text.',
    });
    insertCard.run({
      id: 2,
      name: 'Specific Xyz',
      description: '2 Level 5 LIGHT monsters\nSome effect text.',
    });
    seed.pragma('user_version = 4');
    seed.close();

    const handle = createDatabaseHandle(dbPath);
    const repository = new SqliteCardRepository(handle);

    const result = await repository.search({
      genericMaterial: true,
      limit: 20,
      offset: 0,
    });

    expect(handle.open().pragma('user_version', { simple: true })).toBe(6);
    expect(result.cards.map((card) => card.id)).toEqual([1]);
    handle.close();
  });
});
