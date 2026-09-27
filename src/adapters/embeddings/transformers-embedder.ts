import type {
  Embedder,
  EmbeddingKind,
} from '../../application/ports/embedder.js';

const DEFAULT_MODEL_ID = 'Xenova/multilingual-e5-small';

const PREFIXES: Record<EmbeddingKind, string> = {
  query: 'query: ',
  passage: 'passage: ',
};

/** The subset of a transformers.js feature-extraction pipeline output used here. */
export interface FeatureExtractionOutput {
  data: Float32Array | number[];
  /** `[batchSize, dimensions]` after mean pooling. */
  dims: [number, number];
}

export type FeatureExtractionPipeline = (
  texts: string[],
  options: { pooling: 'mean'; normalize: boolean },
) => Promise<FeatureExtractionOutput>;

export interface TransformersEmbedderDeps {
  modelId?: string;
  cacheDir: string;
  /** Injectable for tests; defaults to loading the real transformers.js pipeline. */
  loadPipeline?: () => Promise<FeatureExtractionPipeline>;
}

/**
 * `Embedder` over `@huggingface/transformers` (ONNX, local, no API key).
 * `@huggingface/transformers` is imported only via dynamic `import()`, on the
 * first `embed()` call, so commands that never embed anything (e.g.
 * `--version`, `search`) never pay its load cost.
 */
export class TransformersEmbedder implements Embedder {
  readonly modelId: string;
  readonly cacheDir: string;
  private _dimensions = 0;
  private pipelinePromise: Promise<FeatureExtractionPipeline> | undefined;
  private readonly loadPipelineImpl: () => Promise<FeatureExtractionPipeline>;

  constructor(deps: TransformersEmbedderDeps) {
    this.modelId = deps.modelId ?? DEFAULT_MODEL_ID;
    this.cacheDir = deps.cacheDir;
    this.loadPipelineImpl =
      deps.loadPipeline ?? (() => this.loadRealPipeline());
  }

  get dimensions(): number {
    return this._dimensions;
  }

  async embed(texts: string[], kind: EmbeddingKind): Promise<Float32Array[]> {
    const extractor = await this.getPipeline();
    const prefixed = texts.map((text) => `${PREFIXES[kind]}${text}`);
    const output = await extractor(prefixed, {
      pooling: 'mean',
      normalize: true,
    });

    const dimensions = output.dims[1];
    this._dimensions = dimensions;

    const data =
      output.data instanceof Float32Array
        ? output.data
        : Float32Array.from(output.data);

    const vectors: Float32Array[] = [];
    for (let i = 0; i < texts.length; i++) {
      vectors.push(data.slice(i * dimensions, (i + 1) * dimensions));
    }
    return vectors;
  }

  private getPipeline(): Promise<FeatureExtractionPipeline> {
    this.pipelinePromise ??= this.loadPipelineImpl();
    return this.pipelinePromise;
  }

  private async loadRealPipeline(): Promise<FeatureExtractionPipeline> {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.cacheDir = this.cacheDir;
    const extractor = await pipeline('feature-extraction', this.modelId, {
      dtype: 'q8',
    });
    return extractor as unknown as FeatureExtractionPipeline;
  }
}
