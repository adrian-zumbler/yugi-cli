import type { CatalogVersion } from '../../domain/catalog-version.js';
import type { CardCatalogSource } from '../ports/card-catalog-source.js';

export interface GetCatalogStatusDeps {
  source: CardCatalogSource;
}

export interface GetCatalogStatusResult {
  remote: CatalogVersion;
}

export class GetCatalogStatus {
  constructor(private readonly deps: GetCatalogStatusDeps) {}

  async execute(): Promise<GetCatalogStatusResult> {
    const remote = await this.deps.source.fetchVersion();

    return { remote };
  }
}
