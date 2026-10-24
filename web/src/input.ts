import type { DeckRequest, DeckRole } from './api.js';

export type DeckInput = Pick<DeckRequest, 'url' | 'ydk' | 'list'>;

/** A `.ydk` has a `#main` header, or `#` comment lines followed by card ids. */
function looksLikeYdk(text: string): boolean {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '');
  if (lines.some((l) => /^#main$/i.test(l))) return true;
  return lines.length > 1 && lines[0]?.startsWith('#') === true
    ? lines.slice(1).some((l) => /^\d+$/.test(l))
    : false;
}

export function detectInput(text: string, url: string): DeckInput {
  const trimmedUrl = url.trim();
  if (trimmedUrl !== '') return { url: trimmedUrl };
  return looksLikeYdk(text) ? { ydk: text } : { list: text };
}

export function parseTags(text: string): Record<string, DeckRole> {
  const tags: Record<string, DeckRole> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    const at = line.lastIndexOf('=');
    if (at <= 0 || at === line.length - 1) {
      throw new Error(`invalid tag "${line}": expected Card=role`);
    }
    tags[line.slice(0, at).trim()] = line.slice(at + 1).trim() as DeckRole;
  }
  return tags;
}
