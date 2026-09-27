/**
 * Turns raw user search text into a safe SQLite FTS5 `MATCH` expression.
 *
 * Every token is emitted as a quoted FTS string, so unsanitized input (stray
 * `AND`/`OR`/`NOT` keywords, bare `*`, unbalanced quotes) can never produce
 * an `fts5: syntax error` — it is treated as literal text instead of query
 * syntax. This is the only place user text is allowed to influence FTS
 * query structure.
 */

const TOKEN_PATTERN = /"[^"]*"|\S+/g;

function quoteFtsString(content: string): string {
  return `"${content.replace(/"/g, '""')}"`;
}

export interface BuildFtsMatchOptions {
  /** Restricts the whole expression to this column via `{column} : (...)`. */
  column?: 'name';
  /** How terms combine: `'and'` (default, FTS5's implicit AND) or `'or'`. */
  operator?: 'and' | 'or';
}

/**
 * Builds a `MATCH` expression from `input`.
 *
 * - Whitespace-separated words each become their own quoted term, joined by
 *   `options.operator` (`'and'`, the default — FTS5's implicit AND, plain
 *   space-separated terms — or `'or'`, explicit `OR`).
 * - `"quoted phrases"` are kept together as one term.
 * - A trailing `*` on a bare (non-quoted) term becomes a prefix query
 *   (`term*` -> `"term"*`); `*` inside a quoted phrase is literal text.
 * - When `options.column` is given, the whole expression is restricted to
 *   that column via `{column} : (...)`.
 * - Returns `null` when no usable term remains (empty input, whitespace
 *   only, or only empty quoted phrases), so callers can skip the `MATCH`
 *   clause entirely.
 */
export function buildFtsMatch(
  input: string,
  options: BuildFtsMatchOptions = {},
): string | null {
  const { column, operator = 'and' } = options;
  const rawTokens = input.match(TOKEN_PATTERN) ?? [];
  const terms: string[] = [];

  for (const raw of rawTokens) {
    const isQuotedPhrase =
      raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"');

    if (isQuotedPhrase) {
      const content = raw.slice(1, -1);
      if (content.length === 0) {
        continue;
      }
      terms.push(quoteFtsString(content));
      continue;
    }

    if (raw.length > 1 && raw.endsWith('*')) {
      const stem = raw.slice(0, -1);
      terms.push(`${quoteFtsString(stem)}*`);
      continue;
    }

    terms.push(quoteFtsString(raw));
  }

  if (terms.length === 0) {
    return null;
  }

  const expression = terms.join(operator === 'or' ? ' OR ' : ' ');
  return column ? `{${column}} : (${expression})` : expression;
}
