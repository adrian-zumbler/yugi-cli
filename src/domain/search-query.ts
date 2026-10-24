import type { Card } from './card.js';

/** An inclusive numeric range. Either bound may be omitted (open-ended). */
export interface NumericRange {
  min?: number;
  max?: number;
}

/**
 * A structured, composable query over the local card catalog. All given
 * fields combine with AND semantics.
 */
export interface SearchQuery {
  /** Full-text terms and "phrases" matched against name/description/archetype/race/type; all must match. */
  text?: string;
  /** Full-text terms restricted to the name column. */
  name?: string;
  /** Whether every `text`/`name` term must match (`'all'`, the default) or any of them (`'any'`). */
  textMode?: 'all' | 'any';
  /** Restrict results to exactly these ids (e.g. a fused candidate set). */
  ids?: number[];
  /** Any of these exact `Card.type` values. */
  type?: string[];
  /** Any of these exact `Card.frameType` values. */
  frameType?: string[];
  /** Any of these exact `Card.race` values. */
  race?: string[];
  /** Any of these exact `Card.attribute` values. */
  attribute?: string[];
  /** Exact, case-insensitive `Card.archetype` match. */
  archetype?: string;
  level?: NumericRange;
  atk?: NumericRange;
  def?: NumericRange;
  linkValue?: NumericRange;
  pendulumScale?: NumericRange;
  /** `Card.formats` includes this value. */
  format?: string;
  /** Exact TCG banlist status: `Forbidden` | `Limited` | `Semi-Limited`. */
  banTcg?: string;
  /** Exact OCG banlist status. */
  banOcg?: string;
  hasEffect?: boolean;
  /** Extra Deck monsters whose material line constrains only counts, Level/Rank, and Tuner/non-Tuner. */
  genericMaterial?: boolean;
  /** Page size, 1..200. */
  limit: number;
  /** Zero-based row offset. */
  offset: number;
}

export interface SearchResult {
  total: number;
  cards: Card[];
}
