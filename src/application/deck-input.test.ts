import { describe, expect, it } from 'vitest';
import type { DeckList } from '../domain/deck.js';
import { InvalidDeckInputError, loadDeckList } from './deck-input.js';
import type { DeckSource } from './ports/deck-source.js';

const fetched: DeckList = {
  name: 'Fetched',
  main: [{ ref: { id: 1 }, copies: 3 }],
  extra: [],
  side: [],
};

function fakeSource(calls: string[] = []): DeckSource {
  return {
    fetchDeck: async (url) => {
      calls.push(url);
      return fetched;
    },
  };
}

describe('loadDeckList', () => {
  it('fetches a url through the deck source', async () => {
    const calls: string[] = [];
    const deck = await loadDeckList(
      { url: 'https://ygoprodeck.com/deck/x-1' },
      fakeSource(calls),
    );
    expect(deck).toBe(fetched);
    expect(calls).toEqual(['https://ygoprodeck.com/deck/x-1']);
  });

  it('parses ydk text', async () => {
    const deck = await loadDeckList(
      { ydk: '#main\n4731783\n4731783\n#extra\n!side\n' },
      fakeSource(),
    );
    expect(deck.main).toEqual([{ ref: { id: 4731783 }, copies: 2 }]);
  });

  it('parses plain list text', async () => {
    const deck = await loadDeckList(
      { list: '3 Ash Blossom & Joyous Spring' },
      fakeSource(),
    );
    expect(deck.main).toEqual([
      { ref: { name: 'Ash Blossom & Joyous Spring' }, copies: 3 },
    ]);
  });

  it('maps a structured deck, defaulting copies to 1 and sections to empty', async () => {
    const deck = await loadDeckList(
      {
        deck: {
          name: 'S',
          main: [{ id: 1, copies: 2 }, { name: 'A' }],
          side: [{ id: 9 }],
        },
      },
      fakeSource(),
    );
    expect(deck).toEqual({
      name: 'S',
      main: [
        { ref: { id: 1 }, copies: 2 },
        { ref: { name: 'A' }, copies: 1 },
      ],
      extra: [],
      side: [{ ref: { id: 9 }, copies: 1 }],
    });
  });

  it.each([[{}], [{ ydk: '#main\n1\n', list: '1 A' }]])(
    'rejects %j without exactly one source',
    async (input) => {
      await expect(loadDeckList(input, fakeSource())).rejects.toThrow(
        new InvalidDeckInputError(
          'deck input requires exactly one of "url", "ydk", "list", or "deck"',
        ),
      );
    },
  );

  it('rejects an entry with both id and name, naming the section', async () => {
    const promise = loadDeckList(
      { deck: { main: [], extra: [{ id: 1, name: 'A' }] } },
      fakeSource(),
    );
    await expect(promise).rejects.toBeInstanceOf(InvalidDeckInputError);
    await expect(promise).rejects.toThrow(
      'extra entries require exactly one of "id" or "name"',
    );
  });

  it.each([0, -1, 1.5])('rejects copies %s', async (copies) => {
    await expect(
      loadDeckList({ deck: { main: [{ id: 1, copies }] } }, fakeSource()),
    ).rejects.toThrow('main entries require "copies" to be a positive integer');
  });
});
