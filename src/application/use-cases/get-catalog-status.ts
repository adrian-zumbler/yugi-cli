import type { CatalogVersion } from '../../domain/catalog-version.js';
import type { CardCatalogSource } from '../ports/card-catalog-source.js';
import type { CardRepository } from '../ports/card-repository.js';
import type {
  CardVectorStore,
  VectorIndexStatus,
} from '../ports/card-vector-store.js';

export type CatalogStatusState = 'not-synced' | 'up-to-date' | 'outdated';

export interface GetCatalogStatusDeps {
  source: CardCatalogSource;
  repository: CardRepository;
  vectorStore: CardVectorStore;
}

export interface LocalCatalogStatus {
  version: CatalogVersion;
  cardCount: number;
}

export interface GetCatalogStatusResult {
  remote: CatalogVersion;
  local: LocalCatalogStatus | null;
  state: CatalogStatusState;
  vectors: VectorIndexStatus | null;
}

export class GetCatalogStatus {
  constructor(private readonly deps: GetCatalogStatusDeps) {}

  async execute(): Promise<GetCatalogStatusResult> {
    const remote = await this.deps.source.fetchVersion();
    const storedVersion = await this.deps.repository.getStoredVersion();
    const state = computeState(remote, storedVersion);
    const vectors = await this.deps.vectorStore.status();

    if (storedVersion === null) {
      return { remote, local: null, state, vectors };
    }

    const cardCount = await this.deps.repository.countCards();

    return {
      remote,
      local: { version: storedVersion, cardCount },
      state,
      vectors,
    };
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
