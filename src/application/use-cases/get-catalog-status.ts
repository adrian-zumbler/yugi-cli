import type { CatalogVersion } from '../../domain/catalog-version.js';
import type { CardCatalogSource } from '../ports/card-catalog-source.js';
import type { CardRepository } from '../ports/card-repository.js';

export type CatalogStatusState = 'not-synced' | 'up-to-date' | 'outdated';

export interface GetCatalogStatusDeps {
  source: CardCatalogSource;
  repository: CardRepository;
}

export interface GetCatalogStatusResult {
  remote: CatalogVersion;
  local: CatalogVersion | null;
  state: CatalogStatusState;
}

export class GetCatalogStatus {
  constructor(private readonly deps: GetCatalogStatusDeps) {}

  async execute(): Promise<GetCatalogStatusResult> {
    const remote = await this.deps.source.fetchVersion();
    const local = await this.deps.repository.getStoredVersion();
    const state = computeState(remote, local);

    return { remote, local, state };
  }
}

function computeState(
  remote: CatalogVersion,
  local: CatalogVersion | null,
): CatalogStatusState {
  if (!local) {
    return 'not-synced';
  }

  return remote.equals(local) ? 'up-to-date' : 'outdated';
}
