import type { NumericRange } from '../../domain/search-query.js';

const RANGE_PATTERN = /^(\d+)?-(\d+)?$/;

/**
 * Parses a CLI range argument into a {@link NumericRange}: `"n"` (exact),
 * `"min-max"`, `"min-"` (open-ended maximum), or `"-max"` (open-ended
 * minimum). Throws a clear `Error` for anything else, which command actions
 * report through the ordinary error contract (one stderr line, exit 1).
 */
export function parseRange(input: string): NumericRange {
  if (/^\d+$/.test(input)) {
    const value = Number(input);
    return { min: value, max: value };
  }

  const match = input.match(RANGE_PATTERN);
  if (match) {
    const [, minText, maxText] = match;
    if (minText !== undefined || maxText !== undefined) {
      const range: NumericRange = {};
      if (minText !== undefined) {
        range.min = Number(minText);
      }
      if (maxText !== undefined) {
        range.max = Number(maxText);
      }
      return range;
    }
  }

  throw new Error(
    `invalid range "${input}": expected "n", "min-max", "min-", or "-max"`,
  );
}
