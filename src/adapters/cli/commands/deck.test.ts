import { describe, expect, it } from 'vitest';
import type { DeckSource } from '../../../application/ports/deck-source.js';
import type {
  AnalyzeDeck,
  AnalyzeDeckInput,
  AnalyzeDeckResult,
} from '../../../application/use-cases/analyze-deck.js';
import type { Card } from '../../../domain/card.js';
import type { DeckList } from '../../../domain/deck.js';
import { InvalidDeckError } from '../../../domain/deck.js';
import { buildProgram } from '../program.js';

const emptyCard = {} as Card;

function ref(id: number, name: string) {
  return { id, name };
}

const result: AnalyzeDeckResult = {
  deck: {
    name: 'Test Deck',
    main: [{ card: emptyCard, copies: 3 }],
    extra: [],
    side: [],
  },
  format: 'tcg',
  includeSide: false,
  stats: {
    counts: {
      main: { copies: 42, unique: 24 },
      extra: { copies: 15, unique: 15 },
      side: { copies: 15, unique: 11 },
    },
    main: {
      monsters: 24,
      spells: 10,
      traps: 8,
      byMonsterKind: {},
      byLevel: { '1': 5, '4': 8 },
      byAttribute: { DARK: 10, LIGHT: 8 },
      byRace: { Spellcaster: 9, Fairy: 4 },
      bySpellTrapRace: {},
      byArchetype: { Elfnote: 12, none: 15 },
    },
    extra: {
      byFrame: { fusion: 1, synchro: 10, xyz: 1, link: 3 },
      byLevel: {},
    },
    violations: [
      {
        kind: 'forbidden',
        section: 'main',
        cardId: 1,
        cardName: 'Called by the Grave',
        message: 'Called by the Grave is Forbidden in tcg',
      },
    ],
  },
  graph: {
    cards: [
      {
        id: 1,
        name: 'Lucina',
        section: 'main',
        copies: 3,
        outgoing: [
          {
            from: ref(1, 'Lucina'),
            to: ref(2, 'Regina'),
            kind: 'searches',
            evidence: 'add 1 Regina',
            confidence: 0.9,
          },
        ],
        incoming: [],
      },
      {
        id: 2,
        name: 'Loner',
        section: 'main',
        copies: 1,
        outgoing: [],
        incoming: [],
      },
    ],
    edges: [
      {
        from: ref(1, 'Lucina'),
        to: ref(2, 'Regina'),
        kind: 'searches',
        evidence: 'add 1 Regina',
        confidence: 0.9,
      },
    ],
    materialOptions: [
      {
        target: ref(9, 'June Pride'),
        summonKind: 'synchro',
        level: 10,
        line: '1 Tuner + 1 non-Tuner',
        fragments: [
          {
            text: '1 Tuner',
            min: 1,
            max: 1,
            nonTuner: false,
            candidates: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((n, i) =>
              ref(i, n),
            ),
          },
          {
            text: '1 non-Tuner monster',
            min: 1,
            max: 1,
            nonTuner: true,
            candidates: [],
          },
        ],
        example: [ref(1, 'A'), ref(2, 'B')],
      },
    ],
    report: { structuredSpecs: 1, broadSpecsSkipped: 0, unresolvedSpecs: 0 },
  },
  roles: {
    assignments: [
      {
        card: ref(1, 'Lucina'),
        copies: 3,
        role: 'starter',
        source: 'heuristic',
        evidence: 'add 1 Regina',
      },
    ],
    counts: { starter: 3, extender: 0, hand_trap: 0, non_engine: 1, brick: 0 },
  },
  probabilities: {
    deckSize: 42,
    starters: 3,
    handTraps: 0,
    bricks: 0,
    hands: [
      {
        handSize: 5,
        atLeastOneStarter: 0.9375,
        atLeastOneHandTrap: 0.9051,
        atLeastOneBrick: 0,
        starterAndNoBrick: 0.9375,
      },
    ],
  },
};

const sampleDeck: DeckList = {
  name: 'From Source',
  main: [{ ref: { id: 1 }, copies: 1 }],
  extra: [],
  side: [],
};

function setup(
  options: {
    analyze?: Error;
    result?: AnalyzeDeckResult;
    files?: Record<string, string>;
    fetchError?: Error;
  } = {},
) {
  const inputs: AnalyzeDeckInput[] = [];
  const fetched: string[] = [];
  const analyzeDeck = {
    execute: async (input: AnalyzeDeckInput) => {
      inputs.push(input);
      if (options.analyze) throw options.analyze;
      return options.result ?? result;
    },
  } as unknown as AnalyzeDeck;
  const deckSource: DeckSource = {
    fetchDeck: async (url) => {
      fetched.push(url);
      if (options.fetchError) throw options.fetchError;
      return sampleDeck;
    },
  };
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
    findPaths: unused,
    analyzeDeck,
    deckSource,
    readFile: (path: string) => {
      const content = options.files?.[path];
      if (content === undefined) throw new Error(`ENOENT: ${path}`);
      return content;
    },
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
    writeOut: (s) => {
      stdout += s;
    },
    writeErr: (s) => {
      stderr += s;
    },
  });
  return {
    program,
    inputs,
    fetched,
    getStdout: () => stdout,
    getStderr: () => stderr,
  };
}

describe('deck command', () => {
  it('fetches an http(s) input through the deck source', async () => {
    const { program, inputs, fetched } = setup();

    await program.parseAsync(
      ['deck', 'https://ygoprodeck.com/deck/x-1', '--json'],
      { from: 'user' },
    );

    expect(fetched).toEqual(['https://ygoprodeck.com/deck/x-1']);
    expect(inputs[0]?.deck).toEqual(sampleDeck);
  });

  it('parses a .ydk path with the ydk parser, case-insensitively', async () => {
    const { program, inputs, fetched } = setup({
      files: { 'a.YDK': '#main\n123\n#extra\n!side\n' },
    });

    await program.parseAsync(['deck', 'a.YDK', '--json'], { from: 'user' });

    expect(fetched).toEqual([]);
    expect(inputs[0]?.deck.main).toEqual([{ ref: { id: 123 }, copies: 1 }]);
  });

  it('parses any other path as a plain-text deck list', async () => {
    const { program, inputs } = setup({
      files: { 'deck.txt': '3 Ash Blossom & Joyous Spring\n' },
    });

    await program.parseAsync(['deck', 'deck.txt', '--json'], { from: 'user' });

    expect(inputs[0]?.deck.main).toEqual([
      { ref: { name: 'Ash Blossom & Joyous Spring' }, copies: 3 },
    ]);
  });

  it('passes --format and --include-side through, and omits them otherwise', async () => {
    const a = setup({ files: { 'd.txt': '1 Foo\n' } });
    await a.program.parseAsync(['deck', 'd.txt'], { from: 'user' });
    expect(a.inputs[0]).not.toHaveProperty('format');
    expect(a.inputs[0]).not.toHaveProperty('includeSide');

    const b = setup({ files: { 'd.txt': '1 Foo\n' } });
    await b.program.parseAsync(
      ['deck', 'd.txt', '--format', 'ocg', '--include-side'],
      { from: 'user' },
    );
    expect(b.inputs[0]?.format).toBe('ocg');
    expect(b.inputs[0]?.includeSide).toBe(true);
  });

  it('accumulates repeated --tag values, splitting on the last =', async () => {
    const { program, inputs } = setup({ files: { 'd.txt': '1 Foo\n' } });

    await program.parseAsync(
      ['deck', 'd.txt', '--tag', 'Ash=hand_trap', '--tag', 'A=B=brick'],
      { from: 'user' },
    );

    expect(inputs[0]?.tags).toEqual({ Ash: 'hand_trap', 'A=B': 'brick' });
  });

  it('rejects a --tag without = as a one-line error', async () => {
    const { program, getStderr, getStdout } = setup({
      files: { 'd.txt': '1 Foo\n' },
    });

    await expect(
      program.parseAsync(['deck', 'd.txt', '--tag', 'oops'], { from: 'user' }),
    ).rejects.toMatchObject({ exitCode: 1 });
    expect(getStderr()).toContain('invalid --tag');
    expect(getStdout()).toBe('');
  });

  it('prints the result as JSON with --json', async () => {
    const { program, getStdout } = setup({ files: { 'd.txt': '1 Foo\n' } });

    await program.parseAsync(['deck', 'd.txt', '--json'], { from: 'user' });

    expect(getStdout()).toBe(`${JSON.stringify(result)}\n`);
  });

  it('prints the key sections as text', async () => {
    const { program, getStdout } = setup({ files: { 'd.txt': '1 Foo\n' } });

    await program.parseAsync(['deck', 'd.txt'], { from: 'user' });

    const out = getStdout();
    expect(out).toContain(
      'Deck: Test Deck  format: tcg  main 42 (24 unique)  extra 15  side 15',
    );
    expect(out).toContain('Legality: 1 violation');
    expect(out).toContain(
      'forbidden            Called by the Grave is Forbidden in tcg',
    );
    expect(out).toContain('Main deck: monsters 24, spells 10, traps 8');
    expect(out).toContain('Levels: 1 x5, 4 x8');
    expect(out).toContain('Archetypes: Elfnote 12, none 15');
    expect(out).toContain('Extra deck: fusion 1, synchro 10, xyz 1, link 3');
    expect(out).toContain(
      'Roles: starter 3, extender 0, hand_trap 0, non_engine 1, brick 0',
    );
    expect(out).toContain('starter     x3 Lucina: "add 1 Regina"');
    expect(out).toContain(
      'Opening hand (5 cards): starter 93.8%, hand trap 90.5%, brick 0.0%, starter & no brick 93.8%',
    );
    expect(out).toContain('Interactions: 1 edges');
    expect(out).toContain('searches -> Regina (0.9): "add 1 Regina"');
    expect(out).not.toContain('Loner');
    expect(out).toContain(
      'June Pride (synchro, Level 10): 1 Tuner [A, B, C, D, E, F, +2 more]',
    );
    expect(out).toContain('+ 1 non-Tuner monster [none]');
    expect(out).toContain('example: A + B');
  });

  it('keeps multi-line evidence on one line', async () => {
    const multi = structuredClone(result);
    const assignment = multi.roles.assignments[0];
    if (assignment) assignment.evidence = 'line one\n● line two\r\nline three';
    const { program, getStdout } = setup({
      result: multi,
      files: { 'd.txt': '1 Foo\n' },
    });

    await program.parseAsync(['deck', 'd.txt'], { from: 'user' });

    expect(getStdout()).toContain('"line one ● line two line three"');
  });

  it('reports use case errors as one stderr line with exit code 1', async () => {
    const { program, getStderr, getStdout } = setup({
      analyze: new Error('Card not found: Foo'),
      files: { 'd.txt': '1 Foo\n' },
    });

    await expect(
      program.parseAsync(['deck', 'd.txt'], { from: 'user' }),
    ).rejects.toMatchObject({ exitCode: 1 });
    expect(getStderr()).toBe('Card not found: Foo\n');
    expect(getStdout()).toBe('');
  });

  it('reports unreadable files, bad decks and source failures the same way', async () => {
    const missing = setup();
    await expect(
      missing.program.parseAsync(['deck', 'nope.txt'], { from: 'user' }),
    ).rejects.toMatchObject({ exitCode: 1 });
    expect(missing.getStderr()).toContain('ENOENT');

    const bad = setup({ files: { 'd.txt': '#main\n' } });
    await expect(
      bad.program.parseAsync(['deck', 'd.txt'], { from: 'user' }),
    ).rejects.toMatchObject({ exitCode: 1 });

    const failing = setup({ fetchError: new InvalidDeckError('no cards') });
    await expect(
      failing.program.parseAsync(['deck', 'http://x/y'], { from: 'user' }),
    ).rejects.toMatchObject({ exitCode: 1 });
    expect(failing.getStderr()).toBe('no cards\n');
  });
});
