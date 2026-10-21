import type { Card } from '../../domain/card.js';
import type { CardEdge, EdgeKind } from '../../domain/card-edges.js';
import {
  hasStructuredField,
  matchesSpec,
  type OutgoingEffect,
} from '../../domain/outgoing-effects.js';
import { parseRequirements } from '../../domain/requirement-specs.js';
import type { CardGraphStore } from '../ports/card-graph-store.js';
import type { CardRepository } from '../ports/card-repository.js';
import { encodeCatalogVersion } from './build-card-graph.js';
import { CardNotFoundError } from './get-card.js';
import { CatalogEmptyError, InvalidSearchQueryError } from './search-cards.js';

export { CardNotFoundError, CatalogEmptyError, InvalidSearchQueryError };

export interface CardRef {
  id?: number;
  name?: string;
}

export interface FindPathsInput {
  from: CardRef;
  to: CardRef;
  /**
   * Ordered waypoints the path must pass through (at most `maxSteps - 1`,
   * none equal to `from`/`to`, none repeated). Each segment is searched on its
   * own, so `maxSteps` stays the total budget of the combined path.
   */
  via?: CardRef[];
  /** 0..1, default 0.5. */
  minConfidence?: number;
  /** 1..6, default 4. */
  maxSteps?: number;
  /** 1..50, default 10. */
  limit?: number;
  /** Every card on a path must list this play format in `Card.formats` (case-insensitive); under `TCG`/`OCG` a card Forbidden on that banlist is excluded too. */
  format?: string;
}

export interface PathCardRef {
  id: number;
  name: string;
}

export interface PathStep {
  from: PathCardRef;
  to: PathCardRef;
  kind: EdgeKind | 'generic';
  confidence: number;
  evidence: string;
}

export interface CardPath {
  score: number;
  steps: PathStep[];
}

export interface FindPathsResult {
  from: Card;
  to: Card;
  paths: CardPath[];
  explored: number;
  truncated: boolean;
}

export interface FindPathsDeps {
  repository: CardRepository;
  graphStore: CardGraphStore;
  /** Maximum partial paths kept per level (default {@link BEAM_WIDTH}). */
  beamWidth?: number;
  /** Maximum stored-edge expansions across the whole search (default {@link MAX_EXPLORED}). */
  maxExplored?: number;
}

const DEFAULT_MAX_STEPS = 4;
const MIN_MAX_STEPS = 1;
const MAX_MAX_STEPS = 6;
const DEFAULT_MIN_CONFIDENCE = 0.5;
const DEFAULT_LIMIT = 10;
const MIN_LIMIT = 1;
const MAX_LIMIT = 50;

function validateRef(ref: CardRef, label: string): void {
  if ((ref.id !== undefined) === (ref.name !== undefined)) {
    throw new InvalidSearchQueryError(
      `${label}: exactly one of id or name is required`,
    );
  }
}

function validateInput(
  input: FindPathsInput,
  maxSteps: number,
  minConfidence: number,
  limit: number,
): void {
  validateRef(input.from, 'from');
  validateRef(input.to, 'to');
  input.via?.forEach((ref, i) => {
    validateRef(ref, `via[${i}]`);
  });
  if (
    !Number.isInteger(maxSteps) ||
    maxSteps < MIN_MAX_STEPS ||
    maxSteps > MAX_MAX_STEPS
  ) {
    throw new InvalidSearchQueryError(
      `maxSteps must be an integer between ${MIN_MAX_STEPS} and ${MAX_MAX_STEPS}`,
    );
  }
  if ((input.via?.length ?? 0) > maxSteps - 1) {
    throw new InvalidSearchQueryError(
      `via accepts at most maxSteps - 1 (${maxSteps - 1}) waypoints`,
    );
  }
  if (!(minConfidence >= 0 && minConfidence <= 1)) {
    throw new InvalidSearchQueryError('minConfidence must be between 0 and 1');
  }
  if (!Number.isInteger(limit) || limit < MIN_LIMIT || limit > MAX_LIMIT) {
    throw new InvalidSearchQueryError(
      `limit must be an integer between ${MIN_LIMIT} and ${MAX_LIMIT}`,
    );
  }
}

async function resolveCard(
  repository: CardRepository,
  ref: CardRef,
): Promise<Card> {
  const card =
    ref.id !== undefined
      ? await repository.findById(ref.id)
      : await repository.findByName(ref.name as string);
  if (!card) {
    throw new CardNotFoundError(
      ref.id !== undefined ? String(ref.id) : (ref.name as string),
    );
  }
  return card;
}

function versionLabel(encoded: string): string {
  return (JSON.parse(encoded) as { version: string }).version;
}

/** Score descending, then fewer steps, then the step destination ids in order. */
function rankPaths(paths: CardPath[]): CardPath[] {
  return [...paths].sort((x, y) => {
    if (x.score !== y.score) {
      return y.score - x.score;
    }
    if (x.steps.length !== y.steps.length) {
      return x.steps.length - y.steps.length;
    }
    for (let i = 0; i < x.steps.length; i++) {
      const diff = (x.steps[i]?.to.id ?? 0) - (y.steps[i]?.to.id ?? 0);
      if (diff !== 0) {
        return diff;
      }
    }
    return 0;
  });
}

/** Confidence of a query-time step whose spec has a structured field (a broad spec the graph skipped at build time). */
const GENERIC_STRUCTURED_CONFIDENCE = 0.7;
/** Confidence of a query-time step whose spec is a bare kind or unresolved text. */
const GENERIC_BARE_CONFIDENCE = 0.5;

/**
 * Tests `current` against each of the target's own requirement specs and
 * returns the best-matching final step into `to`, or `null`. The evidence is
 * the target's own sentence.
 */
function matchGenericRequirement(
  current: Card,
  to: Card,
  targetSpecs: OutgoingEffect[],
  minConfidence: number,
): PathStep | null {
  let best: PathStep | null = null;
  for (const effect of targetSpecs) {
    // A `material` spec naming a Spell/Trap is a cost clause in the target's
    // text (e.g. "send 1 Spell from your hand"), not something a path card
    // can satisfy as Extra Deck material.
    const kind = effect.spec.kind;
    if (
      effect.action === 'material' &&
      kind !== undefined &&
      kind !== 'monster'
    ) {
      continue;
    }
    if (!matchesSpec(current, effect.spec)) {
      continue;
    }
    const confidence = hasStructuredField(effect.spec)
      ? GENERIC_STRUCTURED_CONFIDENCE
      : GENERIC_BARE_CONFIDENCE;
    if (confidence < minConfidence) {
      continue;
    }
    if (best === null || confidence > best.confidence) {
      best = {
        from: { id: current.id, name: current.name },
        to: { id: to.id, name: to.name },
        kind: 'generic',
        confidence,
        evidence: effect.sentence,
      };
    }
  }
  return best;
}

/**
 * Picks the single best final step into `to` from the stored edges that reach
 * it and the query-time generic match, so a target reachable both ways never
 * produces two near-duplicate paths.
 */
function pickFinalStep(
  src: Card,
  to: Card,
  stored: CardEdge[],
  generic: PathStep | null,
): PathStep | null {
  let best = generic;
  for (const e of stored) {
    if (best === null || e.confidence > best.confidence) {
      best = {
        from: { id: src.id, name: src.name },
        to: { id: to.id, name: to.name },
        kind: e.kind,
        confidence: e.confidence,
        evidence: e.evidence,
      };
    }
  }
  return best;
}

function passesFormat(card: Card, format: string | undefined): boolean {
  if (format === undefined) {
    return true;
  }
  const wanted = format.toLowerCase();
  if (!card.formats.some((f) => f.toLowerCase() === wanted)) {
    return false;
  }
  if (wanted === 'tcg' && card.banlist.tcg === 'Forbidden') {
    return false;
  }
  if (wanted === 'ocg' && card.banlist.ocg === 'Forbidden') {
    return false;
  }
  return true;
}

interface Partial {
  currentId: number;
  steps: PathStep[];
  score: number;
  visited: Set<number>;
}

/** Raised when a path search is attempted before a card graph has been built. */
export class GraphMissingError extends Error {
  constructor() {
    super('No card graph built yet. Run "yugi-cli graph" first.');
    this.name = 'GraphMissingError';
  }
}

/** Raised when the stored graph was built for a catalog version other than the current local one. */
export class GraphStaleError extends Error {
  constructor(graphVersion: string, currentVersion: string) {
    super(
      `The card graph was built for catalog ${graphVersion} but the local catalog is ${currentVersion}. Run "yugi-cli graph" to rebuild.`,
    );
    this.name = 'GraphStaleError';
  }
}

// `repository.search({ ids })` is not chunked by the SQLite adapter itself;
// keeping each lookup at or under this size stays within SQLite's bound
// parameter limit. Same rationale as `ID_CHUNK_SIZE` in
// `sqlite-card-graph-store.ts`.
const ID_CHUNK_SIZE = 500;

/** Default maximum partial paths kept per level, best score first. */
export const BEAM_WIDTH = 2000;
/** Default maximum stored-edge expansions across one search. */
export const MAX_EXPLORED = 50_000;

/** Paths kept per segment (and per step count) before combining waypoint segments. */
const SEGMENT_PATH_LIMIT = 500;

/**
 * Best `limit` paths for each distinct step count. Ranking by score alone would
 * let long, high-confidence paths crowd out the short ones that still fit the
 * remaining step budget once segments are combined.
 */
function topPerLength(paths: CardPath[], limit: number): CardPath[] {
  const taken = new Map<number, number>();
  return rankPaths(paths).filter((path) => {
    const count = taken.get(path.steps.length) ?? 0;
    taken.set(path.steps.length, count + 1);
    return count < limit;
  });
}

interface SegmentOptions {
  minConfidence: number;
  format: string | undefined;
  /** Whether the final step into the segment target may be a query-time generic match. */
  allowGeneric: boolean;
}

interface SegmentResult {
  paths: CardPath[];
  explored: number;
  truncated: boolean;
}

export class FindPaths {
  constructor(private readonly deps: FindPathsDeps) {}

  async execute(input: FindPathsInput): Promise<FindPathsResult> {
    const { repository, graphStore } = this.deps;
    const maxSteps = input.maxSteps ?? DEFAULT_MAX_STEPS;
    const limit = input.limit ?? DEFAULT_LIMIT;
    const minConfidence = input.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
    validateInput(input, maxSteps, minConfidence, limit);
    if ((await repository.countCards()) === 0) {
      throw new CatalogEmptyError();
    }
    const from = await resolveCard(repository, input.from);
    const to = await resolveCard(repository, input.to);
    const via: Card[] = [];
    for (const ref of input.via ?? []) {
      via.push(await resolveCard(repository, ref));
    }
    const chain = [from, ...via, to];
    if (new Set(chain.map((card) => card.id)).size !== chain.length) {
      if (from.id !== to.id || via.length > 0) {
        throw new InvalidSearchQueryError(
          'via cards must be distinct from each other and from the endpoints',
        );
      }
    }

    const status = await graphStore.getStatus();
    if (!status) {
      throw new GraphMissingError();
    }
    const catalogVersion = await repository.getStoredVersion();
    if (!catalogVersion) {
      throw new CatalogEmptyError();
    }
    if (status.catalogVersion !== encodeCatalogVersion(catalogVersion)) {
      throw new GraphStaleError(
        versionLabel(status.catalogVersion),
        catalogVersion.version,
      );
    }

    if (
      from.id === to.id ||
      chain.some((card) => !passesFormat(card, input.format))
    ) {
      return { from, to, paths: [], explored: 0, truncated: false };
    }

    const cards = new Map<number, Card>(chain.map((card) => [card.id, card]));
    if (via.length === 0) {
      const single = await this.searchSegment(from, to, maxSteps, cards, {
        minConfidence,
        format: input.format,
        allowGeneric: true,
      });
      return {
        from,
        to,
        paths: rankPaths(single.paths).slice(0, limit),
        explored: single.explored,
        truncated: single.truncated,
      };
    }

    // Each segment keeps at least one step for every segment after it.
    let explored = 0;
    let truncated = false;
    let combined: CardPath[] = [{ score: 1, steps: [] }];
    for (let i = 0; i < chain.length - 1; i++) {
      const last = i === chain.length - 2;
      const segment = await this.searchSegment(
        chain[i] as Card,
        chain[i + 1] as Card,
        maxSteps - (chain.length - 2 - i),
        cards,
        { minConfidence, format: input.format, allowGeneric: last },
        SEGMENT_PATH_LIMIT,
      );
      explored += segment.explored;
      truncated = truncated || segment.truncated;
      const next: CardPath[] = [];
      for (const prefix of combined) {
        const used = new Set<number>([
          from.id,
          ...prefix.steps.map((step) => step.to.id),
        ]);
        for (const tail of segment.paths) {
          if (prefix.steps.length + tail.steps.length > maxSteps) {
            continue;
          }
          if (tail.steps.some((step) => used.has(step.to.id))) {
            continue;
          }
          next.push({
            score: prefix.score * tail.score,
            steps: [...prefix.steps, ...tail.steps],
          });
        }
      }
      combined = topPerLength(next, SEGMENT_PATH_LIMIT);
      if (combined.length === 0) {
        break;
      }
    }

    return {
      from,
      to,
      paths: combined.slice(0, limit),
      explored,
      truncated,
    };
  }

  /** Bounded level-by-level beam search from `from` to `to`; returns every path found, unranked. */
  private async searchSegment(
    from: Card,
    to: Card,
    maxSteps: number,
    cards: Map<number, Card>,
    options: SegmentOptions,
    pathLimit?: number,
  ): Promise<SegmentResult> {
    const { repository, graphStore } = this.deps;
    const { minConfidence, format } = options;
    const beamWidth = this.deps.beamWidth ?? BEAM_WIDTH;
    const maxExplored = this.deps.maxExplored ?? MAX_EXPLORED;
    let truncated = false;
    const targetSpecs = options.allowGeneric ? parseRequirements(to) : [];
    let frontier: Partial[] = [
      { currentId: from.id, steps: [], score: 1, visited: new Set([from.id]) },
    ];
    const paths: CardPath[] = [];
    let explored = 0;

    for (let level = 0; level < maxSteps && frontier.length > 0; level++) {
      const edges = (
        await graphStore.outgoing([
          ...new Set(frontier.map((p) => p.currentId)),
        ])
      ).filter((e) => e.confidence >= minConfidence);
      const missing = [
        ...new Set(edges.map((e) => e.dstId).filter((id) => !cards.has(id))),
      ];
      for (let start = 0; start < missing.length; start += ID_CHUNK_SIZE) {
        const ids = missing.slice(start, start + ID_CHUNK_SIZE);
        const { cards: loaded } = await repository.search({
          ids,
          limit: ids.length,
          offset: 0,
        });
        for (const card of loaded) {
          cards.set(card.id, card);
        }
      }

      const next: Partial[] = [];
      for (const partial of frontier) {
        const src = cards.get(partial.currentId) as Card;
        const outgoing = edges.filter((x) => x.srcId === partial.currentId);
        const final = pickFinalStep(
          src,
          to,
          outgoing.filter((x) => x.dstId === to.id),
          matchGenericRequirement(src, to, targetSpecs, minConfidence),
        );
        if (final) {
          paths.push({
            score: partial.score * final.confidence,
            steps: [...partial.steps, final],
          });
        }
        for (const e of outgoing) {
          // Edges into `to` were already folded into `final` above.
          if (e.dstId === to.id) {
            continue;
          }
          if (!passesFormat(cards.get(e.dstId) as Card, format)) {
            continue;
          }
          if (partial.visited.has(e.dstId)) {
            continue;
          }
          if (explored >= maxExplored) {
            truncated = true;
            break;
          }
          explored++;
          const dst = cards.get(e.dstId) as Card;
          const step: PathStep = {
            from: { id: src.id, name: src.name },
            to: { id: dst.id, name: dst.name },
            kind: e.kind,
            confidence: e.confidence,
            evidence: e.evidence,
          };
          const steps = [...partial.steps, step];
          const score = partial.score * e.confidence;
          next.push({
            currentId: e.dstId,
            steps,
            score,
            visited: new Set([...partial.visited, e.dstId]),
          });
        }
      }
      next.sort((x, y) => y.score - x.score || x.currentId - y.currentId);
      if (next.length > beamWidth) {
        truncated = true;
      }
      frontier =
        explored >= maxExplored && truncated ? [] : next.slice(0, beamWidth);
    }

    return {
      paths: pathLimit === undefined ? paths : topPerLength(paths, pathLimit),
      explored,
      truncated,
    };
  }
}
