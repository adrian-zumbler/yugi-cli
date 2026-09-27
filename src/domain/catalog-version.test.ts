import { describe, expect, it } from 'vitest';
import { CatalogVersion } from './catalog-version.js';

describe('CatalogVersion', () => {
  it('is equal to another instance with the same version and update timestamp', () => {
    const a = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const b = new CatalogVersion('147.17', '2026-09-26 04:02:10');

    expect(a.equals(b)).toBe(true);
  });

  it('is not equal to an instance with a different version', () => {
    const a = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const b = new CatalogVersion('147.18', '2026-09-26 04:02:10');

    expect(a.equals(b)).toBe(false);
  });

  it('is not equal to an instance with a different update timestamp', () => {
    const a = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const b = new CatalogVersion('147.17', '2026-09-27 00:00:00');

    expect(a.equals(b)).toBe(false);
  });
});
