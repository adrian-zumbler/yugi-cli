import type {
  NumericRange,
  SearchQuery,
  SearchResult,
} from '../../domain/search-query.js';
import type { CardRepository } from '../ports/card-repository.js';

const DEFAULT_LIMIT = 20;
const DEFAULT_OFFSET = 0;
const MIN_LIMIT = 1;
const MAX_LIMIT = 200;

/** Raised when the given search query fails validation. */
export class InvalidSearchQueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidSearchQueryError';
  }
}

/** Raised when a search is attempted before the local catalog is populated. */
export class CatalogEmptyError extends Error {
  constructor() {
    super('Catalog is empty. Run "yugi-cli sync" first.');
    this.name = 'CatalogEmptyError';
  }
}

export interface SearchCardsDeps {
  repository: CardRepository;
}

export class SearchCards {
  constructor(private readonly deps: SearchCardsDeps) {}

  async execute(input: Partial<SearchQuery>): Promise<SearchResult> {
    const query: SearchQuery = {
      ...input,
      limit: input.limit ?? DEFAULT_LIMIT,
      offset: input.offset ?? DEFAULT_OFFSET,
    };

    validate(query);

    const cardCount = await this.deps.repository.countCards();
    if (cardCount === 0) {
      throw new CatalogEmptyError();
    }

    return this.deps.repository.search(query);
  }
}

function validate(query: SearchQuery): void {
  if (
    !Number.isInteger(query.limit) ||
    query.limit < MIN_LIMIT ||
    query.limit > MAX_LIMIT
  ) {
    throw new InvalidSearchQueryError(
      `limit must be an integer between ${MIN_LIMIT} and ${MAX_LIMIT}`,
    );
  }

  if (!Number.isInteger(query.offset) || query.offset < 0) {
    throw new InvalidSearchQueryError('offset must be a non-negative integer');
  }

  validateRange('level', query.level);
  validateRange('atk', query.atk);
  validateRange('def', query.def);
  validateRange('linkValue', query.linkValue);
  validateRange('pendulumScale', query.pendulumScale);
}

function validateRange(field: string, range: NumericRange | undefined): void {
  if (
    range?.min !== undefined &&
    range?.max !== undefined &&
    range.min > range.max
  ) {
    throw new InvalidSearchQueryError(
      `${field} range: min must be less than or equal to max`,
    );
  }
}
