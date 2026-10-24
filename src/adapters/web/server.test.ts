import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DeckSource } from '../../application/ports/deck-source.js';
import type {
  AnalyzeDeck,
  AnalyzeDeckInput,
  AnalyzeDeckResult,
} from '../../application/use-cases/analyze-deck.js';
import { CardNotFoundError } from '../../application/use-cases/get-card.js';
import type { GetCatalogStatus } from '../../application/use-cases/get-catalog-status.js';
import { CatalogEmptyError } from '../../application/use-cases/search-cards.js';
import { InvalidDeckError } from '../../domain/deck.js';
import { type BuildWebServerDeps, buildWebServer } from './server.js';

const RESULT = { format: 'tcg', includeSide: false } as AnalyzeDeckResult;
const STATUS = { state: 'up-to-date' };

let root: string;
let server: ReturnType<typeof buildWebServer>;
let base: string;
const received: AnalyzeDeckInput[] = [];
let analyze: (input: AnalyzeDeckInput) => Promise<AnalyzeDeckResult>;
let fetchDeck: DeckSource['fetchDeck'];

async function start(): Promise<void> {
  const deps: BuildWebServerDeps = {
    version: '0.0.0',
    analyzeDeck: {
      execute: (input: AnalyzeDeckInput) => analyze(input),
    } as unknown as AnalyzeDeck,
    deckSource: { fetchDeck: (url) => fetchDeck(url) },
    getCatalogStatus: {
      execute: async () => STATUS,
    } as unknown as GetCatalogStatus,
    staticRoots: [join(root, 'missing'), root],
  };
  server = buildWebServer(deps);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function post(body: string, path = '/api/deck') {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'yugi-web-'));
  writeFileSync(join(root, 'index.html'), '<h1>portal</h1>');
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src', 'app.js'), 'export {};');
  writeFileSync(join(root, 'blob.xyz'), 'x');
  received.length = 0;
  analyze = async (input) => {
    received.push(input);
    return RESULT;
  };
  fetchDeck = async () => {
    throw new Error('not used');
  };
  await start();
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('web server API', () => {
  it('GET /api/status returns the catalog status as no-store JSON', async () => {
    const res = await fetch(`${base}/api/status`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual(STATUS);
  });

  it('POST /api/deck resolves the deck input and forwards options', async () => {
    const res = await post(
      JSON.stringify({
        ydk: '#main\n4731783\n#extra\n!side\n',
        format: 'ocg',
        includeSide: true,
        tags: { A: 'starter' },
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(RESULT);
    expect(received).toHaveLength(1);
    expect(received[0]?.deck.main).toEqual([
      { ref: { id: 4731783 }, copies: 1 },
    ]);
    expect(received[0]).toMatchObject({
      format: 'ocg',
      includeSide: true,
      tags: { A: 'starter' },
    });
  });

  it('returns 400 for invalid JSON', async () => {
    const res = await post('{nope');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'request body is not valid JSON',
    });
  });

  it('returns 413 when the body exceeds 1 MiB', async () => {
    const res = await post(
      JSON.stringify({ list: 'x'.repeat(1024 * 1024 + 1) }),
    );
    expect(res.status).toBe(413);
  });

  it('returns 400 for a missing deck source', async () => {
    const res = await post('{}');
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toContain(
      'exactly one of',
    );
  });

  it.each([
    ['InvalidDeckError', new InvalidDeckError('deck is empty'), 400],
    ['CardNotFoundError', new CardNotFoundError('Nope'), 400],
    ['CatalogEmptyError', new CatalogEmptyError(), 400],
  ])('maps %s to %i', async (_name, error, status) => {
    analyze = async () => {
      throw error;
    };
    const res = await post(JSON.stringify({ ydk: '#main\n1\n' }));
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: error.message });
  });

  it('maps a DeckSourceError by name to 502', async () => {
    fetchDeck = async () => {
      const error = new Error('upstream down');
      error.name = 'DeckSourceError';
      throw error;
    };
    const res = await post(JSON.stringify({ url: 'https://x' }));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'upstream down' });
  });

  it('maps an unknown error to 500', async () => {
    analyze = async () => {
      throw new Error('boom');
    };
    const res = await post(JSON.stringify({ ydk: '#main\n1\n' }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'boom' });
  });

  it('returns 404 JSON for an unknown api route and 405 for wrong methods', async () => {
    const unknown = await fetch(`${base}/api/nope`);
    expect(unknown.status).toBe(404);
    expect(unknown.headers.get('content-type')).toContain('application/json');
    expect((await fetch(`${base}/api/deck`)).status).toBe(405);
    expect((await post('{}', '/api/status')).status).toBe(405);
  });
});

describe('web server static files', () => {
  it('serves index.html at / from the first root that has it', async () => {
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toBe('<h1>portal</h1>');
  });

  it('serves nested files with their content type', async () => {
    const res = await fetch(`${base}/src/app.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/javascript');
  });

  it('falls back to octet-stream for unknown extensions', async () => {
    const res = await fetch(`${base}/blob.xyz`);
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
  });

  it('returns 404 for missing files', async () => {
    expect((await fetch(`${base}/nope.css`)).status).toBe(404);
  });

  it('returns 404 when no root has index.html', async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    root = mkdtempSync(join(tmpdir(), 'yugi-web-empty-'));
    await start();
    expect((await fetch(`${base}/`)).status).toBe(404);
  });

  it.each(['/../secret.txt', '/%2e%2e/secret.txt', '/src/%2e%2e/%2e%2e/x'])(
    'rejects traversal %s',
    async (path) => {
      // raw socket path so fetch does not normalize the dots away
      const url = new URL(base);
      const { request } = await import('node:http');
      const status = await new Promise<number>((resolve, reject) => {
        const req = request(
          { host: url.hostname, port: url.port, path, method: 'GET' },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          },
        );
        req.on('error', reject);
        req.end();
      });
      expect(status).toBe(404);
    },
  );

  it('returns 405 for non-GET on static paths', async () => {
    expect((await post('{}', '/')).status).toBe(405);
  });
});
