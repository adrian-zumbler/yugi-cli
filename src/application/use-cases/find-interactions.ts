import type { Card } from '../../domain/card.js';
import {
  findInteractionEvidence,
  type InteractionEvidence,
} from '../../domain/interaction-evidence.js';
import {
  deriveInteractionQueries,
  type InteractionGroup,
  type InteractionQuery,
} from '../../domain/interaction-queries.js';
import type { SearchQuery } from '../../domain/search-query.js';
import type { CardRepository } from '../ports/card-repository.js';
import { CardNotFoundError } from './get-card.js';
import { CatalogEmptyError, InvalidSearchQueryError } from './search-cards.js';

const DEFAULT_LIMIT = 20;
const MIN_LIMIT = 1;
const MAX_LIMIT = 200;
// Candidate pool per query, before evidence filtering and the caller's limit.
const CANDIDATE_LIMIT = 500;

// Fixed, always-present order of the result's groups.
const RESULT_GROUPS: InteractionGroup[] = [
  'mentioned_by_name',
  'mentioned_by_archetype',
  'enabled_by_properties',
];

interface FindInteractionsCommonInput {
  /** Hits per group, 1..200, default 20. */
  limit?: number;
  /** Structured filters applied to every derived query. */
  filters?: Partial<SearchQuery>;
}

export type FindInteractionsInput = FindInteractionsCommonInput &
  ({ id: number } | { name: string });

export interface InteractionHit {
  card: Card;
  evidence: InteractionEvidence;
}

export interface InteractionGroupResult {
  group: InteractionGroup;
  /** The queries actually run for this group, for transparency. */
  queries: InteractionQuery[];
  /** Confirmed hits before `limit`. */
  total: number;
  /** Sorted by `matchedProperties.length` desc, then name asc, sliced to `limit`. */
  hits: InteractionHit[];
}

export interface FindInteractionsResult {
  card: Card;
  groups: InteractionGroupResult[];
}

export interface FindInteractionsDeps {
  repository: CardRepository;
}

/**
 * Turns a derived phrase into a safe FTS query fragment: a phrase containing
 * whitespace is wrapped in double quotes (with any inner double quotes
 * stripped first, since FTS5 phrases cannot escape them), matching the same
 * shaping `phraseArgument` (the CLI adapter) applies to user-typed phrases —
 * duplicated here in plain terms since the application layer must not import
 * an adapter.
 */
function quotePhrase(phrase: string): string {
  if (!/\s/.test(phrase)) {
    return phrase;
  }
  return `"${phrase.replace(/"/g, '')}"`;
}

function buildPhraseText(phrases: string[]): string {
  return phrases.map(quotePhrase).join(' ');
}

function groupQueriesByGroup(
  queries: InteractionQuery[],
): Map<InteractionGroup, InteractionQuery[]> {
  const byGroup = new Map<InteractionGroup, InteractionQuery[]>();
  for (const group of RESULT_GROUPS) {
    byGroup.set(group, []);
  }
  for (const query of queries) {
    byGroup.get(query.group)?.push(query);
  }
  return byGroup;
}

function sortHits(hits: InteractionHit[]): InteractionHit[] {
  return [...hits].sort((a, b) => {
    const byPropertyCount =
      b.evidence.matchedProperties.length - a.evidence.matchedProperties.length;
    if (byPropertyCount !== 0) {
      return byPropertyCount;
    }
    return a.card.name.localeCompare(b.card.name);
  });
}

export class FindInteractions {
  constructor(private readonly deps: FindInteractionsDeps) {}

  async execute(input: FindInteractionsInput): Promise<FindInteractionsResult> {
    const limit = input.limit ?? DEFAULT_LIMIT;
    if (!Number.isInteger(limit) || limit < MIN_LIMIT || limit > MAX_LIMIT) {
      throw new InvalidSearchQueryError(
        `limit must be an integer between ${MIN_LIMIT} and ${MAX_LIMIT}`,
      );
    }

    const cardCount = await this.deps.repository.countCards();
    if (cardCount === 0) {
      throw new CatalogEmptyError();
    }

    const source =
      'id' in input
        ? await this.deps.repository.findById(input.id)
        : await this.deps.repository.findByName(input.name);

    if (!source) {
      const identifier = 'id' in input ? String(input.id) : input.name;
      throw new CardNotFoundError(identifier);
    }

    const queriesByGroup = groupQueriesByGroup(
      deriveInteractionQueries(source),
    );

    const groups: InteractionGroupResult[] = [];
    for (const group of RESULT_GROUPS) {
      const queries = queriesByGroup.get(group) ?? [];
      const bestByCardId = new Map<number, InteractionHit>();

      for (const query of queries) {
        const { cards } = await this.deps.repository.search({
          text: buildPhraseText(query.phrases),
          ...input.filters,
          limit: CANDIDATE_LIMIT,
          offset: 0,
        });

        for (const candidate of cards) {
          const evidence = findInteractionEvidence(source, candidate, group);
          if (evidence === null) {
            continue;
          }
          const existing = bestByCardId.get(candidate.id);
          if (
            !existing ||
            evidence.matchedProperties.length >
              existing.evidence.matchedProperties.length
          ) {
            bestByCardId.set(candidate.id, { card: candidate, evidence });
          }
        }
      }

      const hits = sortHits([...bestByCardId.values()]);
      groups.push({
        group,
        queries,
        total: hits.length,
        hits: hits.slice(0, limit),
      });
    }

    return { card: source, groups };
  }
}
