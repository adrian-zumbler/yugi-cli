import type { Card } from '../../domain/card.js';
import type { DeckEntry, DeckList } from '../../domain/deck.js';
import { deckRefKey } from '../../domain/deck.js';
import { buildDeckGraph, type DeckGraph } from '../../domain/deck-graph.js';
import {
  computeDeckStats,
  DECK_FORMATS,
  type DeckCard,
  type DeckFormat,
  type DeckStats,
  isExtraDeckCard,
  type ResolvedDeck,
} from '../../domain/deck-stats.js';
import type { CardRepository } from '../ports/card-repository.js';
import { CardNotFoundError } from './get-card.js';
import { CatalogEmptyError, InvalidSearchQueryError } from './search-cards.js';

export { CardNotFoundError, CatalogEmptyError, InvalidSearchQueryError };

export interface AnalyzeDeckInput {
  deck: DeckList;
  format?: DeckFormat;
  includeSide?: boolean;
}

export interface AnalyzeDeckResult {
  deck: ResolvedDeck;
  format: DeckFormat;
  includeSide: boolean;
  stats: DeckStats;
  graph: DeckGraph;
}

export interface AnalyzeDeckDeps {
  repository: CardRepository;
}

function addCard(target: DeckCard[], card: Card, copies: number): void {
  const existing = target.find((c) => c.card.id === card.id);
  if (existing) existing.copies += copies;
  else target.push({ card, copies });
}

export class AnalyzeDeck {
  constructor(private readonly deps: AnalyzeDeckDeps) {}

  async execute(input: AnalyzeDeckInput): Promise<AnalyzeDeckResult> {
    const format = input.format ?? 'tcg';
    if (!(DECK_FORMATS as readonly string[]).includes(format)) {
      throw new InvalidSearchQueryError(
        `format must be one of ${DECK_FORMATS.join(', ')}`,
      );
    }
    if ((await this.deps.repository.countCards()) === 0) {
      throw new CatalogEmptyError();
    }

    const cache = new Map<string, Card>();
    const resolve = async (entry: DeckEntry): Promise<Card> => {
      const key = deckRefKey(entry.ref);
      const cached = cache.get(key);
      if (cached) return cached;
      const card =
        'id' in entry.ref
          ? await this.deps.repository.findById(entry.ref.id)
          : await this.deps.repository.findByName(entry.ref.name);
      if (!card) {
        throw new CardNotFoundError(
          'id' in entry.ref ? String(entry.ref.id) : entry.ref.name,
        );
      }
      cache.set(key, card);
      return card;
    };

    const main: DeckCard[] = [];
    const extra: DeckCard[] = [];
    const side: DeckCard[] = [];
    for (const entry of input.deck.main) {
      const card = await resolve(entry);
      addCard(isExtraDeckCard(card) ? extra : main, card, entry.copies);
    }
    for (const entry of input.deck.extra) {
      addCard(extra, await resolve(entry), entry.copies);
    }
    for (const entry of input.deck.side) {
      addCard(side, await resolve(entry), entry.copies);
    }

    const deck: ResolvedDeck = { name: input.deck.name, main, extra, side };
    const includeSide = input.includeSide ?? false;
    return {
      deck,
      format,
      includeSide,
      stats: computeDeckStats(deck, format),
      graph: buildDeckGraph(deck, { includeSide }),
    };
  }
}
