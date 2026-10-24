import { createRequire } from 'node:module';
import type { DeckSource } from '../../application/ports/deck-source.js';
import type { DeckEntry, DeckList } from '../../domain/deck.js';
import { DeckSourceError } from './deck-source-error.js';

const require = createRequire(import.meta.url);
const packageJson = require('../../../package.json') as { version: string };

export { DeckSourceError } from './deck-source-error.js';

export interface YgoprodeckDeckSourceOptions {
  fetch?: typeof fetch;
  userAgent?: string;
}

const DECK_URL_PATTERN =
  /^https?:\/\/(?:www\.)?ygoprodeck\.com\/deck\/[^\s]+$/i;
const SECTION_START = /<div\b[^>]*\bclass="[^"]*\bdeck-output\b[^"]*"[^>]*>/gi;
const CARD_LINK = /href="\/card\/\?search=(\d+)"/gi;
const H1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i;

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&quot;': '"',
  '&#39;': "'",
  '&lt;': '<',
  '&gt;': '>',
};

function decodeEntities(text: string): string {
  return text.replace(/&(?:amp|quot|#39|lt|gt);/g, (m) => ENTITIES[m] ?? m);
}

function sectionBodies(html: string): Map<string, string> {
  const starts = [...html.matchAll(SECTION_START)];
  const bodies = new Map<string, string>();
  starts.forEach((match, index) => {
    const id = /\bid="([^"]+)"/i.exec(match[0])?.[1];
    if (!id) return;
    const from = (match.index ?? 0) + match[0].length;
    const to = starts[index + 1]?.index ?? html.length;
    bodies.set(id, html.slice(from, to));
  });
  return bodies;
}

function collectEntries(body: string | undefined): DeckEntry[] {
  const entries = new Map<number, DeckEntry>();
  for (const match of (body ?? '').matchAll(CARD_LINK)) {
    const id = Number(match[1]);
    const existing = entries.get(id);
    if (existing) existing.copies += 1;
    else entries.set(id, { ref: { id }, copies: 1 });
  }
  return [...entries.values()];
}

export function parseDeckPage(html: string, location = 'page'): DeckList {
  const bodies = sectionBodies(html);
  const main = collectEntries(bodies.get('main_deck'));
  const extra = collectEntries(bodies.get('extra_deck'));
  const side = collectEntries(bodies.get('side_deck'));

  if (
    !bodies.has('main_deck') ||
    main.length + extra.length + side.length === 0
  ) {
    throw new DeckSourceError(`no deck found at ${location}`);
  }

  const rawName = H1.exec(html)?.[1];
  const name = rawName ? decodeEntities(rawName).trim() : '';
  return { name: name === '' ? null : name, main, extra, side };
}

export class YgoprodeckDeckSource implements DeckSource {
  private readonly fetchFn: typeof fetch;
  private readonly userAgent: string;

  constructor(options: YgoprodeckDeckSourceOptions = {}) {
    this.fetchFn = options.fetch ?? fetch;
    this.userAgent = options.userAgent ?? `yugi-cli/${packageJson.version}`;
  }

  async fetchDeck(url: string): Promise<DeckList> {
    if (!DECK_URL_PATTERN.test(url)) {
      throw new DeckSourceError(`unsupported deck URL: ${url}`);
    }

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        headers: { 'User-Agent': this.userAgent },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new DeckSourceError(
        `failed to reach ygoprodeck: ${message}`,
        error,
      );
    }

    if (!response.ok) {
      throw new DeckSourceError(
        `ygoprodeck responded with status ${response.status}`,
      );
    }

    return parseDeckPage(await response.text(), url);
  }
}
