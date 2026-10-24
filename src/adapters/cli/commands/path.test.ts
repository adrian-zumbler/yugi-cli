import { describe, expect, it } from 'vitest';
import type {
  FindPaths,
  FindPathsInput,
  FindPathsResult,
} from '../../../application/use-cases/find-paths.js';
import type { Card } from '../../../domain/card.js';
import { buildProgram } from '../program.js';

function makeCard(
  overrides: Partial<Card> & { id: number; name: string },
): Card {
  return {
    type: 'Effect Monster',
    frameType: 'effect',
    humanReadableType: 'Effect Monster',
    description: 'desc',
    race: 'Dragon',
    archetype: null,
    attribute: null,
    level: null,
    atk: null,
    def: null,
    linkValue: null,
    linkMarkers: [],
    pendulumScale: null,
    pendulumDescription: null,
    monsterDescription: null,
    typeline: [],
    formats: [],
    banlist: { tcg: null, ocg: null, goat: null },
    konamiId: null,
    tcgDate: null,
    ocgDate: null,
    hasEffect: false,
    mdRarity: null,
    staple: false,
    imageUrl: null,
    ygoprodeckUrl: 'https://ygoprodeck.com/card',
    alternateIds: [],
    ...overrides,
  };
}

const from = makeCard({ id: 1, name: 'Card A' });
const to = makeCard({ id: 3, name: 'Card C' });

const twoStepResult: FindPathsResult = {
  from,
  to,
  explored: 7,
  truncated: false,
  paths: [
    {
      score: 0.45,
      steps: [
        {
          from: { id: 1, name: 'Card A' },
          to: { id: 2, name: 'Card B' },
          kind: 'searches',
          confidence: 0.9,
          evidence: 'Add 1 "Card B" from your Deck to your hand.',
        },
        {
          from: { id: 2, name: 'Card B' },
          to: { id: 3, name: 'Card C' },
          kind: 'generic',
          confidence: 0.5,
          evidence: '2 monsters with the same Type',
        },
      ],
    },
  ],
};

function fakeFindPaths(result: FindPathsResult | Error): {
  findPaths: FindPaths;
  calls: FindPathsInput[];
} {
  const calls: FindPathsInput[] = [];
  const findPaths = {
    execute: async (input: FindPathsInput) => {
      calls.push(input);
      if (result instanceof Error) {
        throw result;
      }
      return result;
    },
  } as unknown as FindPaths;
  return { findPaths, calls };
}

function buildTestProgram(findPaths: FindPaths) {
  const unused = {
    execute: async () => {
      throw new Error('not used in these tests');
    },
  } as never;
  const program = buildProgram({
    version: '0.1.0',
    getCatalogStatus: unused,
    syncCatalog: unused,
    searchCards: unused,
    getCard: unused,
    indexCatalog: unused,
    askQuestion: unused,
    findInteractions: unused,
    buildCardGraph: unused,
    findPaths,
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

describe('path command', () => {
  it('appends the materials a generic step uses to its line', async () => {
    const materialResult: FindPathsResult = {
      ...twoStepResult,
      paths: [
        {
          score: 0.5,
          steps: [
            {
              from: { id: 2, name: 'Card B' },
              to: { id: 3, name: 'Card C' },
              kind: 'generic',
              confidence: 0.5,
              evidence: '1 Tuner + 1+ non-Tuners',
              materials: [
                { id: 1, name: 'Card A' },
                { id: 2, name: 'Card B' },
              ],
            },
          ],
        },
      ],
    };
    const { findPaths } = fakeFindPaths(materialResult);
    const { program, getStdout } = buildTestProgram(findPaths);

    await program.parseAsync(['path', 'Card B', 'Card C'], { from: 'user' });

    expect(getStdout()).toContain(
      '  1. Card B --(generic 0.5)--> Card C: "1 Tuner + 1+ non-Tuners" [materials: Card A + Card B]',
    );
  });

  it('prints one block per path with numbered steps and their evidence', async () => {
    const { findPaths, calls } = fakeFindPaths(twoStepResult);
    const { program, getStdout } = buildTestProgram(findPaths);

    await program.parseAsync(['path', 'Card A', 'Card C'], { from: 'user' });

    expect(calls).toEqual([
      { from: { name: 'Card A' }, to: { name: 'Card C' } },
    ]);
    expect(getStdout()).toBe(
      [
        'Paths from Card A (1) to Card C (3): 1 found',
        '',
        '#1 score 0.450 (2 steps)',
        '  1. Card A --(searches 0.9)--> Card B: "Add 1 "Card B" from your Deck to your hand."',
        '  2. Card B --(generic 0.5)--> Card C: "2 monsters with the same Type"',
        '',
      ].join('\n'),
    );
  });

  it('collects each repeated --via in order, as names or numeric ids', async () => {
    const { findPaths, calls } = fakeFindPaths(twoStepResult);
    const { program } = buildTestProgram(findPaths);

    await program.parseAsync(
      ['path', 'Card A', 'Card C', '--via', 'Card B', '--via', '7'],
      { from: 'user' },
    );

    expect(calls).toEqual([
      {
        from: { name: 'Card A' },
        to: { name: 'Card C' },
        via: [{ name: 'Card B' }, { id: 7 }],
      },
    ]);
  });

  it('passes numeric identifiers as ids and the options as typed input', async () => {
    const { findPaths, calls } = fakeFindPaths(twoStepResult);
    const { program } = buildTestProgram(findPaths);

    await program.parseAsync(
      [
        'path',
        '1',
        'Card C',
        '--max-steps',
        '5',
        '--min-confidence',
        '0.3',
        '--limit',
        '3',
        '--format',
        'tcg',
      ],
      { from: 'user' },
    );

    expect(calls).toEqual([
      {
        from: { id: 1 },
        to: { name: 'Card C' },
        maxSteps: 5,
        minConfidence: 0.3,
        limit: 3,
        format: 'tcg',
      },
    ]);
  });

  it('prints the full result as one JSON line with --json', async () => {
    const { findPaths } = fakeFindPaths(twoStepResult);
    const { program, getStdout } = buildTestProgram(findPaths);

    await program.parseAsync(['path', 'Card A', 'Card C', '--json'], {
      from: 'user',
    });

    expect(getStdout()).toBe(`${JSON.stringify(twoStepResult)}\n`);
  });

  it('exits 0 and says so when no path was found, noting a truncated search', async () => {
    const { findPaths } = fakeFindPaths({
      ...twoStepResult,
      paths: [],
      truncated: true,
    });
    const { program, getStdout } = buildTestProgram(findPaths);

    await program.parseAsync(['path', 'Card A', 'Card C'], { from: 'user' });

    expect(getStdout()).toBe(
      [
        'Paths from Card A (1) to Card C (3): 0 found',
        '',
        'truncated: the search hit a bound, so better paths may exist',
        '',
      ].join('\n'),
    );
  });

  it('reports a use case error as one stderr line with exit code 1 and empty stdout', async () => {
    const { findPaths } = fakeFindPaths(new Error('Card not found: Nope'));
    const { program, getStdout, getStderr } = buildTestProgram(findPaths);

    await expect(
      program.parseAsync(['path', 'Card A', 'Nope'], { from: 'user' }),
    ).rejects.toMatchObject({ exitCode: 1 });

    expect(getStdout()).toBe('');
    expect(getStderr()).toBe('Card not found: Nope\n');
  });
});
