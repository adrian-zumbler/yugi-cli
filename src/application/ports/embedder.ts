export type EmbeddingKind = 'query' | 'passage';

/**
 * Turns text into dense vectors for semantic (vector) search. `query` and
 * `passage` texts are embedded asymmetrically by some models (e.g. E5's
 * `query: ` / `passage: ` prefixes), hence the `kind` parameter.
 */
export interface Embedder {
  readonly modelId: string;
  /** Vector dimensionality. 0 until the model has produced its first embedding. */
  readonly dimensions: number;
  embed(texts: string[], kind: EmbeddingKind): Promise<Float32Array[]>;
}
