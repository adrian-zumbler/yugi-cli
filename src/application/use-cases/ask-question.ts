import type { Card } from '../../domain/card.js';
import { extractQuestionTerms } from '../../domain/question-terms.js';
import { fuseRanks } from '../../domain/rank-fusion.js';
import type { NumericRange, SearchQuery } from '../../domain/search-query.js';
import type { CardRepository } from '../ports/card-repository.js';
import type { CardVectorStore } from '../ports/card-vector-store.js';
import type { Embedder } from '../ports/embedder.js';
import { CatalogEmptyError, InvalidSearchQueryError } from './search-cards.js';

export { CatalogEmptyError, InvalidSearchQueryError };

const DEFAULT_LIMIT = 10;
const MIN_LIMIT = 1;
const MAX_LIMIT = 50;
/** Per-leg (vector and text) candidate depth; enough recall, bounded work. */
const CANDIDATE_DEPTH = 200;
const RRF_K = 60;

/** Raised when a question is asked before a vector index has been built. */
export class VectorIndexMissingError extends Error {
  constructor() {
    super('No vector index. Run "yugi-cli index" first.');
    this.name = 'VectorIndexMissingError';
  }
}

/** Raised when the vector index was built for a catalog version other than the current local one. */
export class VectorIndexStaleError extends Error {
  constructor(indexedVersion: string, currentVersion: string) {
    super(
      `Vector index was built for catalog ${indexedVersion} but the local catalog is ${currentVersion}. Run "yugi-cli index".`,
    );
    this.name = 'VectorIndexStaleError';
  }
}

/** Structured filters only: no text/name/ids/limit/offset/textMode (those are owned by AskQuestion itself). */
export type AskQuestionFilters = Omit<
  Partial<SearchQuery>,
  'text' | 'name' | 'ids' | 'textMode' | 'limit' | 'offset'
>;

export interface AskQuestionInput {
  question: string;
  limit?: number;
  filters?: AskQuestionFilters;
}

export interface AskedCard {
  card: Card;
  score: number;
  vectorRank: number | null;
  textRank: number | null;
}

export interface AskQuestionResult {
  question: string;
  modelId: string;
  cards: AskedCard[];
}

export interface AskQuestionDeps {
  repository: CardRepository;
  vectorStore: CardVectorStore;
  embedder: Embedder;
}

export class AskQuestion {
  constructor(private readonly deps: AskQuestionDeps) {}

  async execute(input: AskQuestionInput): Promise<AskQuestionResult> {
    const limit = input.limit ?? DEFAULT_LIMIT;
    validate(limit, input.filters);

    const { repository, vectorStore, embedder } = this.deps;

    const cardCount = await repository.countCards();
    if (cardCount === 0) {
      throw new CatalogEmptyError();
    }

    const catalogVersion = await repository.getStoredVersion();
    if (!catalogVersion) {
      throw new CatalogEmptyError();
    }

    const vectorStatus = await vectorStore.status();
    if (!vectorStatus) {
      throw new VectorIndexMissingError();
    }
    if (!vectorStatus.catalogVersion.equals(catalogVersion)) {
      throw new VectorIndexStaleError(
        vectorStatus.catalogVersion.version,
        catalogVersion.version,
      );
    }

    const [queryVector] = await embedder.embed([input.question], 'query');
    if (!queryVector) {
      throw new Error('embedder returned no vector for the question');
    }
    const vectorHits = await vectorStore.search(queryVector, CANDIDATE_DEPTH);
    const vectorIds = vectorHits.map((hit) => hit.cardId);

    // The vector leg embeds the raw question (full natural language helps
    // the model); the text leg drops stopwords/short tokens first, since
    // FTS OR-mode matches any single term and a raw function word (e.g.
    // Spanish "la", "a") can otherwise collide with an unrelated card name.
    const textTerms = extractQuestionTerms(input.question).join(' ');
    let textIds: number[] = [];
    if (textTerms.length > 0) {
      const textResult = await repository.search({
        text: textTerms,
        textMode: 'any',
        limit: CANDIDATE_DEPTH,
        offset: 0,
      });
      textIds = textResult.cards.map((card) => card.id);
    }

    const fused = fuseRanks([vectorIds, textIds], RRF_K);
    const candidateIds = fused.map((entry) => entry.id);

    const filtered = await repository.search({
      ...input.filters,
      ids: candidateIds,
      // Every fused candidate must come back for correct reordering below;
      // candidateIds is already bounded (at most the two legs' combined
      // CANDIDATE_DEPTH), so this never re-introduces unbounded work.
      limit: Math.max(candidateIds.length, 1),
      offset: 0,
    });
    const cardsById = new Map(filtered.cards.map((card) => [card.id, card]));

    const cards: AskedCard[] = fused
      .filter((entry) => cardsById.has(entry.id))
      .map((entry) => {
        const card = cardsById.get(entry.id);
        if (!card) {
          throw new Error('unreachable: filtered by cardsById.has above');
        }
        return {
          card,
          score: entry.score,
          vectorRank: entry.ranks[0] ?? null,
          textRank: entry.ranks[1] ?? null,
        };
      })
      .slice(0, limit);

    return {
      question: input.question,
      modelId: embedder.modelId,
      cards,
    };
  }
}

function validate(
  limit: number,
  filters: AskQuestionFilters | undefined,
): void {
  if (!Number.isInteger(limit) || limit < MIN_LIMIT || limit > MAX_LIMIT) {
    throw new InvalidSearchQueryError(
      `limit must be an integer between ${MIN_LIMIT} and ${MAX_LIMIT}`,
    );
  }

  if (!filters) {
    return;
  }

  validateRange('level', filters.level);
  validateRange('atk', filters.atk);
  validateRange('def', filters.def);
  validateRange('linkValue', filters.linkValue);
  validateRange('pendulumScale', filters.pendulumScale);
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
