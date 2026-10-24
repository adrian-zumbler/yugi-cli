import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { SearchCards } from '../../../application/use-cases/search-cards.js';
import type { Card } from '../../../domain/card.js';
import type {
  SearchQuery,
  SearchResult,
} from '../../../domain/search-query.js';
import { buildProgram } from '../program.js';

const require = createRequire(import.meta.url);
const packageJson = require('../../../../package.json') as { version: string };

function makeCard(overrides: Partial<Card> & { id: number }): Card {
  return {
    name: 'Test Card',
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

function fakeSearchCards(result: SearchResult): {
  searchCards: SearchCards;
  calls: Partial<SearchQuery>[];
} {
  const calls: Partial<SearchQuery>[] = [];
  const searchCards = {
    execute: async (query: Partial<SearchQuery>) => {
      calls.push(query);
      return result;
    },
  } as unknown as SearchCards;

  return { searchCards, calls };
}

function fakeErroringSearchCards(error: Error): SearchCards {
  return {
    execute: async () => {
      throw error;
    },
  } as unknown as SearchCards;
}

function buildTestProgram(searchCards: SearchCards) {
  const program = buildProgram({
    version: packageJson.version,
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
    searchCards,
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

describe('search command', () => {
  it('builds a text query from positional terms and prints one line per card plus the footer', async () => {
    const card = makeCard({
      id: 1,
      name: 'Test Card',
      type: 'Effect Monster',
      race: 'Dragon',
      attribute: 'DARK',
      level: 4,
      atk: 1500,
      def: 1200,
    });
    const { searchCards, calls } = fakeSearchCards({ total: 1, cards: [card] });
    const { program, getStdout } = buildTestProgram(searchCards);

    await program.parseAsync(['search', 'ritual', 'monster'], {
      from: 'user',
    });

    expect(calls[0]).toEqual({ text: 'ritual monster', limit: 20, offset: 0 });
    expect(getStdout()).toBe(
      '1  Test Card — Effect Monster · Dragon · DARK · Level 4 · ATK 1500 / DEF 1200\nShowing 1-1 of 1\n',
    );
  });

  it('sets the name filter from --name, omitting text when there are no positional terms', async () => {
    const { searchCards, calls } = fakeSearchCards({ total: 0, cards: [] });
    const { program } = buildTestProgram(searchCards);

    await program.parseAsync(['search', '--name', 'nekroz'], {
      from: 'user',
    });

    expect(calls[0]).toEqual({ name: 'nekroz', limit: 20, offset: 0 });
  });

  it('keeps a multi-word positional argument together as a phrase', async () => {
    const { searchCards, calls } = fakeSearchCards({ total: 0, cards: [] });
    const { program } = buildTestProgram(searchCards);

    await program.parseAsync(['search', 'ritual monster', 'hand'], {
      from: 'user',
    });

    expect(calls[0]).toEqual({
      text: '"ritual monster" hand',
      limit: 20,
      offset: 0,
    });
  });

  it('keeps a multi-word --name value together as a phrase', async () => {
    const { searchCards, calls } = fakeSearchCards({ total: 0, cards: [] });
    const { program } = buildTestProgram(searchCards);

    await program.parseAsync(['search', '--name', 'nekroz of'], {
      from: 'user',
    });

    expect(calls[0]).toEqual({ name: '"nekroz of"', limit: 20, offset: 0 });
  });

  it('leaves a single-word positional argument unchanged, including a prefix term', async () => {
    const { searchCards, calls } = fakeSearchCards({ total: 0, cards: [] });
    const { program } = buildTestProgram(searchCards);

    await program.parseAsync(['search', 'nekr*'], { from: 'user' });

    expect(calls[0]).toEqual({ text: 'nekr*', limit: 20, offset: 0 });
  });

  it('removes inner double quotes before wrapping a multi-word argument as a phrase', async () => {
    const { searchCards, calls } = fakeSearchCards({ total: 0, cards: [] });
    const { program } = buildTestProgram(searchCards);

    await program.parseAsync(['search', 'Add 1 "Nekroz" Spell'], {
      from: 'user',
    });

    expect(calls[0]).toEqual({
      text: '"Add 1 Nekroz Spell"',
      limit: 20,
      offset: 0,
    });
  });

  it('collects repeatable --type/--frame/--race/--attribute options into arrays', async () => {
    const { searchCards, calls } = fakeSearchCards({ total: 0, cards: [] });
    const { program } = buildTestProgram(searchCards);

    await program.parseAsync(
      [
        'search',
        '--type',
        'Spell Card',
        '--type',
        'Trap Card',
        '--frame',
        'spell',
        '--race',
        'Ritual',
        '--attribute',
        'DARK',
        '--attribute',
        'LIGHT',
      ],
      { from: 'user' },
    );

    expect(calls[0]).toEqual({
      type: ['Spell Card', 'Trap Card'],
      frameType: ['spell'],
      race: ['Ritual'],
      attribute: ['DARK', 'LIGHT'],
      limit: 20,
      offset: 0,
    });
  });

  it('parses --level/--atk/--def/--link/--scale as ranges', async () => {
    const { searchCards, calls } = fakeSearchCards({ total: 0, cards: [] });
    const { program } = buildTestProgram(searchCards);

    await program.parseAsync(
      [
        'search',
        '--level',
        '8-',
        '--atk',
        '3000-',
        '--def',
        '5-8',
        '--link',
        '4',
        '--scale',
        '-8',
      ],
      { from: 'user' },
    );

    expect(calls[0]).toEqual({
      level: { min: 8 },
      atk: { min: 3000 },
      def: { min: 5, max: 8 },
      linkValue: { min: 4, max: 4 },
      pendulumScale: { max: 8 },
      limit: 20,
      offset: 0,
    });
  });

  it('passes --archetype, --format, --ban-tcg, and --ban-ocg through as given', async () => {
    const { searchCards, calls } = fakeSearchCards({ total: 0, cards: [] });
    const { program } = buildTestProgram(searchCards);

    await program.parseAsync(
      [
        'search',
        '--archetype',
        'Nekroz',
        '--format',
        'Master Duel',
        '--ban-tcg',
        'Forbidden',
        '--ban-ocg',
        'Limited',
      ],
      { from: 'user' },
    );

    expect(calls[0]).toEqual({
      archetype: 'Nekroz',
      format: 'Master Duel',
      banTcg: 'Forbidden',
      banOcg: 'Limited',
      limit: 20,
      offset: 0,
    });
  });

  it('sets hasEffect from --effect and --no-effect, omitting it when neither is given', async () => {
    const { searchCards, calls } = fakeSearchCards({ total: 0, cards: [] });
    const { program } = buildTestProgram(searchCards);

    await program.parseAsync(['search', '--effect'], { from: 'user' });
    await program.parseAsync(['search', '--no-effect'], { from: 'user' });
    await program.parseAsync(['search'], { from: 'user' });

    expect(calls[0]).toEqual({ hasEffect: true, limit: 20, offset: 0 });
    expect(calls[1]).toEqual({ hasEffect: false, limit: 20, offset: 0 });
    expect(calls[2]).toEqual({ limit: 20, offset: 0 });
  });

  it('sets genericMaterial from --generic-material and --no-generic-material, omitting it when neither is given', async () => {
    const { searchCards, calls } = fakeSearchCards({ total: 0, cards: [] });
    const { program } = buildTestProgram(searchCards);

    await program.parseAsync(['search', '--generic-material'], {
      from: 'user',
    });
    await program.parseAsync(['search', '--no-generic-material'], {
      from: 'user',
    });
    await program.parseAsync(['search'], { from: 'user' });

    expect(calls[0]).toEqual({ genericMaterial: true, limit: 20, offset: 0 });
    expect(calls[1]).toEqual({ genericMaterial: false, limit: 20, offset: 0 });
    expect(calls[2]).toEqual({ limit: 20, offset: 0 });
  });

  it('overrides limit/offset defaults and echoes them in --json output', async () => {
    const card = makeCard({ id: 42 });
    const { searchCards, calls } = fakeSearchCards({ total: 5, cards: [card] });
    const { program, getStdout } = buildTestProgram(searchCards);

    await program.parseAsync(
      ['search', '--limit', '1', '--offset', '2', '--json'],
      { from: 'user' },
    );

    expect(calls[0]).toEqual({ limit: 1, offset: 2 });
    expect(JSON.parse(getStdout())).toEqual({
      total: 5,
      offset: 2,
      count: 1,
      cards: [card],
    });
  });

  it('prints "No cards match." when the result is empty', async () => {
    const { searchCards } = fakeSearchCards({ total: 0, cards: [] });
    const { program, getStdout } = buildTestProgram(searchCards);

    await program.parseAsync(['search', 'nonexistent'], { from: 'user' });

    expect(getStdout()).toBe('No cards match.\n');
  });

  it('reports an invalid range as a single stderr line, exit 1, and empty stdout', async () => {
    const { searchCards } = fakeSearchCards({ total: 0, cards: [] });
    const { program, getStdout, getStderr } = buildTestProgram(searchCards);

    await expect(
      program.parseAsync(['search', '--level', 'not-a-range'], {
        from: 'user',
      }),
    ).rejects.toThrow();

    expect(getStdout()).toBe('');
    expect(getStderr()).toContain('invalid range');
  });

  it('reports an error from the use case as a single stderr line, exit 1, and empty stdout', async () => {
    const searchCards = fakeErroringSearchCards(
      new Error('Catalog is empty. Run "yugi-cli sync" first.'),
    );
    const { program, getStdout, getStderr } = buildTestProgram(searchCards);

    await expect(
      program.parseAsync(['search'], { from: 'user' }),
    ).rejects.toThrow();

    expect(getStdout()).toBe('');
    expect(getStderr()).toContain('Catalog is empty');
  });
});
