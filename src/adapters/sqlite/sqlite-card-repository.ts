import type Database from 'better-sqlite3';
import type { CardRepository } from '../../application/ports/card-repository.js';
import { CatalogVersion } from '../../domain/catalog-version.js';

interface MetaRow {
  value: string;
}

export class SqliteCardRepository implements CardRepository {
  constructor(private readonly db: Database.Database) {}

  async getStoredVersion(): Promise<CatalogVersion | null> {
    const versionRow = this.db
      .prepare('select value from meta where key = ?')
      .get('catalog_version') as MetaRow | undefined;
    const updatedAtRow = this.db
      .prepare('select value from meta where key = ?')
      .get('catalog_updated_at') as MetaRow | undefined;

    if (!versionRow || !updatedAtRow) {
      return null;
    }

    return new CatalogVersion(versionRow.value, updatedAtRow.value);
  }
}
