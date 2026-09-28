import type Database from 'better-sqlite3';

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
