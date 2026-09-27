/**
 * Raised by the YGOPRODeck adapter (network failures, non-2xx responses,
 * invalid or unexpected response bodies) and by the parser (a required
 * field missing or malformed on a specific card).
 */
export class CatalogSourceError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'CatalogSourceError';
  }
}
