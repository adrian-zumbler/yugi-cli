import type Database from 'better-sqlite3';
import {
  type CardRow,
  cardRowToCard,
  hasGenericMaterial,
} from './sqlite-card-repository.js';

export interface Migration {
  version: number;
  up: (db: Database.Database) => void;
}

export const migrations: Migration[] = [
  {
    version: 1,
    up: (db) => {
      db.exec(`
        CREATE TABLE meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `);
    },
  },
  {
    // Never edit a shipped migration in place: once a version has been
    // released, add a new migration with the next version number instead,
    // so databases that already ran the old one stay consistent.
    version: 2,
    up: (db) => {
      db.exec(`
        CREATE TABLE cards (
          id INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          type TEXT NOT NULL,
          frame_type TEXT NOT NULL,
          human_readable_type TEXT NOT NULL,
          description TEXT NOT NULL,
          race TEXT NOT NULL,
          archetype TEXT,
          attribute TEXT,
          level INTEGER,
          atk INTEGER,
          def INTEGER,
          link_value INTEGER,
          link_markers TEXT NOT NULL,
          pendulum_scale INTEGER,
          pendulum_description TEXT,
          monster_description TEXT,
          typeline TEXT NOT NULL,
          formats TEXT NOT NULL,
          ban_tcg TEXT,
          ban_ocg TEXT,
          ban_goat TEXT,
          konami_id INTEGER,
          tcg_date TEXT,
          ocg_date TEXT,
          has_effect INTEGER NOT NULL,
          md_rarity TEXT,
          staple INTEGER NOT NULL,
          image_url TEXT,
          ygoprodeck_url TEXT NOT NULL
        );
      `);
    },
  },
  {
    // FTS5 external-content index over `cards`. `cards` remains the only
    // table `replaceAll` writes to directly; the index is kept consistent
    // by rebuilding it here and again at the end of every `replaceAll`
    // transaction, rather than with triggers.
    version: 3,
    up: (db) => {
      db.exec(`
        CREATE VIRTUAL TABLE cards_fts USING fts5(
          name, description, archetype, race, type,
          content='cards', content_rowid='id',
          tokenize='porter unicode61 remove_diacritics 2'
        );
        INSERT INTO cards_fts(cards_fts) VALUES('rebuild');
      `);
    },
  },
  {
    // Fixed-shape table for `SqliteCardGraphStore`, unlike `card_vectors`
    // (derived, model-dependent, recreated by `replaceAll` itself): this
    // shape never changes across a rebuild, so it is a real migration.
    version: 4,
    up: (db) => {
      db.exec(`
        CREATE TABLE card_edges (
          src_id INTEGER NOT NULL,
          dst_id INTEGER NOT NULL,
          kind TEXT NOT NULL,
          evidence TEXT NOT NULL,
          confidence REAL NOT NULL,
          PRIMARY KEY (src_id, dst_id, kind)
        ) WITHOUT ROWID;
        CREATE INDEX card_edges_dst ON card_edges(dst_id);
      `);
    },
  },
  {
    // Derived index column behind `--generic-material`: 1 when the card's
    // Extra Deck material line constrains nothing but counts, Level/Rank
    // windows, and the Tuner/non-Tuner split. Backfilled here so an existing
    // database needs no re-sync; `replaceAll` keeps it current afterwards.
    version: 5,
    up: (db) => {
      db.exec(
        'ALTER TABLE cards ADD COLUMN generic_material INTEGER NOT NULL DEFAULT 0',
      );
      const rows = db.prepare('select * from cards').all() as CardRow[];
      const update = db.prepare(
        'update cards set generic_material = 1 where id = ?',
      );
      for (const row of rows) {
        if (hasGenericMaterial(cardRowToCard(row))) {
          update.run(row.id);
        }
      }
    },
  },
  {
    // Alternate-art ids (`card_images[].id`). `cards.alternate_ids` is the
    // JSON round-trip copy; `card_alternate_ids` is the lookup index behind
    // `findById`. Nothing is backfilled: the ids were never stored before,
    // so an existing database needs `sync --force` to populate them.
    version: 6,
    up: (db) => {
      db.exec(`
        ALTER TABLE cards ADD COLUMN alternate_ids TEXT NOT NULL DEFAULT '[]';
        CREATE TABLE card_alternate_ids (
          alternate_id INTEGER PRIMARY KEY,
          card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE
        );
        CREATE INDEX card_alternate_ids_card ON card_alternate_ids(card_id);
      `);
    },
  },
];

export function runMigrations(db: Database.Database): void {
  const currentVersion = db.pragma('user_version', { simple: true }) as number;

  for (const migration of migrations) {
    if (migration.version > currentVersion) {
      migration.up(db);
      db.pragma(`user_version = ${migration.version}`);
    }
  }
}
