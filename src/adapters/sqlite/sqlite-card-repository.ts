import type { CardRepository } from '../../application/ports/card-repository.js';
import { CatalogVersion } from '../../domain/catalog-version.js';
import type { DatabaseHandle } from './database.js';

interface MetaRow {
  value: string;
}

export class SqliteCardRepository implements CardRepository {
  constructor(private readonly handle: DatabaseHandle) {}

  async getStoredVersion(): Promise<CatalogVersion | null> {
    const db = this.handle.open();
    const versionRow = db
      .prepare('select value from meta where key = ?')
      .get('catalog_version') as MetaRow | undefined;
    const updatedAtRow = db
      .prepare('select value from meta where key = ?')
      .get('catalog_updated_at') as MetaRow | undefined;

    if (!versionRow || !updatedAtRow) {
      return null;
    }

    return new CatalogVersion(versionRow.value, updatedAtRow.value);
  }
}
