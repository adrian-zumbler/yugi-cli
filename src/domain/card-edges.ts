import { parseActivationCondition } from './activation-conditions.js';
import type { Card } from './card.js';
import { splitSentences } from './interaction-evidence.js';
import {
  effectAllowsCard,
  hasStructuredField,
  matchesSpec,
  type OutgoingEffect,
  parseOutgoingEffects,
  parseSendEffects,
  type TargetSpec,
} from './outgoing-effects.js';
import { parseRequirements } from './requirement-specs.js';

/**
 * How one card leads to another. `searches`/`summons`/`sets` come from a
 * card's own outgoing effect (`parseOutgoingEffects`): the source card's text
 * names the destination as something it fetches to hand, Special Summons, or
 * Sets. `material_for`/`enables` come from a card's requirements
 * (`parseRequirements`): the destination's text demands the source as
 * material or as a `you control` condition, so the edge points the other
 * way (source satisfies destination). `mentions` is independent of any
 * parsed effect: the destination's text quotes the source's exact name.
 * Direction is always "src leads to dst".
 */
export const EDGE_KINDS = [
  'searches',
  'summons',
  'sets',
  'sends',
  'material_for',
  'enables',
  'mentions',
] as const;

export type EdgeKind = (typeof EDGE_KINDS)[number];

export interface CardEdge {
  srcId: number;
  dstId: number;
  kind: EdgeKind;
  evidence: string;
  confidence: number;
}

/**
 * Bump whenever a change to this module (or to the `outgoing-effects.ts`/
 * `requirement-specs.ts` grammar it builds on) changes which edges a rebuild
 * produces, so `BuildCardGraph` can tell a stale graph from an up-to-date
 * one, the same way `IndexCatalog` tracks the embedding model id.
 *
 * v2: Extra Deck summon verbs (`Fusion/Synchro/Xyz/Link/Ritual Summon`) now
 * produce `summons` edges, a `mentions` qualifier survives a zone in a cost
 * clause, and a `search`/`summon`/`set` from only `hand`/`Deck` no longer
 * reaches Extra Deck monsters (`effectAllowsCard`).
 *
 * v3: material lines accept `N or more` counts and a quoted archetype after a
 * Level window (`Level 5 "Madolche" monsters`), so those parts resolve instead
 * of producing unconstrained `material_for` edges.
 *
 * v4: a search that starts its sentence with a capitalized `Add` (Fiendsmith's
 * Tract's `Add 1 LIGHT Fiend monster from your Deck to your hand`) is parsed,
 * so those cards gain `searches` edges.
 *
 * v5: a search/summon/set whose activation condition can never happen during
 * your own combo (an opponent's attack or summon, a battle, the opponent's
 * turn; see `parseActivationCondition`) is no longer an edge (Galactikuriboh).
 *
 * v6: a card sent from the Deck or Extra Deck to the GY (`parseSendEffects`,
 * Lacrima the Crimson Tears) is a new `sends` edge.
 */
export const EDGE_EXTRACTOR_VERSION = 6;

/**
 * A structured spec matching more than this many cards is not materialized
 * into stored edges: it is too generic to add real precision (e.g. "1 LIGHT
 * or DARK monster") and would make the graph enormous for no benefit.
 * `FindPaths` (T6) re-parses a generic spec at query time instead of relying
 * on a stored edge for it.
 */
export const BROAD_SPEC_THRESHOLD = 500;

export interface EdgeExtractionReport {
  edges: CardEdge[];
  cardCount: number;
  /** Cards that are the `srcId` of at least one edge. */
  cardsWithOutgoing: number;
  /** Cards that are the `dstId` of at least one edge. */
  cardsWithIncoming: number;
  edgesByKind: Record<EdgeKind, number>;
  /** Structured specs (name/archetype/attribute/race/level/frames/mentions) that were matched against the catalog. */
  structuredSpecs: number;
  /** Structured specs whose match count exceeded the broad-spec threshold and were skipped (no edges materialized). */
  broadSpecsSkipped: number;
  /** Specs with no structured field at all (a bare kind, or text the grammar could not resolve). */
  unresolvedSpecs: number;
}

const QUOTED_NAME_PATTERN = /"([^"]+)"/g;

interface Indexes {
  byName: Map<string, Card>;
  byArchetype: Map<string, Card[]>;
  byAttribute: Map<string, Card[]>;
  monsters: Card[];
  spells: Card[];
  traps: Card[];
  spellsAndTraps: Card[];
}

/**
 * Built once per `extractEdges` call so every card's outgoing/requirement
 * specs can pick the narrowest applicable candidate pool instead of scanning
 * the whole catalog (see {@link selectCandidates}).
 */
function buildIndexes(cards: Card[]): Indexes {
  const byName = new Map<string, Card>();
  const byArchetype = new Map<string, Card[]>();
  const byAttribute = new Map<string, Card[]>();
  const monsters: Card[] = [];
  const spells: Card[] = [];
  const traps: Card[] = [];

  for (const card of cards) {
    byName.set(card.name, card);

    if (card.archetype !== null) {
      const list = byArchetype.get(card.archetype);
      if (list) {
        list.push(card);
      } else {
        byArchetype.set(card.archetype, [card]);
      }
    }

    if (card.attribute !== null) {
      monsters.push(card);
      const list = byAttribute.get(card.attribute);
      if (list) {
        list.push(card);
      } else {
        byAttribute.set(card.attribute, [card]);
      }
    } else if (card.type === 'Spell Card') {
      spells.push(card);
    } else if (card.type === 'Trap Card') {
      traps.push(card);
    }
  }

  return {
    byName,
    byArchetype,
    byAttribute,
    monsters,
    spells,
    traps,
    spellsAndTraps: [...spells, ...traps],
  };
}

/**
 * Picks the narrowest candidate pool a spec's fields allow, in priority
 * order (name is a single card; archetype and attribute narrow heavily;
 * `kind` narrows to one of three broad buckets; a bare `mentions` field with
 * no other constraint falls back to every card). `matchesSpec` still does
 * the real precision check on whatever pool comes back.
 */
function selectCandidates(
  spec: TargetSpec,
  indexes: Indexes,
  allCards: Card[],
): Card[] {
  if (spec.name !== undefined) {
    const card = indexes.byName.get(spec.name);
    return card ? [card] : [];
  }
  if (spec.archetype !== undefined) {
    return indexes.byArchetype.get(spec.archetype) ?? [];
  }
  if (spec.attribute !== undefined) {
    const seen = new Set<number>();
    const result: Card[] = [];
    for (const attribute of spec.attribute) {
      for (const card of indexes.byAttribute.get(attribute) ?? []) {
        if (!seen.has(card.id)) {
          seen.add(card.id);
          result.push(card);
        }
      }
    }
    return result;
  }
  if (spec.kind === 'monster') {
    return indexes.monsters;
  }
  if (spec.kind === 'spell') {
    return indexes.spells;
  }
  if (spec.kind === 'trap') {
    return indexes.traps;
  }
  if (spec.kind === 'spell/trap') {
    return indexes.spellsAndTraps;
  }
  if (spec.mentions !== undefined) {
    return allCards;
  }
  return [];
}

/**
 * Confidence tier by extraction path: an exact quoted name is the strongest
 * signal (1.0); an exact archetype quote or a `mentions` quote (the target
 * must itself quote a given name) are both strong but one level down (0.9);
 * every other structured field (attribute/race/level/frames alone or
 * combined) is a weaker, more generic property match (0.7). A bare `kind`
 * with none of these is not a structured spec at all (see
 * {@link hasStructuredField}) and never reaches this function.
 */
function confidenceOf(spec: TargetSpec): number {
  if (spec.name !== undefined) {
    return 1;
  }
  if (spec.archetype !== undefined || spec.mentions !== undefined) {
    return 0.9;
  }
  return 0.7;
}

/**
 * Counts how many structured fields (beyond `name`, which already gets the
 * top confidence tier on its own) a spec carries. Used only to break a
 * confidence tie deterministically in favor of the more specific spec, e.g.
 * a generic "1 LIGHT or DARK monster" material fragment (attribute only)
 * loses to a "Level 6 or higher DARK Spellcaster monster" cost clause
 * (level + attribute + race) targeting the very same pair of cards at the
 * same 0.7 confidence tier.
 */
function specificityOf(spec: TargetSpec): number {
  let specificity = 0;
  if (spec.archetype !== undefined) {
    specificity++;
  }
  if (spec.attribute !== undefined) {
    specificity++;
  }
  if (spec.race !== undefined) {
    specificity++;
  }
  if (spec.level !== undefined) {
    specificity++;
  }
  if (spec.frames !== undefined) {
    specificity++;
  }
  if (spec.mentions !== undefined) {
    specificity++;
  }
  return specificity;
}

interface InternalEdge extends CardEdge {
  specificity: number;
}

const OUTGOING_EDGE_KIND: Record<
  'search' | 'summon' | 'set' | 'send',
  EdgeKind
> = {
  search: 'searches',
  summon: 'summons',
  set: 'sets',
  send: 'sends',
};

export interface ExtractEdgesOptions {
  /** Test-only override of {@link BROAD_SPEC_THRESHOLD}, so a broad-spec skip can be exercised without constructing 500+ cards. */
  broadSpecThreshold?: number;
}

/**
 * Extracts every `CardEdge` the catalog's cards imply: outgoing
 * search/summon/set effects, material/condition requirements (in both
 * directions), and exact name-quote mentions. See `EdgeKind` for the
 * direction and source of each kind, and `Stage B refinement` in
 * `odd/tasks/combo-path-search.md` for the worked golden-line example this
 * function is built to reproduce.
 */
export function extractEdges(
  cards: Card[],
  options: ExtractEdgesOptions = {},
): EdgeExtractionReport {
  const broadSpecThreshold = options.broadSpecThreshold ?? BROAD_SPEC_THRESHOLD;
  const indexes = buildIndexes(cards);

  const edgeMap = new Map<string, InternalEdge>();
  let structuredSpecs = 0;
  let broadSpecsSkipped = 0;
  let unresolvedSpecs = 0;

  function addEdge(
    srcId: number,
    dstId: number,
    kind: EdgeKind,
    evidence: string,
    confidence: number,
    specificity: number,
  ): void {
    if (srcId === dstId) {
      return;
    }
    const key = `${srcId}|${dstId}|${kind}`;
    const existing = edgeMap.get(key);
    if (
      !existing ||
      confidence > existing.confidence ||
      (confidence === existing.confidence && specificity > existing.specificity)
    ) {
      edgeMap.set(key, {
        srcId,
        dstId,
        kind,
        evidence,
        confidence,
        specificity,
      });
    }
  }

  /**
   * Resolves one requirement/outgoing-effect spec against the catalog and
   * records an edge for every real (predicate-confirmed) match, unless the
   * spec is unresolved (no structured field) or broad (too many matches).
   * `direction` maps a matched card's id to the edge's `{ src, dst }`, since
   * outgoing effects (owner -> match) and requirements (match -> owner) run
   * in opposite directions.
   */
  function processSpec(
    ownerId: number,
    spec: TargetSpec,
    sentence: string,
    kind: EdgeKind,
    direction: (matchId: number) => { src: number; dst: number },
    effect: OutgoingEffect,
  ): void {
    if (!hasStructuredField(spec)) {
      unresolvedSpecs++;
      return;
    }
    structuredSpecs++;

    const candidates = selectCandidates(spec, indexes, cards);
    const matches = candidates.filter(
      (candidate) =>
        candidate.id !== ownerId &&
        matchesSpec(candidate, spec) &&
        effectAllowsCard(effect, candidate),
    );
    if (matches.length > broadSpecThreshold) {
      broadSpecsSkipped++;
      return;
    }

    const confidence = confidenceOf(spec);
    const specificity = specificityOf(spec);
    for (const match of matches) {
      const { src, dst } = direction(match.id);
      addEdge(src, dst, kind, sentence, confidence, specificity);
    }
  }

  for (const card of cards) {
    for (const effect of [
      ...parseOutgoingEffects(card),
      ...parseSendEffects(card),
    ]) {
      if (parseActivationCondition(effect.sentence).impossible !== null) {
        continue;
      }
      const kind =
        OUTGOING_EDGE_KIND[
          effect.action as 'search' | 'summon' | 'set' | 'send'
        ];
      processSpec(
        card.id,
        effect.spec,
        effect.sentence,
        kind,
        (matchId) => ({ src: card.id, dst: matchId }),
        effect,
      );
    }

    for (const effect of parseRequirements(card)) {
      const kind: EdgeKind =
        effect.action === 'material' ? 'material_for' : 'enables';
      processSpec(
        card.id,
        effect.spec,
        effect.sentence,
        kind,
        (matchId) => ({ src: matchId, dst: card.id }),
        effect,
      );
    }

    const seenNames = new Set<string>();
    for (const sentence of splitSentences(card.description)) {
      for (const match of sentence.matchAll(QUOTED_NAME_PATTERN)) {
        const name = match[1];
        if (name === undefined || seenNames.has(name)) {
          continue;
        }
        const other = indexes.byName.get(name);
        if (!other || other.id === card.id) {
          continue;
        }
        seenNames.add(name);
        addEdge(other.id, card.id, 'mentions', sentence, 0.3, 0);
      }
    }
  }

  const edges: CardEdge[] = [...edgeMap.values()]
    .map(({ specificity: _specificity, ...edge }) => edge)
    .sort(
      (a, b) =>
        a.srcId - b.srcId ||
        a.dstId - b.dstId ||
        (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0),
    );

  const outgoingIds = new Set<number>();
  const incomingIds = new Set<number>();
  const edgesByKind: Record<EdgeKind, number> = {
    searches: 0,
    summons: 0,
    sets: 0,
    sends: 0,
    material_for: 0,
    enables: 0,
    mentions: 0,
  };
  for (const edge of edges) {
    outgoingIds.add(edge.srcId);
    incomingIds.add(edge.dstId);
    edgesByKind[edge.kind]++;
  }

  return {
    edges,
    cardCount: cards.length,
    cardsWithOutgoing: outgoingIds.size,
    cardsWithIncoming: incomingIds.size,
    edgesByKind,
    structuredSpecs,
    broadSpecsSkipped,
    unresolvedSpecs,
  };
}
