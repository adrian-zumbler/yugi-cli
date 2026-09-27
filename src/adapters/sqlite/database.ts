import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { load as loadSqliteVec } from 'sqlite-vec';
import { runMigrations } from './schema.js';

// `allowExtension` is a runtime option supported by the installed
// better-sqlite3 (v13), but the @types/better-sqlite3 definitions have not
// caught up yet, so it is declared here.
interface DatabaseOptionsWithExtensions extends Database.Options {
  allowExtension?: boolean;
}

export function openDatabase(path: string): Database.Database {
  mkdirSync(dirname(path), { recursive: true });

  const options: DatabaseOptionsWithExtensions = { allowExtension: true };
  const db = new Database(path, options);
  loadSqliteVec(db);
  runMigrations(db);

  return db;
}
