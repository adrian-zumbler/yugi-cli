import type { Card } from '../../domain/card.js';
import type { CardRepository } from '../ports/card-repository.js';

export type GetCardInput = { id: number } | { name: string };

/** Raised when no card matches the given id or name. */
export class CardNotFoundError extends Error {
  constructor(identifier: string) {
    super(`Card not found: ${identifier}`);
    this.name = 'CardNotFoundError';
  }
}

export interface GetCardDeps {
  repository: CardRepository;
}

export class GetCard {
  constructor(private readonly deps: GetCardDeps) {}

  async execute(input: GetCardInput): Promise<Card> {
    const card =
      'id' in input
        ? await this.deps.repository.findById(input.id)
        : await this.deps.repository.findByName(input.name);

    if (!card) {
      const identifier = 'id' in input ? String(input.id) : input.name;
      throw new CardNotFoundError(identifier);
    }

    return card;
  }
}
