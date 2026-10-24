import type { Card } from './card.js';
import { type EdgeKind, extractEdges } from './card-edges.js';
import type { DeckSection } from './deck.js';
import type { ResolvedDeck } from './deck-stats.js';
import {
  type MaterialFragment,
  type MaterialRequirement,
  matchMaterials,
  parseMaterialRequirement,
  type SummonKind,
} from './material-requirements.js';
import { matchesSpec } from './outgoing-effects.js';

export interface DeckCardRef {
  id: number;
  name: string;
}

export interface DeckEdge {
  from: DeckCardRef;
  to: DeckCardRef;
  kind: EdgeKind;
  evidence: string;
  confidence: number;
}

export interface DeckGraphCard {
  id: number;
  name: string;
  section: DeckSection;
  copies: number;
  outgoing: DeckEdge[];
  incoming: DeckEdge[];
}

export interface MaterialFragmentOption {
  text: string;
  min: number;
  max: number | null;
  nonTuner: boolean;
  candidates: DeckCardRef[];
}

export interface MaterialOption {
  target: DeckCardRef;
  summonKind: SummonKind;
  level: number | null;
  line: string;
  fragments: MaterialFragmentOption[];
  /** A minimal full set of distinct pool monsters `matchMaterials` accepts, or `null`. */
  example: DeckCardRef[] | null;
}

export interface DeckGraph {
  cards: DeckGraphCard[];
  edges: DeckEdge[];
  materialOptions: MaterialOption[];
  report: {
    structuredSpecs: number;
    broadSpecsSkipped: number;
    unresolvedSpecs: number;
  };
}

/** Most candidate assignments tried per target when searching for an example. */
export const MAX_EXAMPLE_ASSIGNMENTS = 5000;

const ref = (card: Card): DeckCardRef => ({ id: card.id, name: card.name });

/** Unique pool cards (by id) in main, extra, side order; the first section wins. */
function buildPool(
  deck: ResolvedDeck,
  includeSide: boolean,
): Array<{ card: Card; section: DeckSection; copies: number }> {
  const pool = new Map<
    number,
    { card: Card; section: DeckSection; copies: number }
  >();
  const sections: Array<[DeckSection, ResolvedDeck['main']]> = [
    ['main', deck.main],
    ['extra', deck.extra],
  ];
  if (includeSide) sections.push(['side', deck.side]);
  for (const [section, entries] of sections) {
    for (const { card, copies } of entries) {
      if (!pool.has(card.id)) pool.set(card.id, { card, section, copies });
    }
  }
  return [...pool.values()];
}

function fragmentCandidates(
  fragment: MaterialFragment,
  monsters: Card[],
): Card[] {
  return monsters.filter(
    (card) =>
      matchesSpec(card, fragment.spec) &&
      !(fragment.nonTuner && card.typeline.includes('Tuner')),
  );
}

/** Every `size`-card combination of `items`, in item order. */
function* combinations<T>(items: T[], size: number, start = 0): Generator<T[]> {
  if (size === 0) {
    yield [];
    return;
  }
  for (let i = start; i <= items.length - size; i++) {
    for (const rest of combinations(items, size - 1, i + 1)) {
      yield [items[i] as T, ...rest];
    }
  }
}

/**
 * First minimal assignment (`min` distinct cards per fragment, no card twice,
 * candidate order) that `matchMaterials` accepts, trying at most
 * {@link MAX_EXAMPLE_ASSIGNMENTS} assignments. `matchMaterials` only ever sees
 * the tiny board of one assignment.
 */
function findExample(
  requirement: MaterialRequirement,
  candidates: Card[][],
): Card[] | null {
  let tried = 0;
  const walk = (index: number, chosen: Card[]): Card[] | null => {
    if (index === candidates.length) {
      tried++;
      return chosen.length > 0 && matchMaterials(chosen, requirement) !== null
        ? chosen
        : null;
    }
    const fragment = requirement.fragments[index] as MaterialFragment;
    const free = (candidates[index] as Card[]).filter(
      (card) => !chosen.includes(card),
    );
    for (const picked of combinations(free, fragment.min)) {
      if (tried >= MAX_EXAMPLE_ASSIGNMENTS) return null;
      const found = walk(index + 1, [...chosen, ...picked]);
      if (found) return found;
    }
    return null;
  };
  return walk(0, []);
}

function buildMaterialOptions(pool: Card[]): MaterialOption[] {
  const options: MaterialOption[] = [];
  for (const target of pool) {
    const requirement = parseMaterialRequirement(target);
    if (requirement === null) continue;
    const monsters = pool.filter(
      (card) => card.attribute !== null && card.id !== target.id,
    );
    const candidates = requirement.fragments.map((f) =>
      fragmentCandidates(f, monsters),
    );
    options.push({
      target: ref(target),
      summonKind: requirement.summonKind,
      level: requirement.level,
      line: requirement.line,
      fragments: requirement.fragments.map((f, i) => ({
        text: f.spec.raw,
        min: f.min,
        max: Number.isFinite(f.max) ? f.max : null,
        nonTuner: f.nonTuner,
        candidates: (candidates[i] as Card[]).map(ref),
      })),
      example: findExample(requirement, candidates)?.map(ref) ?? null,
    });
  }
  return options;
}

export function buildDeckGraph(
  deck: ResolvedDeck,
  options: { includeSide: boolean },
): DeckGraph {
  const pool = buildPool(deck, options.includeSide);
  const byId = new Map(pool.map((p) => [p.card.id, p.card]));
  const edges: DeckEdge[] = [];
  const extraction = extractEdges(pool.map((p) => p.card));
  for (const edge of extraction.edges) {
    const from = byId.get(edge.srcId);
    const to = byId.get(edge.dstId);
    if (!from || !to) continue;
    edges.push({
      from: ref(from),
      to: ref(to),
      kind: edge.kind,
      evidence: edge.evidence,
      confidence: edge.confidence,
    });
  }
  return {
    cards: pool.map(({ card, section, copies }) => ({
      id: card.id,
      name: card.name,
      section,
      copies,
      outgoing: edges.filter((e) => e.from.id === card.id),
      incoming: edges.filter((e) => e.to.id === card.id),
    })),
    edges,
    materialOptions: buildMaterialOptions(pool.map((p) => p.card)),
    report: {
      structuredSpecs: extraction.structuredSpecs,
      broadSpecsSkipped: extraction.broadSpecsSkipped,
      unresolvedSpecs: extraction.unresolvedSpecs,
    },
  };
}
