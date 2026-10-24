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
import {
  effectAllowsCard,
  hasStructuredField,
  matchesSpec,
  type OutgoingAction,
  type OutgoingEffect,
  parseOutgoingEffects,
  quotePhrase,
  type TargetSpec,
  toSearchQuery,
} from '../../domain/outgoing-effects.js';
import { parseRequirements } from '../../domain/requirement-specs.js';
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
  'it_searches',
  'it_summons',
  'it_sets',
  'it_requires',
];

// Which outgoing-effect action(s) feed each `it_*` group. `it_requires`
// aggregates both requirement actions (`material`, `condition`) into one
// group, since a caller cares about "what this card requires", not which of
// the two requirement sources produced a given hit.
const IT_GROUP_ACTIONS: Partial<Record<InteractionGroup, OutgoingAction[]>> = {
  it_searches: ['search'],
  it_summons: ['summon'],
  it_sets: ['set'],
  it_requires: ['material', 'condition'],
};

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
  /** The queries actually run for this group, for transparency. `[]` for `it_*` groups. */
  queries: InteractionQuery[];
  /** Confirmed hits before `limit`. */
  total: number;
  /** Sorted by `matchedProperties.length` desc, then name asc, sliced to `limit`. */
  hits: InteractionHit[];
  /** The parsed effects that produced this group. `[]` for the first three groups. */
  effects: OutgoingEffect[];
  /** Raw spec text the parser could not resolve to any structured field. `[]` for the first three groups. */
  unresolved: string[];
  /**
   * `true` when at least one candidate query for this group returned the
   * full 500-candidate pool (`CANDIDATE_LIMIT`), meaning more matching cards
   * may exist beyond what was fetched — `total` (and `hits`) are then a
   * lower bound, not a confirmed complete count.
   */
  truncated: boolean;
}

export interface FindInteractionsResult {
  card: Card;
  groups: InteractionGroupResult[];
}

export interface FindInteractionsDeps {
  repository: CardRepository;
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

/**
 * Turns a resolved `TargetSpec`'s structured fields into human-readable
 * labels for an `it_*` hit's `matchedProperties`, e.g.
 * `['Sinful Spoils', 'spell/trap']` or `['DARK', 'Spellcaster', 'Level 4 or lower']`.
 * `kind: 'monster'`/`'card'` is never itself a label (it adds no information
 * beyond the other fields, and `'card'` imposes no constraint at all);
 * `'spell'`/`'trap'`/`'spell/trap'` are, since nothing else implies them.
 */
function specLabels(spec: TargetSpec): string[] {
  const labels: string[] = [];

  if (spec.name !== undefined) {
    labels.push(spec.name);
  }
  if (spec.archetype !== undefined) {
    labels.push(spec.archetype);
  }
  if (spec.attribute !== undefined) {
    labels.push(...spec.attribute);
  }
  if (spec.race !== undefined) {
    labels.push(...spec.race);
  }
  if (spec.level !== undefined) {
    const { min, max } = spec.level;
    if (min !== undefined && max !== undefined && min === max) {
      labels.push(`Level ${min}`);
    } else if (min !== undefined) {
      labels.push(`Level ${min} or higher`);
    } else if (max !== undefined) {
      labels.push(`Level ${max} or lower`);
    }
  }
  if (spec.frames !== undefined) {
    labels.push(...spec.frames);
  }
  if (
    spec.kind !== undefined &&
    spec.kind !== 'monster' &&
    spec.kind !== 'card'
  ) {
    labels.push(spec.kind);
  }
  if (spec.mentions !== undefined) {
    labels.push(`mentions "${spec.mentions}"`);
  }

  return labels;
}

function buildGroupResult(
  group: InteractionGroup,
  candidates: InteractionHit[],
  limit: number,
  queries: InteractionQuery[],
  effects: OutgoingEffect[],
  unresolved: string[],
  truncated: boolean,
): InteractionGroupResult {
  const bestByCardId = new Map<number, InteractionHit>();
  for (const candidate of candidates) {
    const existing = bestByCardId.get(candidate.card.id);
    if (
      !existing ||
      candidate.evidence.matchedProperties.length >
        existing.evidence.matchedProperties.length
    ) {
      bestByCardId.set(candidate.card.id, candidate);
    }
  }

  const hits = sortHits([...bestByCardId.values()]);
  return {
    group,
    queries,
    total: hits.length,
    hits: hits.slice(0, limit),
    effects,
    unresolved,
    truncated,
  };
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
    const effectsByAction = groupEffectsByAction([
      ...parseOutgoingEffects(source),
      ...parseRequirements(source),
    ]);

    const groups: InteractionGroupResult[] = [];
    for (const group of RESULT_GROUPS) {
      const actions = IT_GROUP_ACTIONS[group];
      const groupResult =
        actions === undefined
          ? await this.buildPropertyGroup(
              group,
              queriesByGroup.get(group) ?? [],
              source,
              input.filters,
              limit,
            )
          : await this.buildOutgoingGroup(
              group,
              actions.flatMap((action) => effectsByAction.get(action) ?? []),
              source,
              input.filters,
              limit,
            );
      groups.push(groupResult);
    }

    return { card: source, groups };
  }

  private async buildPropertyGroup(
    group: InteractionGroup,
    queries: InteractionQuery[],
    source: Card,
    filters: Partial<SearchQuery> | undefined,
    limit: number,
  ): Promise<InteractionGroupResult> {
    const candidates: InteractionHit[] = [];
    let truncated = false;

    for (const query of queries) {
      const { cards } = await this.deps.repository.search({
        text: buildPhraseText(query.phrases),
        ...filters,
        limit: CANDIDATE_LIMIT,
        offset: 0,
      });
      if (cards.length === CANDIDATE_LIMIT) {
        truncated = true;
      }

      for (const candidate of cards) {
        const evidence = findInteractionEvidence(source, candidate, group);
        if (evidence !== null) {
          candidates.push({ card: candidate, evidence });
        }
      }
    }

    return buildGroupResult(
      group,
      candidates,
      limit,
      queries,
      [],
      [],
      truncated,
    );
  }

  private async buildOutgoingGroup(
    group: InteractionGroup,
    effects: OutgoingEffect[],
    source: Card,
    filters: Partial<SearchQuery> | undefined,
    limit: number,
  ): Promise<InteractionGroupResult> {
    const candidates: InteractionHit[] = [];
    const unresolved = new Set<string>();
    let truncated = false;

    for (const effect of effects) {
      if (!hasStructuredField(effect.spec)) {
        unresolved.add(effect.spec.raw);
        continue;
      }

      const matchedProperties = specLabels(effect.spec);
      const evidence: InteractionEvidence = {
        sentence: effect.sentence,
        matchedProperties,
      };

      if (effect.spec.name !== undefined) {
        const candidate = await this.deps.repository.findByName(
          effect.spec.name,
        );
        if (
          candidate !== null &&
          candidate.id !== source.id &&
          effectAllowsCard(effect, candidate)
        ) {
          candidates.push({ card: candidate, evidence });
        }
        continue;
      }

      const { cards } = await this.deps.repository.search({
        ...toSearchQuery(effect.spec),
        ...filters,
        limit: CANDIDATE_LIMIT,
        offset: 0,
      });
      if (cards.length === CANDIDATE_LIMIT) {
        truncated = true;
      }

      for (const candidate of cards) {
        if (
          candidate.id !== source.id &&
          matchesSpec(candidate, effect.spec) &&
          effectAllowsCard(effect, candidate)
        ) {
          candidates.push({ card: candidate, evidence });
        }
      }
    }

    return buildGroupResult(
      group,
      candidates,
      limit,
      [],
      effects,
      [...unresolved],
      truncated,
    );
  }
}

function groupEffectsByAction(
  effects: OutgoingEffect[],
): Map<OutgoingAction, OutgoingEffect[]> {
  const byAction = new Map<OutgoingAction, OutgoingEffect[]>();
  for (const effect of effects) {
    const existing = byAction.get(effect.action);
    if (existing) {
      existing.push(effect);
    } else {
      byAction.set(effect.action, [effect]);
    }
  }
  return byAction;
}
