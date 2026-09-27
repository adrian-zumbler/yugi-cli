import { describe, expect, it } from 'vitest';
import { CatalogVersion } from '../../domain/catalog-version.js';
import type { CardCatalogSource } from '../ports/card-catalog-source.js';
import { GetCatalogStatus } from './get-catalog-status.js';

describe('GetCatalogStatus', () => {
  it('returns the remote catalog version reported by the source', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const source: CardCatalogSource = {
      fetchVersion: async () => remote,
    };
    const useCase = new GetCatalogStatus({ source });

    const result = await useCase.execute();

    expect(result.remote).toEqual(remote);
  });
});
