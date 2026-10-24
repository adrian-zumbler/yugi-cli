import { readFile, stat } from 'node:fs/promises';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import {
  type DeckInput,
  InvalidDeckInputError,
  loadDeckList,
} from '../../application/deck-input.js';
import type { DeckSource } from '../../application/ports/deck-source.js';
import type { AnalyzeDeck } from '../../application/use-cases/analyze-deck.js';
import { CardNotFoundError } from '../../application/use-cases/get-card.js';
import type { GetCatalogStatus } from '../../application/use-cases/get-catalog-status.js';
import {
  CatalogEmptyError,
  InvalidSearchQueryError,
} from '../../application/use-cases/search-cards.js';
import { InvalidDeckError } from '../../domain/deck.js';

export interface BuildWebServerDeps {
  version: string;
  analyzeDeck: AnalyzeDeck;
  deckSource: DeckSource;
  getCatalogStatus: GetCatalogStatus;
  /** Directories searched in order for static files. */
  staticRoots: string[];
}

const MAX_BODY_BYTES = 1024 * 1024;

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

function statusFor(error: unknown): number {
  if (error instanceof HttpError) return error.status;
  if (
    error instanceof InvalidDeckInputError ||
    error instanceof InvalidDeckError ||
    error instanceof InvalidSearchQueryError ||
    error instanceof CardNotFoundError ||
    error instanceof CatalogEmptyError
  ) {
    return 400;
  }
  if (error instanceof Error && error.name === 'DeckSourceError') return 502;
  return 500;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      throw new HttpError(413, 'request body exceeds 1 MiB');
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

interface DeckRequest extends DeckInput {
  format?: 'tcg' | 'ocg';
  includeSide?: boolean;
  tags?: Record<string, never>;
}

async function handleDeck(
  deps: BuildWebServerDeps,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  let body: unknown;
  try {
    body = JSON.parse(await readBody(req));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'request body is not valid JSON');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'request body must be a JSON object');
  }
  const { url, ydk, list, deck, ...options } = body as DeckRequest;
  const resolved = await loadDeckList(
    {
      ...(url !== undefined ? { url } : {}),
      ...(ydk !== undefined ? { ydk } : {}),
      ...(list !== undefined ? { list } : {}),
      ...(deck !== undefined ? { deck } : {}),
    },
    deps.deckSource,
  );
  const result = await deps.analyzeDeck.execute({ deck: resolved, ...options });
  sendJson(res, 200, result, { 'Cache-Control': 'no-store' });
}

async function findFile(
  roots: string[],
  relative: string,
): Promise<string | null> {
  for (const root of roots) {
    const base = resolve(root);
    const candidate = resolve(join(base, relative));
    if (candidate !== base && !candidate.startsWith(base + sep)) continue;
    try {
      if ((await stat(candidate)).isFile()) return candidate;
    } catch {
      // not in this root; try the next one
    }
  }
  return null;
}

async function handleStatic(
  deps: BuildWebServerDeps,
  pathname: string,
  res: ServerResponse,
): Promise<void> {
  let relative: string;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(404, 'not found');
  }
  if (relative.includes('\0')) throw new HttpError(404, 'not found');
  if (relative === '/') relative = '/index.html';
  const file = await findFile(deps.staticRoots, `.${relative}`);
  if (file === null) throw new HttpError(404, 'not found');
  const content = await readFile(file);
  res.writeHead(200, {
    'Content-Type':
      CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
  });
  res.end(content);
}

export function createRequestHandler(
  deps: BuildWebServerDeps,
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req, res) => {
    const method = req.method ?? 'GET';
    let pathname = '/';
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      // keep '/'
    }
    const isApi = pathname.startsWith('/api/');
    try {
      if (pathname === '/api/status') {
        if (method !== 'GET') throw new HttpError(405, 'method not allowed');
        sendJson(res, 200, await deps.getCatalogStatus.execute(), {
          'Cache-Control': 'no-store',
        });
      } else if (pathname === '/api/deck') {
        if (method !== 'POST') throw new HttpError(405, 'method not allowed');
        await handleDeck(deps, req, res);
      } else if (isApi) {
        throw new HttpError(404, 'not found');
      } else {
        if (method !== 'GET') throw new HttpError(405, 'method not allowed');
        await handleStatic(deps, pathname, res);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sendJson(
        res,
        statusFor(error),
        { error: message },
        isApi ? { 'Cache-Control': 'no-store' } : {},
      );
    }
  };
}

export function buildWebServer(deps: BuildWebServerDeps): Server {
  const handler = createRequestHandler(deps);
  return createServer((req, res) => {
    void handler(req, res);
  });
}
