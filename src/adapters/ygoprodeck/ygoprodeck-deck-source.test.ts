import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DeckSourceError } from './deck-source-error.js';
import {
  parseDeckPage,
  YgoprodeckDeckSource,
} from './ygoprodeck-deck-source.js';

const deckHtml = readFileSync(
  fileURLToPath(new URL('./fixtures/deck-page-739740.html', import.meta.url)),
  'utf8',
);
const DECK_URL = 'https://ygoprodeck.com/deck/ars-magna-elfnote-739740';

function htmlResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/html' },
  });
}

function sum(entries: { copies: number }[]): number {
  return entries.reduce((total, entry) => total + entry.copies, 0);
}

function pageWith(sections: string, heading = ''): string {
  return `<html><body>${heading}${sections}</body></html>`;
}

function section(id: string, ids: number[]): string {
  const links = ids
    .map((n) => `<a class="ygodeckcard" href="/card/?search=${n}"></a>`)
    .join('\r\n');
  return `<div class="deck-output" id="${id}">${links}</div>`;
}

describe('parseDeckPage', () => {
  it('parses the real deck page fixture', () => {
    const deck = parseDeckPage(deckHtml);

    expect(deck.name).toBe('Ars Magna Elfnote');
    expect(deck.main).toHaveLength(24);
    expect(sum(deck.main)).toBe(42);
    expect(deck.main[0]).toEqual({ ref: { id: 13597785 }, copies: 3 });
    expect(deck.extra).toHaveLength(15);
    expect(deck.extra.every((entry) => entry.copies === 1)).toBe(true);
    expect(deck.extra[0]).toEqual({ ref: { id: 5559570 }, copies: 1 });
    expect(deck.side).toHaveLength(11);
    expect(sum(deck.side)).toBe(15);
    expect(deck.side[0]?.ref).toEqual({ id: 49036338 });
  });

  it('decodes HTML entities and trims the deck name', () => {
    const html = pageWith(
      section('main_deck', [1]),
      '<h1 class="x">  Tom &amp; Jerry &quot;Q&quot; &#39;s &lt;3 &gt;  </h1>',
    );

    expect(parseDeckPage(html).name).toBe('Tom & Jerry "Q" \'s <3 >');
  });

  it('returns a null name when there is no h1', () => {
    expect(parseDeckPage(pageWith(section('main_deck', [1]))).name).toBeNull();
  });

  it('accepts id before class and CRLF line endings', () => {
    const html = pageWith(
      '<div id="main_deck" class="deck-output">\r\n<a class="ygodeckcard" href="/card/?search=7">\r\n</a>\r\n<a href="/card/?search=7" class="ygodeckcard"></a></div>\r\n' +
        section('side_deck', [9]),
    );

    const deck = parseDeckPage(html);

    expect(deck.main).toEqual([{ ref: { id: 7 }, copies: 2 }]);
    expect(deck.side).toEqual([{ ref: { id: 9 }, copies: 1 }]);
    expect(deck.extra).toEqual([]);
  });

  it('keeps cards inside their own section only', () => {
    const deck = parseDeckPage(
      pageWith(section('main_deck', [1, 2]) + section('extra_deck', [3])),
    );

    expect(deck.main.map((e) => e.ref)).toEqual([{ id: 1 }, { id: 2 }]);
    expect(deck.extra.map((e) => e.ref)).toEqual([{ id: 3 }]);
  });

  it('throws when there is no main section', () => {
    expect(() => parseDeckPage(pageWith(section('side_deck', [1])))).toThrow(
      DeckSourceError,
    );
  });

  it('throws when the page holds zero cards', () => {
    expect(() => parseDeckPage(pageWith(section('main_deck', [])))).toThrow(
      'no deck found',
    );
  });
});

describe('YgoprodeckDeckSource', () => {
  it('fetches the page with the user agent and parses it', async () => {
    let capturedUrl: string | undefined;
    let capturedHeaders: RequestInit['headers'];
    const source = new YgoprodeckDeckSource({
      fetch: async (input, init) => {
        capturedUrl = String(input);
        capturedHeaders = init?.headers;
        return htmlResponse(deckHtml);
      },
      userAgent: 'yugi-cli/0.1.0',
    });

    const deck = await source.fetchDeck(DECK_URL);

    expect(capturedUrl).toBe(DECK_URL);
    expect(capturedHeaders).toEqual({ 'User-Agent': 'yugi-cli/0.1.0' });
    expect(deck.name).toBe('Ars Magna Elfnote');
  });

  it.each([
    'https://example.com/deck/x',
    'https://ygoprodeck.com/card/x',
    'https://ygoprodeck.com.evil.test/deck/x',
    'ftp://ygoprodeck.com/deck/x',
    'not a url',
  ])('rejects %s before fetching', async (url) => {
    let called = false;
    const source = new YgoprodeckDeckSource({
      fetch: async () => {
        called = true;
        return htmlResponse(deckHtml);
      },
    });

    await expect(source.fetchDeck(url)).rejects.toThrow(
      `unsupported deck URL: ${url}`,
    );
    expect(called).toBe(false);
  });

  it.each([
    'http://ygoprodeck.com/deck/x',
    'https://www.ygoprodeck.com/deck/x/',
    'https://ygoprodeck.com/deck/x?utm=1',
  ])('accepts %s', async (url) => {
    const source = new YgoprodeckDeckSource({
      fetch: async () => htmlResponse(deckHtml),
    });

    await expect(source.fetchDeck(url)).resolves.toBeDefined();
  });

  it('wraps a non-2xx response in DeckSourceError', async () => {
    const source = new YgoprodeckDeckSource({
      fetch: async () => htmlResponse('nope', 503),
    });

    await expect(source.fetchDeck(DECK_URL)).rejects.toThrow(
      'ygoprodeck responded with status 503',
    );
  });

  it('wraps a network error in DeckSourceError with its cause', async () => {
    const cause = new Error('offline');
    const source = new YgoprodeckDeckSource({
      fetch: async () => {
        throw cause;
      },
    });

    const error = await source.fetchDeck(DECK_URL).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DeckSourceError);
    expect((error as DeckSourceError).cause).toBe(cause);
  });

  it('fails with no deck found on an empty page', async () => {
    const source = new YgoprodeckDeckSource({
      fetch: async () => htmlResponse('<html></html>'),
    });

    await expect(source.fetchDeck(DECK_URL)).rejects.toThrow(
      `no deck found at ${DECK_URL}`,
    );
  });
});
