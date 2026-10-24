import type { Card } from './card.js';

export interface DeckCard {
  card: Card;
  copies: number;
}

export interface ResolvedDeck {
  name: string | null;
  main: DeckCard[];
  extra: DeckCard[];
  side: DeckCard[];
}

export type DeckFormat = 'tcg' | 'ocg';
export const DECK_FORMATS = ['tcg', 'ocg'] as const;

export interface SectionCounts {
  copies: number;
  unique: number;
}

export interface MainDeckBreakdown {
  monsters: number;
  spells: number;
  traps: number;
  byMonsterKind: Record<string, number>;
  byLevel: Record<string, number>;
  byAttribute: Record<string, number>;
  byRace: Record<string, number>;
  bySpellTrapRace: Record<string, number>;
  byArchetype: Record<string, number>;
}

export interface ExtraDeckBreakdown {
  byFrame: Record<'fusion' | 'synchro' | 'xyz' | 'link', number>;
  byLevel: Record<string, number>;
}

export type DeckViolationKind =
  | 'copies_over_limit'
  | 'forbidden'
  | 'not_legal_in_format'
  | 'section_size'
  | 'wrong_section';

export interface DeckViolation {
  kind: DeckViolationKind;
  section: 'main' | 'extra' | 'side' | null;
  cardId: number | null;
  cardName: string | null;
  message: string;
}

export interface DeckStats {
  counts: { main: SectionCounts; extra: SectionCounts; side: SectionCounts };
  main: MainDeckBreakdown;
  extra: ExtraDeckBreakdown;
  violations: DeckViolation[];
}

const EXTRA_FRAMES = ['fusion', 'synchro', 'xyz', 'link'] as const;
type ExtraFrame = (typeof EXTRA_FRAMES)[number];

function extraFrameOf(card: Card): ExtraFrame | null {
  for (const frame of EXTRA_FRAMES) {
    const word = frame[0]?.toUpperCase() + frame.slice(1);
    if (card.typeline.includes(word)) return frame;
  }
  return null;
}

export function isExtraDeckCard(card: Card): boolean {
  return extraFrameOf(card) !== null;
}

function bump(record: Record<string, number>, key: string, by: number): void {
  record[key] = (record[key] ?? 0) + by;
}

function sectionCounts(cards: DeckCard[]): SectionCounts {
  return {
    copies: cards.reduce((sum, c) => sum + c.copies, 0),
    unique: cards.length,
  };
}

function monsterKind(card: Card): string {
  const line = card.typeline;
  if (line.includes('Pendulum')) return 'pendulum';
  if (line.includes('Ritual')) return 'ritual';
  if (line.includes('Tuner')) return 'tuner';
  if (line.includes('Flip')) return 'flip';
  if (card.frameType === 'normal' || line.includes('Normal')) return 'normal';
  return 'effect';
}

function mainBreakdown(cards: DeckCard[]): MainDeckBreakdown {
  const out: MainDeckBreakdown = {
    monsters: 0,
    spells: 0,
    traps: 0,
    byMonsterKind: {},
    byLevel: {},
    byAttribute: {},
    byRace: {},
    bySpellTrapRace: {},
    byArchetype: {},
  };
  for (const { card, copies } of cards) {
    bump(out.byArchetype, card.archetype ?? 'none', copies);
    if (card.attribute === null) {
      if (card.type.startsWith('Trap')) out.traps += copies;
      else out.spells += copies;
      bump(out.bySpellTrapRace, card.race, copies);
      continue;
    }
    out.monsters += copies;
    bump(out.byMonsterKind, monsterKind(card), copies);
    bump(
      out.byLevel,
      card.level === null ? 'none' : String(card.level),
      copies,
    );
    bump(out.byAttribute, card.attribute, copies);
    bump(out.byRace, card.race, copies);
  }
  return out;
}

function extraBreakdown(cards: DeckCard[]): ExtraDeckBreakdown {
  const out: ExtraDeckBreakdown = {
    byFrame: { fusion: 0, synchro: 0, xyz: 0, link: 0 },
    byLevel: {},
  };
  for (const { card, copies } of cards) {
    const frame = extraFrameOf(card);
    if (frame === null) continue;
    out.byFrame[frame] += copies;
    if (card.level !== null) bump(out.byLevel, String(card.level), copies);
  }
  return out;
}

type Section = 'main' | 'extra' | 'side';
const SECTION_ORDER: Section[] = ['main', 'extra', 'side'];

function banStatus(card: Card, format: DeckFormat): string | null {
  return card.banlist[format];
}

function copyLimit(status: string | null): number {
  if (status === 'Forbidden') return 0;
  if (status === 'Limited') return 1;
  if (status === 'Semi-Limited') return 2;
  return 3;
}

function collectViolations(
  deck: ResolvedDeck,
  format: DeckFormat,
): DeckViolation[] {
  const found: DeckViolation[] = [];
  const formatName = format.toUpperCase();

  const totals = new Map<number, { card: Card; copies: number }>();
  for (const section of SECTION_ORDER) {
    for (const { card, copies } of deck[section]) {
      const total = totals.get(card.id);
      if (total) total.copies += copies;
      else totals.set(card.id, { card, copies });
    }
  }

  const firstSection = (id: number): Section | null =>
    SECTION_ORDER.find((s) => deck[s].some((c) => c.card.id === id)) ?? null;

  for (const { card, copies } of totals.values()) {
    const section = firstSection(card.id);
    const status = banStatus(card, format);
    const limit = copyLimit(status);
    if (status === 'Forbidden') {
      found.push({
        kind: 'forbidden',
        section,
        cardId: card.id,
        cardName: card.name,
        message: `${card.name} is Forbidden in ${formatName}`,
      });
    } else if (copies > limit) {
      found.push({
        kind: 'copies_over_limit',
        section,
        cardId: card.id,
        cardName: card.name,
        message: `${card.name} has ${copies} copies across main and side, limit is ${limit}`,
      });
    }
    if (card.formats.length > 0 && !card.formats.includes(formatName)) {
      found.push({
        kind: 'not_legal_in_format',
        section,
        cardId: card.id,
        cardName: card.name,
        message: `${card.name} is not legal in ${formatName}`,
      });
    }
  }

  for (const section of SECTION_ORDER) {
    for (const { card } of deck[section]) {
      const extraCard = isExtraDeckCard(card);
      if ((section === 'extra') !== extraCard) {
        found.push({
          kind: 'wrong_section',
          section,
          cardId: card.id,
          cardName: card.name,
          message: extraCard
            ? `${card.name} is an Extra Deck card in the ${section} deck`
            : `${card.name} is not an Extra Deck card but is in the extra deck`,
        });
      }
    }
  }

  const sizes = {
    main: sectionCounts(deck.main).copies,
    extra: sectionCounts(deck.extra).copies,
    side: sectionCounts(deck.side).copies,
  };
  if (sizes.main < 40 || sizes.main > 60) {
    found.push(
      sizeViolation(
        'main',
        `main deck has ${sizes.main} cards, must be 40 to 60`,
      ),
    );
  }
  if (sizes.extra > 15) {
    found.push(
      sizeViolation('extra', `extra deck has ${sizes.extra} cards, max is 15`),
    );
  }
  if (sizes.side > 15) {
    found.push(
      sizeViolation('side', `side deck has ${sizes.side} cards, max is 15`),
    );
  }

  const rank = (s: DeckViolation['section']): number =>
    s === null ? SECTION_ORDER.length : SECTION_ORDER.indexOf(s);
  return found.sort(
    (a, b) =>
      rank(a.section) - rank(b.section) || (a.cardId ?? 0) - (b.cardId ?? 0),
  );
}

function sizeViolation(section: Section, message: string): DeckViolation {
  return {
    kind: 'section_size',
    section,
    cardId: null,
    cardName: null,
    message,
  };
}

export function computeDeckStats(
  deck: ResolvedDeck,
  format: DeckFormat,
): DeckStats {
  return {
    counts: {
      main: sectionCounts(deck.main),
      extra: sectionCounts(deck.extra),
      side: sectionCounts(deck.side),
    },
    main: mainBreakdown(deck.main),
    extra: extraBreakdown(deck.extra),
    violations: collectViolations(deck, format),
  };
}
