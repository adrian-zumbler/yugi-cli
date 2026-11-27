// Hand-mirrored JSON shapes of `POST /api/deck`. The source of truth is
// `AnalyzeDeckResult` in `src/application/use-cases/analyze-deck.ts` (and the
// domain types it composes); the web project cannot import across its
// `rootDir`, so keep these in step by hand.

export type DeckFormat = 'tcg' | 'ocg';
export type DeckRole =
  | 'starter'
  | 'extender'
  | 'hand_trap'
  | 'non_engine'
  | 'brick';
export type EdgeKind =
  | 'searches'
  | 'summons'
  | 'sets'
  | 'sends'
  | 'material_for'
  | 'enables'
  | 'mentions';

export interface ApiCard {
  id: number;
  name: string;
  imageUrl: string | null;
  ygoprodeckUrl: string;
  [field: string]: unknown;
}

export interface DeckCard {
  card: ApiCard;
  copies: number;
}

export interface ResolvedDeck {
  name: string | null;
  main: DeckCard[];
  extra: DeckCard[];
  side: DeckCard[];
}

export interface SectionCounts {
  copies: number;
  unique: number;
}

export interface DeckViolation {
  kind: string;
  section: 'main' | 'extra' | 'side' | null;
  cardId: number | null;
  cardName: string | null;
  message: string;
}

export interface DeckStats {
  counts: { main: SectionCounts; extra: SectionCounts; side: SectionCounts };
  main: {
    monsters: number;
    spells: number;
    traps: number;
    byLevel: Record<string, number>;
    byAttribute: Record<string, number>;
    byRace: Record<string, number>;
    byArchetype: Record<string, number>;
  };
  extra: { byFrame: Record<string, number> };
  violations: DeckViolation[];
}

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
  section: 'main' | 'extra' | 'side';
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
  summonKind: string;
  level: number | null;
  line: string;
  fragments: MaterialFragmentOption[];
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

export interface DeckRoleAssignment {
  card: DeckCardRef;
  copies: number;
  role: DeckRole;
  source: 'heuristic' | 'tag';
  evidence: string | null;
}

export interface DeckRoles {
  assignments: DeckRoleAssignment[];
  counts: Record<DeckRole, number>;
}

export interface OpeningHandOdds {
  handSize: number;
  atLeastOneStarter: number;
  atLeastOneHandTrap: number;
  atLeastOneBrick: number;
  starterAndNoBrick: number;
}

export interface DeckProbabilities {
  deckSize: number;
  starters: number;
  handTraps: number;
  bricks: number;
  hands: OpeningHandOdds[];
}

export interface DeckAnalysis {
  deck: ResolvedDeck;
  format: DeckFormat;
  includeSide: boolean;
  stats: DeckStats;
  graph: DeckGraph;
  roles: DeckRoles;
  probabilities: DeckProbabilities;
}

export interface DeckRequest {
  url?: string;
  ydk?: string;
  list?: string;
  format?: DeckFormat;
  includeSide?: boolean;
  tags?: Record<string, DeckRole>;
}

/** `GET /api/status` body; only the fields the header shows are typed. */
export interface CatalogStatus {
  local?: {
    version: { version: string; updatedAt: string };
    cardCount: number;
  } | null;
  [field: string]: unknown;
}

async function readJson(response: Response): Promise<unknown> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof body.error === 'string'
        ? body.error
        : `request failed with status ${response.status}`;
    throw new Error(message);
  }
  return body;
}

export async function postDeck(input: DeckRequest): Promise<DeckAnalysis> {
  const response = await fetch('/api/deck', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  return (await readJson(response)) as DeckAnalysis;
}

export async function getStatus(): Promise<CatalogStatus> {
  return (await readJson(await fetch('/api/status'))) as CatalogStatus;
}
