/**
 * Turns one CLI argument into a full-text query fragment that keeps its
 * words together as a phrase, so ordinary shell quoting is enough to search
 * for a phrase (`search "ritual monster" hand`) instead of requiring
 * double-escaped quotes.
 *
 * - An argument with no whitespace passes through unchanged (so a bare term
 *   or a `nekr*` prefix keeps working).
 * - An argument that already starts and ends with `"` is assumed to already
 *   be an explicit quoted phrase and passes through unchanged.
 * - Any other argument containing whitespace has its inner `"` characters
 *   removed (FTS5's tokenizer does not support escaping them inside a
 *   phrase) and is wrapped in `"..."`.
 *
 * The query language itself (quoting, prefix `*`, safety) stays entirely in
 * `fts-match.ts`'s `buildFtsMatch`; this only shapes the CLI argument before
 * it reaches that layer.
 */
export function phraseArgument(value: string): string {
  const isAlreadyQuotedPhrase =
    value.length >= 2 && value.startsWith('"') && value.endsWith('"');
  if (isAlreadyQuotedPhrase) {
    return value;
  }

  if (!/\s/.test(value)) {
    return value;
  }

  return `"${value.replace(/"/g, '')}"`;
}
