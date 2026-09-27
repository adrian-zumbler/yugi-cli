import { createRequire } from 'node:module';
import type { CardCatalogSource } from '../../application/ports/card-catalog-source.js';
import type { Card } from '../../domain/card.js';
import { CatalogVersion } from '../../domain/catalog-version.js';
import { CatalogSourceError } from './catalog-source-error.js';
import { parseCatalogCard } from './parse-catalog-card.js';

const require = createRequire(import.meta.url);
const packageJson = require('../../../package.json') as { version: string };

export { CatalogSourceError } from './catalog-source-error.js';

export interface YgoprodeckCatalogSourceOptions {
  fetch?: typeof fetch;
  baseUrl?: string;
  userAgent?: string;
}

interface CheckDbVerResponseItem {
  database_version: string;
  last_update: string;
}

function isValidCheckDbVerBody(
  body: unknown,
): body is CheckDbVerResponseItem[] {
  return (
    Array.isArray(body) &&
    body.length > 0 &&
    typeof body[0]?.database_version === 'string' &&
    typeof body[0]?.last_update === 'string'
  );
}

export class YgoprodeckCatalogSource implements CardCatalogSource {
  private readonly fetchFn: typeof fetch;
  private readonly baseUrl: string;
  private readonly userAgent: string;

  constructor(options: YgoprodeckCatalogSourceOptions = {}) {
    this.fetchFn = options.fetch ?? fetch;
    this.baseUrl = options.baseUrl ?? 'https://db.ygoprodeck.com/api/v7';
    this.userAgent = options.userAgent ?? `yugi-cli/${packageJson.version}`;
  }

  async fetchVersion(): Promise<CatalogVersion> {
    const body = await this.getJson(`${this.baseUrl}/checkDBVer.php`);

    if (!isValidCheckDbVerBody(body)) {
      throw new CatalogSourceError(
        'YGOPRODeck API returned an unexpected response body shape',
      );
    }

    const [entry] = body;
    if (!entry) {
      throw new CatalogSourceError(
        'YGOPRODeck API returned an unexpected response body shape',
      );
    }

    return new CatalogVersion(entry.database_version, entry.last_update);
  }

  async fetchCatalog(): Promise<Card[]> {
    const body = await this.getJson(`${this.baseUrl}/cardinfo.php?misc=yes`);

    if (
      typeof body !== 'object' ||
      body === null ||
      !Array.isArray((body as { data?: unknown }).data)
    ) {
      throw new CatalogSourceError(
        'YGOPRODeck API returned an unexpected response body shape',
      );
    }

    return (body as { data: unknown[] }).data.map((entry, index) =>
      parseCatalogCard(entry, index),
    );
  }

  private async getJson(url: string): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchFn(url, {
        headers: { 'User-Agent': this.userAgent },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new CatalogSourceError(
        `Failed to reach the YGOPRODeck API: ${message}`,
        error,
      );
    }

    if (!response.ok) {
      throw new CatalogSourceError(
        `YGOPRODeck API responded with status ${response.status}`,
      );
    }

    try {
      return await response.json();
    } catch (error) {
      throw new CatalogSourceError(
        'YGOPRODeck API returned an invalid JSON body',
        error,
      );
    }
  }
}
