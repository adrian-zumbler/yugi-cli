import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CatalogSourceError,
  YgoprodeckCatalogSource,
} from './ygoprodeck-catalog-source.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const fixturePath = fileURLToPath(
  new URL('./fixtures/catalog-sample.json', import.meta.url),
);
const catalogFixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as {
  data: unknown[];
};

describe('YgoprodeckCatalogSource', () => {
  it('requests checkDBVer.php with the configured base URL and user agent', async () => {
    let capturedUrl: string | undefined;
    let capturedHeaders: RequestInit['headers'];
    const fakeFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = init?.headers;
      return jsonResponse([
        { database_version: '147.17', last_update: '2026-09-26 04:02:10' },
      ]);
    };

    const source = new YgoprodeckCatalogSource({
      fetch: fakeFetch,
      baseUrl: 'https://example.test/api/v7',
      userAgent: 'yugi-cli/0.1.0',
    });

    await source.fetchVersion();

    expect(capturedUrl).toBe('https://example.test/api/v7/checkDBVer.php');
    expect(capturedHeaders).toEqual({ 'User-Agent': 'yugi-cli/0.1.0' });
  });

  it('parses a successful response into a CatalogVersion', async () => {
    const source = new YgoprodeckCatalogSource({
      fetch: async () =>
        jsonResponse([
          { database_version: '147.17', last_update: '2026-09-26 04:02:10' },
        ]),
    });

    const version = await source.fetchVersion();

    expect(version.version).toBe('147.17');
    expect(version.updatedAt).toBe('2026-09-26 04:02:10');
  });

  it('throws CatalogSourceError when the response is not ok', async () => {
    const source = new YgoprodeckCatalogSource({
      fetch: async () => jsonResponse({ error: 'nope' }, 503),
    });

    await expect(source.fetchVersion()).rejects.toBeInstanceOf(
      CatalogSourceError,
    );
  });

  it('throws CatalogSourceError when the response body has an unexpected shape', async () => {
    const source = new YgoprodeckCatalogSource({
      fetch: async () => jsonResponse({ unexpected: true }),
    });

    await expect(source.fetchVersion()).rejects.toBeInstanceOf(
      CatalogSourceError,
    );
  });

  it('throws CatalogSourceError when a 200 response body is not valid JSON', async () => {
    const source = new YgoprodeckCatalogSource({
      fetch: async () =>
        new Response('<html>not json</html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
    });

    await expect(source.fetchVersion()).rejects.toBeInstanceOf(
      CatalogSourceError,
    );
  });

  it('throws CatalogSourceError when the fetch call itself rejects', async () => {
    const source = new YgoprodeckCatalogSource({
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
    });

    await expect(source.fetchVersion()).rejects.toBeInstanceOf(
      CatalogSourceError,
    );
  });

  describe('fetchCatalog', () => {
    it('requests cardinfo.php?misc=yes and parses every card in the response', async () => {
      let capturedUrl: string | undefined;
      const source = new YgoprodeckCatalogSource({
        fetch: async (input) => {
          capturedUrl = String(input);
          return jsonResponse(catalogFixture);
        },
        baseUrl: 'https://example.test/api/v7',
      });

      const cards = await source.fetchCatalog();

      expect(capturedUrl).toBe(
        'https://example.test/api/v7/cardinfo.php?misc=yes',
      );
      expect(cards).toHaveLength(catalogFixture.data.length);
      expect(cards[0]?.name).toBe('A Bao A Qu, the Lightless Shadow');
    });

    it('throws CatalogSourceError when the response is not ok', async () => {
      const source = new YgoprodeckCatalogSource({
        fetch: async () => jsonResponse({ error: 'nope' }, 503),
      });

      await expect(source.fetchCatalog()).rejects.toBeInstanceOf(
        CatalogSourceError,
      );
    });

    it('throws CatalogSourceError when a 200 response body is not valid JSON', async () => {
      const source = new YgoprodeckCatalogSource({
        fetch: async () =>
          new Response('<html>not json</html>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          }),
      });

      await expect(source.fetchCatalog()).rejects.toBeInstanceOf(
        CatalogSourceError,
      );
    });

    it('throws CatalogSourceError when `data` is not an array', async () => {
      const source = new YgoprodeckCatalogSource({
        fetch: async () => jsonResponse({ data: 'not-an-array' }),
      });

      await expect(source.fetchCatalog()).rejects.toBeInstanceOf(
        CatalogSourceError,
      );
    });

    it('throws CatalogSourceError when the fetch call itself rejects', async () => {
      const source = new YgoprodeckCatalogSource({
        fetch: async () => {
          throw new TypeError('fetch failed');
        },
      });

      await expect(source.fetchCatalog()).rejects.toBeInstanceOf(
        CatalogSourceError,
      );
    });
  });
});
