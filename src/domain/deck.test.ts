import { describe, expect, it } from 'vitest';
import {
  deckRefKey,
  InvalidDeckError,
  parseDeckText,
  parseYdk,
} from './deck.js';

describe('deckRefKey', () => {
  it('keys ids by number', () => {
    expect(deckRefKey({ id: 123 })).toBe('id:123');
  });

  it('normalizes names by trimming and lowercasing', () => {
    expect(deckRefKey({ name: '  Elfnote LUCINA ' })).toBe(
      'name:elfnote lucina',
    );
  });
});

describe('parseYdk', () => {
  it('splits ids into main, extra and side sections', () => {
    const deck = parseYdk(
      ['#created by me', '#main', '1', '2', '#extra', '3', '!side', '4'].join(
        '\n',
      ),
    );
    expect(deck).toEqual({
      name: null,
      main: [
        { ref: { id: 1 }, copies: 1 },
        { ref: { id: 2 }, copies: 1 },
      ],
      extra: [{ ref: { id: 3 }, copies: 1 }],
      side: [{ ref: { id: 4 }, copies: 1 }],
    });
  });

  it('accumulates repeated ids on one entry in first-seen order', () => {
    const deck = parseYdk('#main\n5\n6\n5\n5\n');
    expect(deck.main).toEqual([
      { ref: { id: 5 }, copies: 3 },
      { ref: { id: 6 }, copies: 1 },
    ]);
  });

  it('accepts #side and puts headerless ids in main', () => {
    const deck = parseYdk('7\n#side\n8');
    expect(deck.main).toEqual([{ ref: { id: 7 }, copies: 1 }]);
    expect(deck.side).toEqual([{ ref: { id: 8 }, copies: 1 }]);
  });

  it('reads the deck name from a #name comment', () => {
    expect(parseYdk('#name Dark Magician\n#main\n1').name).toBe(
      'Dark Magician',
    );
  });

  it('ignores blank lines and tolerates CRLF and a BOM', () => {
    const deck = parseYdk('﻿#main\r\n1\r\n\r\n#extra\r\n2\r\n');
    expect(deck.main).toEqual([{ ref: { id: 1 }, copies: 1 }]);
    expect(deck.extra).toEqual([{ ref: { id: 2 }, copies: 1 }]);
  });

  it('rejects a non-numeric line with its line number', () => {
    expect(() => parseYdk('#main\n1\nabc')).toThrow(InvalidDeckError);
    expect(() => parseYdk('#main\n1\nabc')).toThrow(/line 3/);
  });

  it('rejects an empty deck', () => {
    expect(() => parseYdk('#main\n#extra\n')).toThrow('deck is empty');
    expect(() => parseYdk('')).toThrow(InvalidDeckError);
  });
});

describe('parseDeckText', () => {
  it.each([
    '3 Elfnote Lucina',
    '3x Elfnote Lucina',
    'x3 Elfnote Lucina',
    'Elfnote Lucina x3',
    'Elfnote Lucina (3)',
  ])('reads the count syntax %j', (line) => {
    expect(parseDeckText(line).main).toEqual([
      { ref: { name: 'Elfnote Lucina' }, copies: 3 },
    ]);
  });

  it('reads a bare name as one copy', () => {
    expect(parseDeckText('  Elfnote Lucina  ').main).toEqual([
      { ref: { name: 'Elfnote Lucina' }, copies: 1 },
    ]);
  });

  it('reads numeric-only lines as ids, with optional copies', () => {
    const deck = parseDeckText('13597785\n3 111\n222 x2');
    expect(deck.main).toEqual([
      { ref: { id: 13597785 }, copies: 1 },
      { ref: { id: 111 }, copies: 3 },
      { ref: { id: 222 }, copies: 2 },
    ]);
  });

  it('switches sections on every supported header style', () => {
    const deck = parseDeckText(
      [
        'Main Deck:',
        'A',
        'extra deck',
        'B',
        '#side',
        'C',
        '#main',
        'D',
        '#extra',
        'E',
        '!side',
        'F',
      ].join('\n'),
    );
    expect(deck.main.map((e) => e.ref)).toEqual([{ name: 'A' }, { name: 'D' }]);
    expect(deck.extra.map((e) => e.ref)).toEqual([
      { name: 'B' },
      { name: 'E' },
    ]);
    expect(deck.side.map((e) => e.ref)).toEqual([{ name: 'C' }, { name: 'F' }]);
  });

  it('ignores # and // comments and blank lines', () => {
    const deck = parseDeckText('# my deck\n// note\n\n2 A\n');
    expect(deck.main).toEqual([{ ref: { name: 'A' }, copies: 2 }]);
  });

  it('accumulates repeated names case-insensitively', () => {
    const deck = parseDeckText('2 Ash Blossom\nash blossom\n');
    expect(deck.main).toEqual([{ ref: { name: 'Ash Blossom' }, copies: 3 }]);
  });

  it('rejects non-positive copies', () => {
    expect(() => parseDeckText('0 A')).toThrow(InvalidDeckError);
    expect(() => parseDeckText('A x0')).toThrow(/line 1/);
  });

  it('rejects an empty deck and tolerates CRLF and a BOM', () => {
    expect(() => parseDeckText('# only comment\n')).toThrow('deck is empty');
    const deck = parseDeckText('﻿2 A\r\n#extra\r\nB\r\n');
    expect(deck.main).toEqual([{ ref: { name: 'A' }, copies: 2 }]);
    expect(deck.extra).toEqual([{ ref: { name: 'B' }, copies: 1 }]);
  });
});
