export type DeckSection = 'main' | 'extra' | 'side';
export const DECK_SECTIONS = ['main', 'extra', 'side'] as const;

export type DeckRef = { id: number } | { name: string };

export interface DeckEntry {
  ref: DeckRef;
  copies: number;
}

export interface DeckList {
  name: string | null;
  main: DeckEntry[];
  extra: DeckEntry[];
  side: DeckEntry[];
}

export class InvalidDeckError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidDeckError';
  }
}

export function deckRefKey(ref: DeckRef): string {
  return 'id' in ref ? `id:${ref.id}` : `name:${ref.name.trim().toLowerCase()}`;
}

class DeckBuilder {
  name: string | null = null;
  private readonly sections: Record<DeckSection, Map<string, DeckEntry>> = {
    main: new Map(),
    extra: new Map(),
    side: new Map(),
  };

  add(section: DeckSection, ref: DeckRef, copies: number): void {
    const entries = this.sections[section];
    const key = deckRefKey(ref);
    const existing = entries.get(key);
    if (existing) {
      existing.copies += copies;
    } else {
      entries.set(key, { ref, copies });
    }
  }

  build(): DeckList {
    const main = [...this.sections.main.values()];
    const extra = [...this.sections.extra.values()];
    const side = [...this.sections.side.values()];
    if (main.length + extra.length + side.length === 0) {
      throw new InvalidDeckError('deck is empty');
    }
    return { name: this.name, main, extra, side };
  }
}

function splitLines(text: string): string[] {
  return text.replace(/^﻿/, '').split(/\r?\n/);
}

function asSection(word: string): DeckSection {
  return word.toLowerCase() as DeckSection;
}

export function parseYdk(text: string): DeckList {
  const builder = new DeckBuilder();
  let section: DeckSection = 'main';
  splitLines(text).forEach((raw, index) => {
    const line = raw.trim();
    if (line === '') return;
    const header = /^[#!](main|extra|side)$/i.exec(line);
    if (header?.[1]) {
      section = asSection(header[1]);
      return;
    }
    const name = /^#name\s+(.+)$/i.exec(line);
    if (name?.[1]) {
      builder.name = name[1].trim();
      return;
    }
    if (line.startsWith('#') || line.startsWith('!')) return;
    if (!/^\d+$/.test(line)) {
      throw new InvalidDeckError(
        `invalid ydk line ${index + 1}: "${line}" is not a card id`,
      );
    }
    builder.add(section, { id: Number(line) }, 1);
  });
  return builder.build();
}

const SECTION_HEADER =
  /^(?:[#!]\s*(main|extra|side)(?:\s+deck)?|(main|extra|side)\s+deck\s*:?|(main|extra|side)\s*:)$/i;

function toRef(text: string): DeckRef {
  const trimmed = text.trim();
  return /^\d+$/.test(trimmed) ? { id: Number(trimmed) } : { name: trimmed };
}

function parseDeckLine(line: string): { ref: DeckRef; copies: number } {
  const patterns: [RegExp, 'name-first' | 'count-first'][] = [
    [/^(.+?)\s+x(\d+)$/i, 'name-first'],
    [/^(.+?)\s*\((\d+)\)$/, 'name-first'],
    [/^(\d+)\s*x?\s+(.+)$/i, 'count-first'],
    [/^x(\d+)\s+(.+)$/i, 'count-first'],
  ];
  for (const [pattern, order] of patterns) {
    const match = pattern.exec(line);
    const first = match?.[1];
    const second = match?.[2];
    if (first === undefined || second === undefined) continue;
    const [label, count] =
      order === 'name-first' ? [first, second] : [second, first];
    return { ref: toRef(label), copies: Number(count) };
  }
  return { ref: toRef(line), copies: 1 };
}

export function parseDeckText(text: string): DeckList {
  const builder = new DeckBuilder();
  let section: DeckSection = 'main';
  splitLines(text).forEach((raw, index) => {
    const line = raw.trim();
    if (line === '') return;
    const header = SECTION_HEADER.exec(line);
    const word = header?.[1] ?? header?.[2] ?? header?.[3];
    if (word) {
      section = asSection(word);
      return;
    }
    if (line.startsWith('#') || line.startsWith('//')) return;
    const { ref, copies } = parseDeckLine(line);
    if (!Number.isSafeInteger(copies) || copies < 1) {
      throw new InvalidDeckError(
        `invalid deck line ${index + 1}: copies must be a positive integer`,
      );
    }
    builder.add(section, ref, copies);
  });
  return builder.build();
}
