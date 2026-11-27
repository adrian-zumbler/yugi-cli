import { describe, expect, it } from 'vitest';
import type {
  BuildCardGraph,
  BuildCardGraphResult,
  ProgressEvent,
} from '../../../application/use-cases/build-card-graph.js';
import { buildProgram } from '../program.js';

interface FakeBuildCardGraphOptions {
  result?: BuildCardGraphResult;
  progressEvents?: ProgressEvent[];
  error?: Error;
}

function fakeBuildCardGraph(options: FakeBuildCardGraphOptions = {}): {
  buildCardGraph: BuildCardGraph;
  executeCalls: { force?: boolean }[];
} {
  const executeCalls: { force?: boolean }[] = [];
  const buildCardGraph = {
    execute: async (input: {
      force?: boolean;
      onProgress?: (event: ProgressEvent) => void;
    }) => {
      executeCalls.push({ force: input.force });
      if (options.error) {
        throw options.error;
      }
      for (const event of options.progressEvents ?? []) {
        input.onProgress?.(event);
      }
      return (
        options.result ?? {
          built: true,
          status: {
            catalogVersion: JSON.stringify({
              version: '147.20',
              updatedAt: '2026-09-27 00:00:00',
            }),
            extractorVersion: 1,
            edgeCount: 100,
          },
          report: {
            cardCount: 14590,
            cardsWithOutgoing: 3000,
            cardsWithIncoming: 4000,
            edgesByKind: {
              searches: 10,
              summons: 20,
              sets: 30,
              sends: 7,
              material_for: 15,
              enables: 5,
              mentions: 20,
            },
            structuredSpecs: 500,
            broadSpecsSkipped: 3,
            unresolvedSpecs: 200,
          },
          elapsedMs: 1500,
        }
      );
    },
  } as unknown as BuildCardGraph;

  return { buildCardGraph, executeCalls };
}

function buildTestProgram(buildCardGraph: BuildCardGraph) {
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
    indexCatalog: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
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
    buildCardGraph,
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

describe('graph command', () => {
  it('prints the built-graph summary lines on stdout', async () => {
    const { buildCardGraph } = fakeBuildCardGraph();
    const { program, getStdout } = buildTestProgram(buildCardGraph);

    await program.parseAsync(['graph'], { from: 'user' });

    const output = getStdout();
    expect(output).toContain('Built graph: 14590 cards, 100 edges in 1.5s');
    expect(output).toContain(
      'edges: searches 10 · summons 20 · sets 30 · sends 7 · material_for 15 · enables 5 · mentions 20',
    );
    expect(output).toContain(
      'coverage: 3000 cards (20.6%) with outgoing edges, 4000 (27.4%) with incoming',
    );
    expect(output).toContain(
      'skipped: 3 broad specs (> 500 matches), 200 unresolved specs',
    );
  });

  it('prints the up-to-date line on stdout when the graph was skipped', async () => {
    const { buildCardGraph } = fakeBuildCardGraph({
      result: {
        built: false,
        status: {
          catalogVersion: JSON.stringify({
            version: '147.20',
            updatedAt: '2026-09-27 00:00:00',
          }),
          extractorVersion: 1,
          edgeCount: 12345,
        },
        elapsedMs: 5,
      },
    });
    const { program, getStdout } = buildTestProgram(buildCardGraph);

    await program.parseAsync(['graph'], { from: 'user' });

    expect(getStdout()).toBe(
      'Graph up to date: catalog 147.20, 12345 edges (extractor v1)\n',
    );
  });

  it('prints the result as JSON with --json', async () => {
    const { buildCardGraph } = fakeBuildCardGraph();
    const { program, getStdout } = buildTestProgram(buildCardGraph);

    await program.parseAsync(['graph', '--json'], { from: 'user' });

    const parsed = JSON.parse(getStdout());
    expect(parsed.built).toBe(true);
    expect(parsed.status.edgeCount).toBe(100);
  });

  it('passes --force through to the use case', async () => {
    const { buildCardGraph, executeCalls } = fakeBuildCardGraph();
    const { program } = buildTestProgram(buildCardGraph);

    await program.parseAsync(['graph', '--force'], { from: 'user' });

    expect(executeCalls).toEqual([{ force: true }]);
  });

  it('writes stage progress to stderr in text mode, not JSON mode', async () => {
    const { buildCardGraph } = fakeBuildCardGraph({
      progressEvents: [
        { stage: 'loading' },
        { stage: 'extracting' },
        { stage: 'storing' },
      ],
    });
    const { program, getStderr } = buildTestProgram(buildCardGraph);

    await program.parseAsync(['graph'], { from: 'user' });

    expect(getStderr()).toContain('Loading cards...');
    expect(getStderr()).toContain('Extracting edges...');
    expect(getStderr()).toContain('Storing graph...');
  });

  it('writes no progress to stderr in JSON mode', async () => {
    const { buildCardGraph } = fakeBuildCardGraph({
      progressEvents: [{ stage: 'loading' }],
    });
    const { program, getStderr } = buildTestProgram(buildCardGraph);

    await program.parseAsync(['graph', '--json'], { from: 'user' });

    expect(getStderr()).toBe('');
  });

  it('reports an error from the use case as a single stderr line, exit 1, and empty stdout', async () => {
    const { buildCardGraph } = fakeBuildCardGraph({
      error: new Error('Catalog is empty. Run "yugi-cli sync" first.'),
    });
    const { program, getStdout, getStderr } = buildTestProgram(buildCardGraph);

    await expect(
      program.parseAsync(['graph'], { from: 'user' }),
    ).rejects.toThrow();
    expect(getStdout()).toBe('');
    expect(getStderr()).toContain('Catalog is empty');
  });
});
