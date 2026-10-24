import type { Card } from './card.js';
import type { DeckCardRef, DeckGraph } from './deck-graph.js';
import type { ResolvedDeck } from './deck-stats.js';

export const DECK_ROLES = [
  'starter',
  'extender',
  'hand_trap',
  'non_engine',
  'brick',
] as const;
export type DeckRole = (typeof DECK_ROLES)[number];
export type RoleSource = 'heuristic' | 'tag';

export interface DeckRoleAssignment {
  card: DeckCardRef;
  copies: number;
  role: DeckRole;
  source: RoleSource;
  evidence: string | null;
}

export interface DeckRoles {
  assignments: DeckRoleAssignment[];
  counts: Record<DeckRole, number>;
}

/** Key: card name (case-insensitive, trimmed) or numeric id as a string. */
export type DeckTags = Record<string, DeckRole>;

const HAND_TRAP_COSTS = [
  'discard this card',
  'send this card from your hand',
  'Special Summon this card from your hand',
];

function sentences(text: string): string[] {
  return text
    .split('. ')
    .map((s) => s.trim().replace(/\.$/, ''))
    .filter((s) => s.length > 0);
}

function handTrapEvidence(card: Card): string | null {
  const sentence = sentences(card.description).find((s) =>
    s.includes('(Quick Effect)'),
  );
  if (!sentence) return null;
  return HAND_TRAP_COSTS.some((cost) => sentence.includes(cost))
    ? sentence
    : null;
}

function extenderEvidence(card: Card): string | null {
  if (card.attribute === null) return null;
  return (
    sentences(card.description).find((s) =>
      s.includes('Special Summon this card'),
    ) ?? null
  );
}

export function normalizeTagKey(key: string): string {
  return key.trim().toLowerCase();
}

export function classifyDeckRoles(
  deck: ResolvedDeck,
  graph: DeckGraph,
  tags: DeckTags = {},
): DeckRoles {
  const tagMap = new Map(
    Object.entries(tags).map(([key, role]) => [normalizeTagKey(key), role]),
  );
  const counts: Record<DeckRole, number> = {
    starter: 0,
    extender: 0,
    hand_trap: 0,
    non_engine: 0,
    brick: 0,
  };
  const assignments = deck.main.map(({ card, copies }) => {
    const ref: DeckCardRef = { id: card.id, name: card.name };
    const tagged =
      tagMap.get(String(card.id)) ?? tagMap.get(normalizeTagKey(card.name));
    let role: DeckRole;
    let source: RoleSource = 'heuristic';
    let evidence: string | null = null;
    const handTrap = handTrapEvidence(card);
    const starterEdge = graph.edges.find(
      (e) =>
        e.from.id === card.id &&
        (e.kind === 'searches' || e.kind === 'summons'),
    );
    const extender = extenderEvidence(card);
    if (tagged) {
      role = tagged;
      source = 'tag';
    } else if (handTrap !== null) {
      role = 'hand_trap';
      evidence = handTrap;
    } else if (starterEdge) {
      role = 'starter';
      evidence = starterEdge.evidence;
    } else if (extender !== null) {
      role = 'extender';
      evidence = extender;
    } else {
      role = 'non_engine';
    }
    counts[role] += copies;
    return { card: ref, copies, role, source, evidence };
  });
  return { assignments, counts };
}
