import {
  type DeckEntry,
  type DeckList,
  parseDeckText,
  parseYdk,
} from '../domain/deck.js';
import type { DeckSource } from './ports/deck-source.js';

export interface DeckInputEntry {
  id?: number;
  name?: string;
  copies?: number;
}

export interface DeckInput {
  url?: string;
  ydk?: string;
  list?: string;
  deck?: {
    name?: string | null;
    main: DeckInputEntry[];
    extra?: DeckInputEntry[];
    side?: DeckInputEntry[];
  };
}

export class InvalidDeckInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidDeckInputError';
  }
}

function toDeckEntries(
  section: string,
  entries: DeckInputEntry[],
): DeckEntry[] {
  return entries.map((entry) => {
    if ((entry.id === undefined) === (entry.name === undefined)) {
      throw new InvalidDeckInputError(
        `${section} entries require exactly one of "id" or "name"`,
      );
    }
    const copies = entry.copies ?? 1;
    if (!Number.isInteger(copies) || copies < 1) {
      throw new InvalidDeckInputError(
        `${section} entries require "copies" to be a positive integer`,
      );
    }
    return {
      ref:
        entry.id !== undefined
          ? { id: entry.id }
          : { name: entry.name as string },
      copies,
    };
  });
}

/** Resolves exactly one deck source (url, ydk, list or structured deck) into a `DeckList`. */
export async function loadDeckList(
  input: DeckInput,
  deckSource: DeckSource,
): Promise<DeckList> {
  const { url, ydk, list, deck } = input;
  const given = [url, ydk, list, deck].filter((v) => v !== undefined);
  if (given.length !== 1) {
    throw new InvalidDeckInputError(
      'deck input requires exactly one of "url", "ydk", "list", or "deck"',
    );
  }
  if (url !== undefined) return deckSource.fetchDeck(url);
  if (ydk !== undefined) return parseYdk(ydk);
  if (list !== undefined) return parseDeckText(list);
  const structured = deck as NonNullable<DeckInput['deck']>;
  return {
    name: structured.name ?? null,
    main: toDeckEntries('main', structured.main),
    extra: toDeckEntries('extra', structured.extra ?? []),
    side: toDeckEntries('side', structured.side ?? []),
  };
}
