import { describe, expect, it } from 'vitest';
import {
  type FeatureExtractionPipeline,
  TransformersEmbedder,
} from './transformers-embedder.js';

/**
 * A fake feature-extraction pipeline: deterministically maps each input text
 * to a `dimensions`-length vector derived from its character codes, and
 * concatenates them into one flat `Float32Array` the way the real
 * transformers.js pipeline returns `{ data, dims }`.
 */
function fakePipeline(dimensions: number): {
  pipeline: FeatureExtractionPipeline;
  calls: string[][];
} {
  const calls: string[][] = [];
  const pipeline: FeatureExtractionPipeline = async (texts) => {
    calls.push(texts);
    const data = new Float32Array(texts.length * dimensions);
    texts.forEach((text, textIndex) => {
      // Hash the whole text (not just one character) so texts sharing a
      // common prefix, such as "passage: alpha" vs "passage: beta", still
      // map to distinct vectors.
      const hash = Array.from(text).reduce(
        (sum, char) => sum + char.charCodeAt(0),
        0,
      );
      for (let dim = 0; dim < dimensions; dim++) {
        data[textIndex * dimensions + dim] = (hash + dim) / 1000;
      }
    });
    return { data, dims: [texts.length, dimensions] };
  };
  return { pipeline, calls };
}

describe('TransformersEmbedder', () => {
  it('prefixes texts with "query: " for query embeddings and "passage: " for passage embeddings', async () => {
    const { pipeline, calls } = fakePipeline(4);
    const embedder = new TransformersEmbedder({
      cacheDir: '/tmp/models',
      loadPipeline: async () => pipeline,
    });

    await embedder.embed(['dragon'], 'query');
    await embedder.embed(['a card'], 'passage');

    expect(calls[0]).toEqual(['query: dragon']);
    expect(calls[1]).toEqual(['passage: a card']);
  });

  it('splits the flat output into one vector per text, preserving order', async () => {
    const { pipeline } = fakePipeline(4);
    const embedder = new TransformersEmbedder({
      cacheDir: '/tmp/models',
      loadPipeline: async () => pipeline,
    });

    const vectors = await embedder.embed(['alpha', 'beta', 'gamma'], 'passage');

    expect(vectors).toHaveLength(3);
    for (const vector of vectors) {
      expect(vector).toBeInstanceOf(Float32Array);
      expect(vector).toHaveLength(4);
    }
    // Each text maps to a distinct vector (not all zeros, not identical).
    expect(Array.from(vectors[0] as Float32Array)).not.toEqual(
      Array.from(vectors[1] as Float32Array),
    );
  });

  it('loads the pipeline only once across multiple embed calls', async () => {
    let loadCount = 0;
    const { pipeline } = fakePipeline(4);
    const embedder = new TransformersEmbedder({
      cacheDir: '/tmp/models',
      loadPipeline: async () => {
        loadCount++;
        return pipeline;
      },
    });

    await embedder.embed(['a'], 'query');
    await embedder.embed(['b'], 'query');
    await embedder.embed(['c'], 'passage');

    expect(loadCount).toBe(1);
  });

  it('exposes dimensions as 0 before the first embed and the model dimension after', async () => {
    const { pipeline } = fakePipeline(4);
    const embedder = new TransformersEmbedder({
      cacheDir: '/tmp/models',
      loadPipeline: async () => pipeline,
    });

    expect(embedder.dimensions).toBe(0);

    await embedder.embed(['x'], 'query');

    expect(embedder.dimensions).toBe(4);
  });

  it('exposes the configured modelId, defaulting to multilingual-e5-small', async () => {
    const { pipeline } = fakePipeline(4);
    const defaultEmbedder = new TransformersEmbedder({
      cacheDir: '/tmp/models',
      loadPipeline: async () => pipeline,
    });
    const customEmbedder = new TransformersEmbedder({
      modelId: 'Xenova/other-model',
      cacheDir: '/tmp/models',
      loadPipeline: async () => pipeline,
    });

    expect(defaultEmbedder.modelId).toBe('Xenova/multilingual-e5-small');
    expect(customEmbedder.modelId).toBe('Xenova/other-model');
  });

  it('stores the given cacheDir, which the default pipeline loader uses to configure env.cacheDir', async () => {
    const { pipeline } = fakePipeline(4);
    const embedder = new TransformersEmbedder({
      cacheDir: '/tmp/some-models-dir',
      loadPipeline: async () => pipeline,
    });

    expect(embedder.cacheDir).toBe('/tmp/some-models-dir');
  });
});
