import type { DeckList } from '../../domain/deck.js';

export interface DeckSource {
  fetchDeck(url: string): Promise<DeckList>;
}
