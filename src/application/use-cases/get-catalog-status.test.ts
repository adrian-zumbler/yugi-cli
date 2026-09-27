import { describe, expect, it } from 'vitest';
import { CatalogVersion } from '../../domain/catalog-version.js';
import type { CardCatalogSource } from '../ports/card-catalog-source.js';
import type { CardRepository } from '../ports/card-repository.js';
import { GetCatalogStatus } from './get-catalog-status.js';

function fakeSource(remote: CatalogVersion): CardCatalogSource {
  return { fetchVersion: async () => remote, fetchCatalog: async () => [] };
}

function fakeRepository(local: CatalogVersion | null): CardRepository {
  return {
    getStoredVersion: async () => local,
    replaceAll: async () => {},
    countCards: async () => 0,
  };
}

describe('GetCatalogStatus', () => {
  it('returns the remote catalog version reported by the source', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const useCase = new GetCatalogStatus({
      source: fakeSource(remote),
      repository: fakeRepository(null),
    });

    const result = await useCase.execute();

    expect(result.remote).toEqual(remote);
  });

  it('reports state not-synced when the catalog was never synced locally', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const useCase = new GetCatalogStatus({
      source: fakeSource(remote),
      repository: fakeRepository(null),
    });

    const result = await useCase.execute();

    expect(result.local).toBeNull();
    expect(result.state).toBe('not-synced');
  });

  it('reports state up-to-date when the local version matches the remote version', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const local = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const useCase = new GetCatalogStatus({
      source: fakeSource(remote),
      repository: fakeRepository(local),
    });

    const result = await useCase.execute();

    expect(result.local).toEqual(local);
    expect(result.state).toBe('up-to-date');
  });

  it('reports state outdated when the local version differs from the remote version', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const local = new CatalogVersion('147.16', '2026-09-25 00:00:00');
    const useCase = new GetCatalogStatus({
      source: fakeSource(remote),
      repository: fakeRepository(local),
    });

    const result = await useCase.execute();

    expect(result.state).toBe('outdated');
  });
});
