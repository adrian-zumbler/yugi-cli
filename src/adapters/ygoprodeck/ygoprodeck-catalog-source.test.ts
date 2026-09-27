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
});
