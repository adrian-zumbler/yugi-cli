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
