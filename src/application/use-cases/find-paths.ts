import {
  type ActivationCondition,
  conditionHolds,
  parseActivationCondition,
} from '../../domain/activation-conditions.js';
import type { Card } from '../../domain/card.js';
import type { CardEdge, EdgeKind } from '../../domain/card-edges.js';
import {
  activatesFromGy,
  costPaysSelfFromHand,
  costRemovesSelfFromField,
  costSendsSelfToGy,
  monsterActsFromGy,
} from '../../domain/effect-costs.js';
import {
  type MaterialRequirement,
  matchMaterials,
  missingMaterials,
  parseMaterialRequirement,
} from '../../domain/material-requirements.js';
import {
  hasStructuredField,
  matchesSpec,
  type OutgoingEffect,
} from '../../domain/outgoing-effects.js';
import { parseRequirements } from '../../domain/requirement-specs.js';
import {
  type GySummon,
  gySummonOf,
  type SelfSummon,
  selfSummonOf,
} from '../../domain/self-summon.js';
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
  /** The board monsters that satisfy the target's full material line; only on a generic step into an Extra Deck target. */
  materials?: PathCardRef[];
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

/**
 * The board each closed path leaves, kept beside the path (never in the
 * public `CardPath` shape) for {@link rankPaths}' tie-break.
 */
const finalBoards = new WeakMap<CardPath, Board>();

/**
 * Score descending; on a tie, more monsters left on the field, then a line
 * that still has its Normal Summon; then fewer steps, then the step
 * destination ids in order.
 */
function rankPaths(paths: CardPath[]): CardPath[] {
  return [...paths].sort((x, y) => {
    if (x.score !== y.score) {
      return y.score - x.score;
    }
    const bx = finalBoards.get(x);
    const by = finalBoards.get(y);
    if (bx !== undefined && by !== undefined) {
      if (bx.ids.length !== by.ids.length) {
        return by.ids.length - bx.ids.length;
      }
      if (bx.normalSummonUsed !== by.normalSummonUsed) {
        return bx.normalSummonUsed ? 1 : -1;
      }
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
    // A spec with neither a kind nor a structured field would accept any
    // card, so it can never justify a step (fail closed).
    if (kind === undefined && !hasStructuredField(effect.spec)) {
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
 * The final step into an Extra Deck `to` when the path's board satisfies its
 * complete material line, naming the materials used; `null` otherwise. The
 * evidence is the target's own material line.
 */
function matchMaterialRequirement(
  current: Card,
  board: Card[],
  to: Card,
  requirement: MaterialRequirement,
  minConfidence: number,
): PathStep | null {
  const match = matchMaterials(board, requirement);
  if (match === null || match.confidence < minConfidence) {
    return null;
  }
  return {
    from: { id: current.id, name: current.name },
    to: { id: to.id, name: to.name },
    kind: 'generic',
    confidence: match.confidence,
    evidence: requirement.line,
    materials: match.materials.map((m) => ({ id: m.id, name: m.name })),
  };
}

/** Typeline words that put a monster in the Extra Deck. */
const EXTRA_DECK_WORDS = ['Fusion', 'Synchro', 'Xyz', 'Link'];
/** The most a single Normal Summon can put on the board from a search. */
const NORMAL_SUMMON_MAX_LEVEL = 4;

function isMonster(card: Card): boolean {
  return card.attribute !== null;
}

interface Board {
  /** Ids of the monsters on the field, order irrelevant. */
  ids: number[];
  /** Ids of the searched monsters that did not reach the field. */
  hand: number[];
  /** The path's one Normal Summon is already spent. */
  normalSummonUsed: boolean;
  /** The searched monster that took the Normal Summon, if any. */
  normalSummoned: number | null;
  /**
   * Monsters the model only assumed on the field (the start card, the Normal
   * Summon of a searched card): they may still be in hand instead, see
   * {@link payFromHand}.
   */
  assumed: number[];
  /** Spells/Traps of the path whose GY effect was already activated. */
  gyUsed: number[];
  /**
   * Cards the path put in the GY: sent from the Deck, Tributed or discarded
   * as a cost, or used as a non-Xyz material.
   */
  gy: number[];
}

function startingBoard(from: Card): Board {
  return {
    ids: isMonster(from) ? [from.id] : [],
    hand: [],
    normalSummonUsed: false,
    normalSummoned: null,
    assumed: isMonster(from) ? [from.id] : [],
    gyUsed: [],
    gy: [],
  };
}

/** `board` with `ids` in the GY. */
function bury(board: Board, ids: readonly number[]): Board {
  const added = ids.filter((id) => !board.gy.includes(id));
  return added.length === 0 ? board : { ...board, gy: [...board.gy, ...added] };
}

/** Xyz materials are attached, not sent to the GY. */
function materialsReachGy(summoned: Card): boolean {
  return !summoned.typeline.includes('Xyz');
}

/** `board` with `id` on the field (and no longer in hand or in the GY). */
function place(board: Board, id: number): Board {
  return {
    ...board,
    ids: board.ids.includes(id) ? board.ids : [...board.ids, id],
    hand: board.hand.filter((h) => h !== id),
    gy: board.gy.filter((g) => g !== id),
  };
}

/**
 * The board after a material summon: its materials leave the field and the
 * hand, the summoned monster takes the field, the source pays its own field
 * cost, and a GY-activated effect is spent.
 */
function summonWithMaterials(
  board: Board,
  kind: EdgeKind | 'generic',
  materials: readonly { id: number }[],
  src: Card,
  dst: Card,
  evidence: string,
): Board {
  const start = payFromHand(board, kind, src, evidence) ?? board;
  const used = new Set(materials.map((m) => m.id));
  const consumed: Board = bury(
    {
      ...start,
      ids: start.ids.filter((id) => !used.has(id)),
      hand: start.hand.filter((id) => !used.has(id)),
    },
    materialsReachGy(dst) ? [...used] : [],
  );
  return spendGyEffect(
    payCost(place(consumed, dst.id), src, dst, evidence),
    src,
    evidence,
  );
}

/**
 * A Spell/Trap that activates an effect from the GY (`You can banish this
 * card from your GY; ...`) can do so once per path.
 */
function spendGyEffect(board: Board, src: Card, evidence: string): Board {
  return !isMonster(src) && activatesFromGy(evidence)
    ? { ...board, gyUsed: [...board.gyUsed, src.id] }
    : board;
}

/**
 * The board after one path step. A `summons` puts its destination on the
 * field; a `searches` puts a Main Deck monster of Level 4 or lower there once
 * per path (the Normal Summon), while a higher-Level one stays in hand; a
 * `material_for` consumes its source and puts its destination there; every
 * other kind leaves the board as it was. An effect whose cost takes its own
 * card off the field (`You can Tribute this card; ...`) also removes the
 * source, see {@link payCost}.
 */
function advanceBoard(
  board: Board,
  kind: EdgeKind | 'generic',
  src: Card,
  dst: Card,
  evidence: string,
  cards: Map<number, Card>,
): Board {
  const start = payFromHand(board, kind, src, evidence) ?? board;
  return spendGyEffect(
    payCost(
      transition(start, kind, src, dst, evidence, cards),
      src,
      dst,
      evidence,
    ),
    src,
    evidence,
  );
}

/** Edge kinds whose evidence is the source's own effect, with its own trigger. */
const CONDITIONAL_KINDS = new Set<EdgeKind | 'generic'>([
  'searches',
  'summons',
  'sets',
  'sends',
]);

/**
 * The board an effect is activated from, its hand cost already paid. An
 * effect that pays its own card from the hand (see
 * {@link costPaysSelfFromHand}) needs that card in hand: one the model only
 * assumed on the field was in hand all along (a Normal Summon it spent is
 * free again), one an effect put on the field cannot activate it (`null`),
 * and one the path never placed is taken to be in hand. Either way the card
 * is gone afterwards. Any other effect is activated from `board` as it is.
 */
function payFromHand(
  board: Board,
  kind: EdgeKind | 'generic',
  src: Card,
  evidence: string,
): Board | null {
  if (!CONDITIONAL_KINDS.has(kind) || !costPaysSelfFromHand(evidence)) {
    return board;
  }
  if (board.ids.includes(src.id) && !board.assumed.includes(src.id)) {
    return null;
  }
  return {
    ...bury(board, costSendsSelfToGy(evidence) ? [src.id] : []),
    ids: board.ids.filter((id) => id !== src.id),
    hand: board.hand.filter((id) => id !== src.id),
    assumed: board.assumed.filter((id) => id !== src.id),
    normalSummonUsed:
      board.normalSummoned === src.id ? false : board.normalSummonUsed,
    normalSummoned:
      board.normalSummoned === src.id ? null : board.normalSummoned,
  };
}

/** A search that also discards (`..., then discard 1 card`), Fiendsmith's Tract. */
const DISCARD_PATTERN = /\bdiscard\b/i;
const selfSummonCache = new Map<number, SelfSummon | null>();

/**
 * Whether a searched `dst` puts itself on the field without the Normal
 * Summon: it Special Summons itself from the hand, or the same effect
 * discards it and its discard trigger summons it; either way its own
 * condition must hold on `board`.
 */
function summonsItself(
  board: Board,
  dst: Card,
  evidence: string,
  cards: Map<number, Card>,
): boolean {
  let self = selfSummonCache.get(dst.id);
  if (self === undefined) {
    self = selfSummonOf(dst);
    selfSummonCache.set(dst.id, self);
  }
  if (self === null) {
    return false;
  }
  if (self.trigger === 'discard' && !DISCARD_PATTERN.test(evidence)) {
    return false;
  }
  return conditionHolds(
    self.condition,
    board.ids.map((id) => cards.get(id) as Card),
    dst,
  );
}

const gySummonCache = new Map<number, GySummon | null>();

/**
 * The board after `card`, just sent to the GY, Special Summons itself from
 * there (Fiendsmith Engraver): its condition must hold on the field and its
 * cost, if any, takes another matching monster of the path's GY away.
 * Unchanged when it cannot, so the card stays in the GY.
 */
function revive(board: Board, card: Card, cards: Map<number, Card>): Board {
  let revival = gySummonCache.get(card.id);
  if (revival === undefined) {
    revival = gySummonOf(card);
    gySummonCache.set(card.id, revival);
  }
  if (
    revival === null ||
    !conditionHolds(
      revival.condition,
      board.ids.map((id) => cards.get(id) as Card),
      card,
    )
  ) {
    return board;
  }
  const cost = revival.cost;
  if (cost === null) {
    return place(board, card.id);
  }
  const paid = board.gy.find((id) => {
    const other = cards.get(id);
    return (
      id !== card.id &&
      other !== undefined &&
      isMonster(other) &&
      matchesSpec(other, cost)
    );
  });
  return paid === undefined
    ? board
    : place({ ...board, gy: board.gy.filter((id) => id !== paid) }, card.id);
}

/**
 * The board once the step's own cost is paid: a source that Tributes, banishes,
 * or sends itself from the field as the cost of the effect leaves the board.
 */
function payCost(board: Board, src: Card, dst: Card, evidence: string): Board {
  if (src.id === dst.id || !costRemovesSelfFromField(evidence)) {
    return board;
  }
  return {
    ...bury(board, costSendsSelfToGy(evidence) ? [src.id] : []),
    ids: board.ids.filter((id) => id !== src.id),
  };
}

function transition(
  board: Board,
  kind: EdgeKind | 'generic',
  src: Card,
  dst: Card,
  evidence: string,
  cards: Map<number, Card>,
): Board {
  switch (kind) {
    case 'summons':
      return isMonster(dst) ? place(board, dst.id) : board;
    case 'searches': {
      if (
        !isMonster(dst) ||
        EXTRA_DECK_WORDS.some((word) => dst.typeline.includes(word))
      ) {
        return board;
      }
      if (summonsItself(board, dst, evidence, cards)) {
        return place(board, dst.id);
      }
      if (
        board.normalSummonUsed ||
        dst.level === null ||
        dst.level > NORMAL_SUMMON_MAX_LEVEL
      ) {
        // Searched but not summoned: it stays in hand for a later effect
        // that takes materials from the hand.
        return board.hand.includes(dst.id)
          ? board
          : { ...board, hand: [...board.hand, dst.id] };
      }
      return {
        ...place(board, dst.id),
        normalSummonUsed: true,
        normalSummoned: dst.id,
        assumed: [...board.assumed, dst.id],
      };
    }
    case 'sends':
      return revive(bury(board, [dst.id]), dst, cards);
    case 'material_for':
      return place(
        bury(
          { ...board, ids: board.ids.filter((id) => id !== src.id) },
          materialsReachGy(dst) ? [src.id] : [],
        ),
        dst.id,
      );
    default:
      return board;
  }
}

/**
 * Picks the single best final step into `to` from the stored edges that reach
 * it and the query-time generic match, so a target reachable both ways never
 * produces two near-duplicate paths.
 */
function pickFinalStep(
  stored: PathStep[],
  generic: PathStep | null,
): PathStep | null {
  let best = generic;
  for (const step of stored) {
    if (best === null || step.confidence > best.confidence) {
      best = step;
    }
  }
  return best;
}

/** `Fusion Summon 1 ...`: an effect that summons an Extra Deck monster with its materials. */
const MATERIAL_SUMMON_PATTERN =
  /\b(?:Fusion|Synchro|Xyz|Link) Summon (?:\d|up to)/;
/** Material sources the board does not model: these effects keep the old, unchecked step. */
const OFF_BOARD_MATERIAL_PATTERN = /\b(?:Deck|GY|Graveyard|banished)\b/;

/**
 * The material line a `summons` edge must satisfy from the board: set when its
 * evidence is a Fusion/Synchro/Xyz/Link Summon effect whose materials come
 * from the hand or field (Fiendsmith's Tract), `null` otherwise. Effects that
 * take materials from the Deck, GY, or banishment (Branded Fusion, Fiendsmith's
 * Sequence) are not checked, since the board does not model those zones.
 */
function boardMaterialSummon(
  e: CardEdge,
  dst: Card,
): MaterialRequirement | null {
  if (e.kind === 'material_for') {
    // A stored edge from the destination's own material line names one
    // fragment; summoning it still takes the whole line from the board.
    const requirement = parseMaterialRequirement(dst);
    return requirement !== null && requirement.line === e.evidence
      ? requirement
      : null;
  }
  if (e.kind !== 'summons') {
    return null;
  }
  const verb = MATERIAL_SUMMON_PATTERN.exec(e.evidence);
  if (verb === null) {
    return null;
  }
  const source = e.evidence.slice(verb.index).replace(/\bExtra Deck\b/g, '');
  if (OFF_BOARD_MATERIAL_PATTERN.test(source)) {
    return null;
  }
  return parseMaterialRequirement(dst);
}

/** A material summon that may also take its materials from the hand. */
const HAND_MATERIAL_PATTERN =
  /\bfrom your hand\b|\bhand or field\b|\bhand and\/or field\b/i;

/** A trigger clause the parser cannot classify keeps the step, at this cost. */
const UNRECOGNIZED_CONDITION_FACTOR = 0.8;
const conditionCache = new Map<string, ActivationCondition>();

/** {@link parseActivationCondition}, memoized per evidence sentence. */
function conditionOf(evidence: string): ActivationCondition {
  let condition = conditionCache.get(evidence);
  if (condition === undefined) {
    condition = parseActivationCondition(evidence);
    conditionCache.set(evidence, condition);
  }
  return condition;
}

/**
 * One stored edge as a path step from `board`, with the board it leaves.
 * A Fusion/Synchro/Xyz/Link Summon effect (see {@link boardMaterialSummon})
 * needs distinct board monsters covering the destination's material line:
 * the step names them and they leave the board for the summoned monster;
 * `null` when the board cannot cover it, so the step is never taken.
 */
function storedStep(
  e: CardEdge,
  src: Card,
  dst: Card,
  board: Board,
  cards: Map<number, Card>,
): { step: PathStep; board: Board } | null {
  if (e.kind === 'material_for' && !board.ids.includes(src.id)) {
    // A material must be on the field: a card still in hand (or never put
    // there by the path) cannot be used for the destination's summon.
    return null;
  }
  if (activatesFromGy(e.evidence) && board.gyUsed.includes(src.id)) {
    return null;
  }
  if (
    board.gy.includes(src.id) &&
    CONDITIONAL_KINDS.has(e.kind) &&
    !(isMonster(src)
      ? monsterActsFromGy(e.evidence)
      : activatesFromGy(e.evidence))
  ) {
    // A card the path left in the GY acts only from there: a Spell/Trap
    // through a GY effect, a monster through an effect about being in, or
    // sent to, the GY.
    return null;
  }
  const activation = payFromHand(board, e.kind, src, e.evidence);
  if (activation === null) {
    return null;
  }
  let confidence = e.confidence;
  if (CONDITIONAL_KINDS.has(e.kind)) {
    const condition = conditionOf(e.evidence);
    const onBoard = activation.ids.map((id) => cards.get(id) as Card);
    if (!conditionHolds(condition, onBoard, src)) {
      return null;
    }
    if (condition.unrecognized !== null) {
      // Rounded so a penalized step prints as 0.72, not 0.7200000000000001.
      confidence =
        Math.round(confidence * UNRECOGNIZED_CONDITION_FACTOR * 1000) / 1000;
    }
  }
  const step: PathStep = {
    from: { id: src.id, name: src.name },
    to: { id: dst.id, name: dst.name },
    kind: e.kind,
    confidence,
    evidence: e.evidence,
  };
  const requirement = boardMaterialSummon(e, dst);
  if (requirement === null) {
    return {
      step,
      board: advanceBoard(board, e.kind, src, dst, e.evidence, cards),
    };
  }
  const pool =
    e.kind === 'summons' && HAND_MATERIAL_PATTERN.test(e.evidence)
      ? [...activation.ids, ...activation.hand]
      : activation.ids;
  const match = matchMaterials(
    pool.map((id) => cards.get(id) as Card),
    requirement,
  );
  if (match === null) {
    return null;
  }
  return {
    step: {
      ...step,
      materials: match.materials.map((m) => ({ id: m.id, name: m.name })),
    },
    board: summonWithMaterials(
      board,
      e.kind,
      match.materials,
      src,
      dst,
      e.evidence,
    ),
  };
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
  board: Board;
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

/**
 * The board after an already-taken step, with the same transition the search
 * applied: a step naming its `materials` (a material summon, or a generic
 * final step) consumes them; any other step goes through `advanceBoard`.
 */
function replayStep(
  board: Board,
  step: PathStep,
  cards: Map<number, Card>,
): Board {
  const src = cards.get(step.from.id) as Card;
  const dst = cards.get(step.to.id) as Card;
  if (step.materials) {
    return summonWithMaterials(
      board,
      step.kind,
      step.materials,
      src,
      dst,
      step.evidence,
    );
  }
  return advanceBoard(
    board,
    step.kind as EdgeKind | 'generic',
    src,
    dst,
    step.evidence,
    cards,
  );
}

/**
 * A partial for the last segment of a via search: the combined prefix's steps
 * and score, every card it already used, and the board its steps built,
 * replayed with the same transition the search itself applies.
 */
function seedFromPrefix(
  from: Card,
  waypoint: Card,
  prefix: CardPath,
  cards: Map<number, Card>,
): Partial {
  let board = startingBoard(from);
  for (const step of prefix.steps) {
    board = replayStep(board, step, cards);
  }
  return {
    currentId: waypoint.id,
    steps: prefix.steps,
    score: prefix.score,
    visited: new Set([from.id, ...prefix.steps.map((step) => step.to.id)]),
    board,
  };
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

    // Each segment keeps at least one step for every segment after it. The
    // last segment is seeded with the combined prefixes (and the board each one
    // built) so the final material check sees every card played so far.
    let explored = 0;
    let truncated = false;
    let combined: CardPath[] = [{ score: 1, steps: [] }];
    const lastIndex = chain.length - 2;
    for (let i = 0; i < lastIndex; i++) {
      const segment = await this.searchSegment(
        chain[i] as Card,
        chain[i + 1] as Card,
        maxSteps - (lastIndex - i),
        cards,
        { minConfidence, format: input.format, allowGeneric: false },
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
        return { from, to, paths: [], explored, truncated };
      }
    }

    const seeds = combined.map((prefix) =>
      seedFromPrefix(from, chain[lastIndex] as Card, prefix, cards),
    );
    const last = await this.searchSegment(
      chain[lastIndex] as Card,
      to,
      maxSteps,
      cards,
      { minConfidence, format: input.format, allowGeneric: true },
      SEGMENT_PATH_LIMIT,
      seeds,
    );

    return {
      from,
      to,
      paths: rankPaths(last.paths).slice(0, limit),
      explored: explored + last.explored,
      truncated: truncated || last.truncated,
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
    seeds?: Partial[],
  ): Promise<SegmentResult> {
    const { repository, graphStore } = this.deps;
    const { minConfidence, format } = options;
    const beamWidth = this.deps.beamWidth ?? BEAM_WIDTH;
    const maxExplored = this.deps.maxExplored ?? MAX_EXPLORED;
    let truncated = false;
    const materialRequirement = options.allowGeneric
      ? parseMaterialRequirement(to)
      : null;
    const targetSpecs =
      options.allowGeneric && materialRequirement === null
        ? parseRequirements(to)
        : [];
    // Stored edges into the target, by source: the only edges a path's last
    // step can use, so the final check never needs the source's own edges.
    const closers = new Map<number, CardEdge[]>();
    for (const e of await graphStore.incoming([to.id])) {
      if (
        e.confidence < minConfidence ||
        // A stored edge from the target's own material line names one
        // fragment; the board check owns the full requirement.
        (materialRequirement !== null &&
          e.kind === 'material_for' &&
          e.evidence === materialRequirement.line)
      ) {
        continue;
      }
      closers.set(e.srcId, [...(closers.get(e.srcId) ?? []), e]);
    }
    const paths: CardPath[] = [];
    let explored = 0;

    /**
     * Spells/Traps the path already used whose GY effect is still unspent:
     * besides its current card, a partial may also act from these.
     */
    const gySources = (partial: Partial): number[] =>
      [...partial.visited].filter((id) => {
        const card = cards.get(id);
        return (
          id !== partial.currentId &&
          card !== undefined &&
          !isMonster(card) &&
          !partial.board.gyUsed.includes(id)
        );
      });
    /** An edge from the current card, or a GY-activated one from a used Spell/Trap. */
    const usableFrom = (partial: Partial, e: CardEdge): boolean =>
      e.srcId === partial.currentId || activatesFromGy(e.evidence);

    /** Records the best final step into `to` from `partial`, if any. */
    const close = (partial: Partial): void => {
      const src = cards.get(partial.currentId) as Card;
      const final = pickFinalStep(
        [partial.currentId, ...gySources(partial)].flatMap((srcId) =>
          (closers.get(srcId) ?? []).flatMap((e) =>
            usableFrom(partial, e)
              ? (storedStep(
                  e,
                  cards.get(srcId) as Card,
                  to,
                  partial.board,
                  cards,
                )?.step ?? [])
              : [],
          ),
        ),
        materialRequirement === null
          ? // A card the path left in the GY is not the one the target's
            // own cost or condition clause is checked against.
            partial.board.gy.includes(src.id)
            ? null
            : matchGenericRequirement(src, to, targetSpecs, minConfidence)
          : matchMaterialRequirement(
              src,
              partial.board.ids.map((id) => cards.get(id) as Card),
              to,
              materialRequirement,
              minConfidence,
            ),
      );
      if (final) {
        const path: CardPath = {
          score: partial.score * final.confidence,
          steps: [...partial.steps, final],
        };
        finalBoards.set(path, replayStep(partial.board, final, cards));
        paths.push(path);
      }
    };

    /**
     * Whether `partial` can still reach `to` within the budget: every step
     * puts at most one monster on the board and the last one adds none, so a
     * board missing more monsters than the steps left cannot complete the
     * target's materials. Only an Extra Deck target has such a bound.
     */
    const canComplete = (partial: Partial): boolean =>
      materialRequirement === null ||
      missingMaterials(
        partial.board.ids.map((id) => cards.get(id) as Card),
        materialRequirement,
      ) <=
        maxSteps - partial.steps.length - 1;

    /**
     * Routes a new or seeded partial: with one step left it can only close, so
     * it is checked on arrival and never competes for a beam slot; otherwise it
     * joins `into` to be expanded.
     */
    const admit = (partial: Partial, into: Partial[]): void => {
      const remaining = maxSteps - partial.steps.length;
      if (remaining <= 0) {
        return;
      }
      if (remaining === 1) {
        close(partial);
        return;
      }
      into.push(partial);
    };

    let frontier: Partial[] = [];
    for (const seed of seeds ?? [
      {
        currentId: from.id,
        steps: [],
        score: 1,
        visited: new Set([from.id]),
        board: startingBoard(from),
      },
    ]) {
      if (canComplete(seed)) {
        admit(seed, frontier);
      }
    }

    while (frontier.length > 0) {
      const edges = (
        await graphStore.outgoing([
          ...new Set(frontier.flatMap((p) => [p.currentId, ...gySources(p)])),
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
        const gy = new Set(gySources(partial));
        close(partial);
        for (const e of edges) {
          // Edges into `to` were already folded into the final step above.
          if (
            e.dstId === to.id ||
            !(
              e.srcId === partial.currentId ||
              (gy.has(e.srcId) && usableFrom(partial, e))
            )
          ) {
            continue;
          }
          const src = cards.get(e.srcId) as Card;
          if (!passesFormat(cards.get(e.dstId) as Card, format)) {
            continue;
          }
          if (partial.visited.has(e.dstId)) {
            continue;
          }
          const dst = cards.get(e.dstId) as Card;
          const taken = storedStep(e, src, dst, partial.board, cards);
          if (taken === null) {
            continue;
          }
          const expanded: Partial = {
            currentId: e.dstId,
            steps: [...partial.steps, taken.step],
            score: partial.score * taken.step.confidence,
            visited: new Set([...partial.visited, e.dstId]),
            board: taken.board,
          };
          if (!canComplete(expanded)) {
            continue;
          }
          if (explored >= maxExplored) {
            truncated = true;
            break;
          }
          explored++;
          admit(expanded, next);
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
