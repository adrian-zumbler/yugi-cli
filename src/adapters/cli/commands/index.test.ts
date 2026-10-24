import { describe, expect, it } from 'vitest';
import type { IndexCatalog } from '../../../application/use-cases/index-catalog.js';
import { buildProgram } from '../program.js';

interface FakeIndexCatalogOptions {
  status?: 'indexed' | 'skipped';
  modelId?: string;
  dimensions?: number;
  cardCount?: number;
  durationMs?: number;
  progressCalls?: [number, number][];
  error?: Error;
}

function fakeIndexCatalog(options: FakeIndexCatalogOptions = {}): {
  indexCatalog: IndexCatalog;
  executeCalls: { force?: boolean }[];
} {
  const executeCalls: { force?: boolean }[] = [];
  const indexCatalog = {
    execute: async (input: {
      force?: boolean;
      onProgress?: (done: number, total: number) => void;
    }) => {
      executeCalls.push({ force: input.force });
      if (options.error) {
        throw options.error;
      }
      for (const [done, total] of options.progressCalls ?? []) {
        input.onProgress?.(done, total);
      }
      return {
        status: options.status ?? 'indexed',
        modelId: options.modelId ?? 'Xenova/multilingual-e5-small',
        dimensions: options.dimensions ?? 384,
        cardCount: options.cardCount ?? 14586,
        durationMs: options.durationMs ?? 152300,
      };
    },
  } as unknown as IndexCatalog;

  return { indexCatalog, executeCalls };
}

function buildTestProgram(indexCatalog: IndexCatalog) {
  const program = buildProgram({
    version: '0.1.0',
    getCatalogStatus: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    syncCatalog: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    searchCards: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    getCard: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    indexCatalog,
    askQuestion: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    findInteractions: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    buildCardGraph: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    findPaths: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    analyzeDeck: undefined as never,
    deckSource: undefined as never,
    createMcpServer: (() => {
      throw new Error('not used in these tests');
    }) as never,
    createTransport: (() => {
      throw new Error('not used in these tests');
    }) as never,
    createWebServer: (() => {
      throw new Error('not used in these tests');
    }) as never,
  });
  let stdout = '';
  let stderr = '';
  program.exitOverride();
  program.configureOutput({
    writeOut: (str) => {
      stdout += str;
    },
    writeErr: (str) => {
      stderr += str;
    },
  });

  return { program, getStdout: () => stdout, getStderr: () => stderr };
}

describe('index command', () => {
  it('prints the indexed result line on stdout, using the model name without its org prefix', async () => {
    const { indexCatalog } = fakeIndexCatalog({
      status: 'indexed',
      modelId: 'Xenova/multilingual-e5-small',
      dimensions: 384,
      cardCount: 14586,
      durationMs: 152300,
    });
    const { program, getStdout } = buildTestProgram(indexCatalog);

    await program.parseAsync(['index'], { from: 'user' });

    expect(getStdout()).toBe(
      'Indexed 14586 cards with multilingual-e5-small (384 dims) in 152.3s\n',
    );
  });

  it('prints the skipped result line on stdout, using the model name without its org prefix', async () => {
    const { indexCatalog } = fakeIndexCatalog({
      status: 'skipped',
      modelId: 'Xenova/multilingual-e5-small',
      dimensions: 384,
      cardCount: 14586,
    });
    const { program, getStdout } = buildTestProgram(indexCatalog);

    await program.parseAsync(['index'], { from: 'user' });

    expect(getStdout()).toBe(
      'Vector index already up to date (14586 cards, multilingual-e5-small). Use --force to rebuild.\n',
    );
  });

  it('prints the result as JSON with --json, keeping the full modelId', async () => {
    const { indexCatalog } = fakeIndexCatalog({
      status: 'indexed',
      modelId: 'Xenova/multilingual-e5-small',
      dimensions: 384,
      cardCount: 14586,
      durationMs: 152300,
    });
    const { program, getStdout } = buildTestProgram(indexCatalog);

    await program.parseAsync(['index', '--json'], { from: 'user' });

    expect(JSON.parse(getStdout())).toEqual({
      status: 'indexed',
      modelId: 'Xenova/multilingual-e5-small',
      dimensions: 384,
      cardCount: 14586,
      durationMs: 152300,
    });
  });

  it('passes --force through to the use case', async () => {
    const { indexCatalog, executeCalls } = fakeIndexCatalog({});
    const { program } = buildTestProgram(indexCatalog);

    await program.parseAsync(['index', '--force'], { from: 'user' });

    expect(executeCalls).toEqual([{ force: true }]);
  });

  it('writes loading and embedding progress to stderr in text mode, not JSON mode', async () => {
    const { indexCatalog } = fakeIndexCatalog({
      progressCalls: [
        [1500, 14586],
        [14586, 14586],
      ],
      cardCount: 14586,
    });
    const { program, getStderr } = buildTestProgram(indexCatalog);

    await program.parseAsync(['index'], { from: 'user' });

    expect(getStderr()).toContain('Loading model');
    expect(getStderr()).toContain('Embedding 1500/14586 cards...');
    expect(getStderr()).toContain('Embedding 14586/14586 cards...');
  });

  it('writes no progress to stderr in JSON mode', async () => {
    const { indexCatalog } = fakeIndexCatalog({
      progressCalls: [[100, 14586]],
    });
    const { program, getStderr } = buildTestProgram(indexCatalog);

    await program.parseAsync(['index', '--json'], { from: 'user' });

    expect(getStderr()).toBe('');
  });

  it('reports an error from the use case as a single stderr line, exit 1, and empty stdout', async () => {
    const { indexCatalog } = fakeIndexCatalog({
      error: new Error('Catalog is empty. Run "yugi-cli sync" first.'),
    });
    const { program, getStdout, getStderr } = buildTestProgram(indexCatalog);

    await expect(
      program.parseAsync(['index'], { from: 'user' }),
    ).rejects.toThrow();
    expect(getStdout()).toBe('');
    expect(getStderr()).toContain('Catalog is empty');
  });
});
