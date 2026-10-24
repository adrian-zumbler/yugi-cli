import type { NumericRange, SearchQuery } from '../../domain/search-query.js';

export interface BuiltQuery {
  sql: string;
  params: unknown[];
}

export interface SearchSql {
  count: BuiltQuery;
  page: BuiltQuery;
}

// Name and archetype hits outrank incidental description hits; description,
// race, and type are secondary signals.
const BM25_WEIGHTS = '10.0, 1.0, 5.0, 2.0, 2.0';

/**
 * Builds the parameterized `count` and `page` SQL statements for a
 * {@link SearchQuery}. `matchExpression` is a value already produced by
 * `buildFtsMatch` (or `null` when the query has no text/name term); this
 * function never touches raw user text itself.
 */
export function buildSearchSql(
  query: SearchQuery,
  matchExpression: string | null,
): SearchSql {
  const { clauses, params } = buildFilterClauses(query);
  let from: string;
  let orderBy: string;

  if (matchExpression !== null) {
    from = 'cards_fts f join cards c on c.id = f.rowid';
    clauses.unshift('cards_fts match ?');
    params.unshift(matchExpression);
    orderBy = `bm25(cards_fts, ${BM25_WEIGHTS}), c.name collate nocase, c.id`;
  } else {
    from = 'cards c';
    orderBy = 'c.name collate nocase, c.id';
  }

  const where = clauses.length > 0 ? ` where ${clauses.join(' and ')}` : '';

  return {
    count: {
      sql: `select count(*) as count from ${from}${where}`,
      params: [...params],
    },
    page: {
      sql: `select c.* from ${from}${where} order by ${orderBy} limit ? offset ?`,
      params: [...params, query.limit, query.offset],
    },
  };
}

function buildFilterClauses(query: SearchQuery): {
  clauses: string[];
  params: unknown[];
} {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (query.ids !== undefined) {
    if (query.ids.length === 0) {
      // An explicit empty id set means "match nothing", not "unrestricted".
      clauses.push('1 = 0');
    } else {
      clauses.push(`c.id in (${query.ids.map(() => '?').join(', ')})`);
      params.push(...query.ids);
    }
  }

  addInClause(clauses, params, 'c.type', query.type);
  addInClause(clauses, params, 'c.frame_type', query.frameType);
  addInClause(clauses, params, 'c.race', query.race);
  addInClause(clauses, params, 'c.attribute', query.attribute);

  if (query.archetype !== undefined) {
    clauses.push('c.archetype = ? collate nocase');
    params.push(query.archetype);
  }

  addRangeClauses(clauses, params, 'c.level', query.level);
  addRangeClauses(clauses, params, 'c.atk', query.atk);
  addRangeClauses(clauses, params, 'c.def', query.def);
  addRangeClauses(clauses, params, 'c.link_value', query.linkValue);
  addRangeClauses(clauses, params, 'c.pendulum_scale', query.pendulumScale);

  if (query.format !== undefined) {
    clauses.push('exists (select 1 from json_each(c.formats) where value = ?)');
    params.push(query.format);
  }

  if (query.banTcg !== undefined) {
    clauses.push('c.ban_tcg = ?');
    params.push(query.banTcg);
  }

  if (query.banOcg !== undefined) {
    clauses.push('c.ban_ocg = ?');
    params.push(query.banOcg);
  }

  if (query.hasEffect !== undefined) {
    clauses.push('c.has_effect = ?');
    params.push(query.hasEffect ? 1 : 0);
  }

  if (query.genericMaterial !== undefined) {
    clauses.push('c.generic_material = ?');
    params.push(query.genericMaterial ? 1 : 0);
  }

  return { clauses, params };
}

function addInClause(
  clauses: string[],
  params: unknown[],
  column: string,
  values: string[] | undefined,
): void {
  if (!values || values.length === 0) {
    return;
  }
  clauses.push(`${column} in (${values.map(() => '?').join(', ')})`);
  params.push(...values);
}

function addRangeClauses(
  clauses: string[],
  params: unknown[],
  column: string,
  range: NumericRange | undefined,
): void {
  if (!range) {
    return;
  }
  if (range.min !== undefined) {
    clauses.push(`${column} >= ?`);
    params.push(range.min);
  }
  if (range.max !== undefined) {
    clauses.push(`${column} <= ?`);
    params.push(range.max);
  }
}
