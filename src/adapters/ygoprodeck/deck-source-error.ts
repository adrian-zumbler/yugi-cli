/**
 * Raised by the deck-page adapter: unsupported URLs, network failures,
 * non-2xx responses, and pages that contain no deck.
 */
export class DeckSourceError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'DeckSourceError';
  }
}
