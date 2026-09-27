import { describe, expect, it } from 'vitest';
import { parseRange } from './parse-range.js';

describe('parseRange', () => {
  it('parses a single number as an exact range', () => {
    expect(parseRange('8')).toEqual({ min: 8, max: 8 });
  });

  it('parses "min-max" as a closed range', () => {
    expect(parseRange('5-8')).toEqual({ min: 5, max: 8 });
  });

  it('parses "min-" as an open-ended minimum', () => {
    expect(parseRange('8-')).toEqual({ min: 8 });
  });

  it('parses "-max" as an open-ended maximum', () => {
    expect(parseRange('-8')).toEqual({ max: 8 });
  });

  it('throws a clear error for a bare dash', () => {
    expect(() => parseRange('-')).toThrow(/invalid range/);
  });

  it('throws a clear error for non-numeric input', () => {
    expect(() => parseRange('abc')).toThrow(/invalid range "abc"/);
  });

  it('throws a clear error for an empty string', () => {
    expect(() => parseRange('')).toThrow(/invalid range/);
  });

  it('throws a clear error for a malformed multi-dash range', () => {
    expect(() => parseRange('1-2-3')).toThrow(/invalid range/);
  });
});
