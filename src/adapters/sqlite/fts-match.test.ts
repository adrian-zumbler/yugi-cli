import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { buildFtsMatch } from './fts-match.js';

describe('buildFtsMatch', () => {
  it('quotes a single bare word', () => {
    expect(buildFtsMatch('dragon')).toBe('"dragon"');
  });

  it('quotes each whitespace-separated word as its own term (implicit AND)', () => {
    expect(buildFtsMatch('blue eyes')).toBe('"blue" "eyes"');
  });

  it('keeps a quoted phrase together as one term', () => {
    expect(buildFtsMatch('"blue eyes"')).toBe('"blue eyes"');
  });

  it('adds a prefix operator for a trailing * on a bare term', () => {
    expect(buildFtsMatch('drag*')).toBe('"drag"*');
  });

  it('does not treat a trailing * inside a quoted phrase as a prefix operator', () => {
    expect(buildFtsMatch('"drag*"')).toBe('"drag*"');
  });

  it('drops empty tokens from surrounding whitespace', () => {
    expect(buildFtsMatch('  dragon   ')).toBe('"dragon"');
  });

  it('restricts the match to the given column', () => {
    expect(buildFtsMatch('nekroz', { column: 'name' })).toBe(
      '{name} : ("nekroz")',
    );
  });

  it('joins terms with AND by default (implicit, space-separated)', () => {
    expect(buildFtsMatch('blue eyes', { operator: 'and' })).toBe(
      '"blue" "eyes"',
    );
  });

  it('joins terms with OR when operator is "or"', () => {
    expect(buildFtsMatch('blue eyes dragon', { operator: 'or' })).toBe(
      '"blue" OR "eyes" OR "dragon"',
    );
  });

  it('combines OR mode with a column restriction', () => {
    expect(buildFtsMatch('blue eyes', { column: 'name', operator: 'or' })).toBe(
      '{name} : ("blue" OR "eyes")',
    );
  });

  it('returns null for OR mode with empty input, same as AND mode', () => {
    expect(buildFtsMatch('', { operator: 'or' })).toBeNull();
  });

  it('returns null for empty input', () => {
    expect(buildFtsMatch('')).toBeNull();
  });

  it('returns null for whitespace-only input', () => {
    expect(buildFtsMatch('   ')).toBeNull();
  });

  it('returns null when only an empty quoted phrase remains', () => {
    expect(buildFtsMatch('""')).toBeNull();
  });

  it('doubles an inner double quote embedded in a bare term', () => {
    expect(buildFtsMatch('foo"bar')).toBe('"foo""bar"');
  });

  describe('crash safety against a real FTS5 table', () => {
    let db: Database.Database;

    afterEach(() => {
      db?.close();
    });

    function newFtsTable(): Database.Database {
      db = new Database(':memory:');
      db.exec(
        "create virtual table t using fts5(body, tokenize='porter unicode61 remove_diacritics 2');",
      );
      db.prepare('insert into t (rowid, body) values (1, ?)').run(
        'a ritual monster to the hand',
      );
      return db;
    }

    function runMatch(expression: string): unknown[] {
      return db.prepare('select rowid from t where t match ?').all(expression);
    }

    const crashCases: Array<[string, string]> = [
      ['unquoted AND/OR keywords', 'AND OR "'],
      ['a lone asterisk', '*'],
      ['a lone NOT keyword', 'NOT'],
      ['an unbalanced opening quote', '"unterminated'],
      ['a bare colon', ':'],
    ];

    for (const [label, input] of crashCases) {
      it(`does not raise an fts5 syntax error for ${label}`, () => {
        newFtsTable();
        const expression = buildFtsMatch(input);

        if (expression === null) {
          expect(true).toBe(true);
          return;
        }

        expect(() => runMatch(expression)).not.toThrow();
      });
    }
  });
});
