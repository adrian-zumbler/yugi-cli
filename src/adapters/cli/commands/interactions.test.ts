import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type {
  FindInteractions,
  FindInteractionsInput,
  FindInteractionsResult,
} from '../../../application/use-cases/find-interactions.js';
import type { Card } from '../../../domain/card.js';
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

function emptyGroups(card: Card): FindInteractionsResult {
  return {
    card,
    groups: [
      'mentioned_by_name',
      'mentioned_by_archetype',
      'enabled_by_properties',
      'it_searches',
      'it_summons',
      'it_sets',
      'it_requires',
    ].map((group) => ({
      group: group as FindInteractionsResult['groups'][number]['group'],
      queries: [],
      total: 0,
      hits: [],
      effects: [],
      unresolved: [],
      truncated: false,
    })),
  };
}

function fakeFindInteractions(result: FindInteractionsResult): {
  findInteractions: FindInteractions;
  calls: FindInteractionsInput[];
} {
  const calls: FindInteractionsInput[] = [];
  const findInteractions = {
    execute: async (input: FindInteractionsInput) => {
      calls.push(input);
      return result;
    },
  } as unknown as FindInteractions;

  return { findInteractions, calls };
}

function fakeErroringFindInteractions(error: Error): FindInteractions {
  return {
    execute: async () => {
      throw error;
    },
  } as unknown as FindInteractions;
}

function buildTestProgram(findInteractions: FindInteractions) {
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
    findInteractions,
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

describe('interactions command', () => {
  it('looks up by numeric id and prints "(none)" for every empty group', async () => {
    const card = makeCard({ id: 1, name: 'A Feint Plan', type: 'Trap Card' });
    const { findInteractions, calls } = fakeFindInteractions(emptyGroups(card));
    const { program, getStdout } = buildTestProgram(findInteractions);

    await program.parseAsync(['interactions', '1'], { from: 'user' });

    expect(calls).toEqual([{ id: 1, filters: {} }]);
    expect(getStdout()).toBe(
      [
        'Interactions for A Feint Plan (1)',
        '',
        '== mentioned_by_name (0/0) ==',
        '(none)',
        '',
        '== mentioned_by_archetype (0/0) ==',
        '(none)',
        '',
        '== enabled_by_properties (0/0) ==',
        '(none)',
        '',
        '== it_searches (0/0) ==',
        '(none)',
        '',
        '== it_summons (0/0) ==',
        '(none)',
        '',
        '== it_sets (0/0) ==',
        '(none)',
        '',
        '== it_requires (0/0) ==',
        '(none)',
        '',
      ].join('\n'),
    );
  });

  it('looks up by non-numeric name', async () => {
    const card = makeCard({ id: 89631139, name: 'Blue-Eyes White Dragon' });
    const { findInteractions, calls } = fakeFindInteractions(emptyGroups(card));
    const { program } = buildTestProgram(findInteractions);

    await program.parseAsync(['interactions', 'Blue-Eyes White Dragon'], {
      from: 'user',
    });

    expect(calls).toEqual([{ name: 'Blue-Eyes White Dragon', filters: {} }]);
  });

  it('prints a hit line and its indented evidence line for each group hit', async () => {
    const diabellstar = makeCard({
      id: 72270339,
      name: 'Diabellstar the Black Witch',
      race: 'Spellcaster',
      attribute: 'DARK',
      level: 7,
    });
    const darkMagicianOfDestruction = makeCard({
      id: 59400890,
      name: 'Dark Magician of Destruction',
      type: 'Fusion Monster',
      race: 'Spellcaster',
      attribute: 'DARK',
      level: 8,
    });
    const result: FindInteractionsResult = {
      card: diabellstar,
      groups: [
        {
          group: 'mentioned_by_name',
          queries: [],
          total: 0,
          hits: [],
          effects: [],
          unresolved: [],
          truncated: false,
        },
        {
          group: 'mentioned_by_archetype',
          queries: [],
          total: 0,
          hits: [],
          effects: [],
          unresolved: [],
          truncated: false,
        },
        {
          group: 'enabled_by_properties',
          queries: [],
          total: 1,
          hits: [
            {
              card: darkMagicianOfDestruction,
              evidence: {
                sentence:
                  'Must be either Fusion Summoned, or Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
                matchedProperties: ['DARK', 'Spellcaster', 'Level 6 or higher'],
              },
            },
          ],
          effects: [],
          unresolved: [],
          truncated: false,
        },
        {
          group: 'it_searches',
          queries: [],
          total: 0,
          hits: [],
          effects: [],
          unresolved: ['card that mentions it'],
          truncated: false,
        },
        {
          group: 'it_summons',
          queries: [],
          total: 0,
          hits: [],
          effects: [],
          unresolved: [],
          truncated: true,
        },
        {
          group: 'it_sets',
          queries: [],
          total: 0,
          hits: [],
          effects: [],
          unresolved: [],
          truncated: false,
        },
        {
          group: 'it_requires',
          queries: [],
          total: 0,
          hits: [],
          effects: [],
          unresolved: [],
          truncated: false,
        },
      ],
    };
    const { findInteractions } = fakeFindInteractions(result);
    const { program, getStdout } = buildTestProgram(findInteractions);

    await program.parseAsync(['interactions', '72270339'], { from: 'user' });

    expect(getStdout()).toBe(
      [
        'Interactions for Diabellstar the Black Witch (72270339)',
        '',
        '== mentioned_by_name (0/0) ==',
        '(none)',
        '',
        '== mentioned_by_archetype (0/0) ==',
        '(none)',
        '',
        '== enabled_by_properties (1/1) ==',
        'Dark Magician of Destruction (59400890) · Fusion Monster · Spellcaster · DARK · Level 8',
        '  evidence: Must be either Fusion Summoned, or Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
        '',
        '== it_searches (0/0) ==',
        '(none)',
        '  unresolved: card that mentions it',
        '',
        '== it_summons (0/0) ==',
        '  truncated: totals are a lower bound (500-candidate pool reached)',
        '(none)',
        '',
        '== it_sets (0/0) ==',
        '(none)',
        '',
        '== it_requires (0/0) ==',
        '(none)',
        '',
      ].join('\n'),
    );
  });

  it('prints the result as JSON with --json', async () => {
    const card = makeCard({ id: 1, name: 'A Feint Plan', type: 'Trap Card' });
    const result = emptyGroups(card);
    const { findInteractions } = fakeFindInteractions(result);
    const { program, getStdout } = buildTestProgram(findInteractions);

    await program.parseAsync(['interactions', '1', '--json'], {
      from: 'user',
    });

    expect(JSON.parse(getStdout())).toEqual(result);
  });

  it('includes truncated: true in --json when a group is truncated', async () => {
    const card = makeCard({ id: 1, name: 'A Feint Plan', type: 'Trap Card' });
    const result = emptyGroups(card);
    const truncatedGroup = result.groups.find(
      (g) => g.group === 'mentioned_by_name',
    );
    if (truncatedGroup) {
      truncatedGroup.truncated = true;
    }
    const { findInteractions } = fakeFindInteractions(result);
    const { program, getStdout } = buildTestProgram(findInteractions);

    await program.parseAsync(['interactions', '1', '--json'], {
      from: 'user',
    });

    const parsed = JSON.parse(getStdout()) as FindInteractionsResult;
    expect(
      parsed.groups.find((g) => g.group === 'mentioned_by_name')?.truncated,
    ).toBe(true);
  });

  it('parses --limit and forwards shared structured filters', async () => {
    const card = makeCard({ id: 1, name: 'A Feint Plan', type: 'Trap Card' });
    const { findInteractions, calls } = fakeFindInteractions(emptyGroups(card));
    const { program } = buildTestProgram(findInteractions);

    await program.parseAsync(
      [
        'interactions',
        '1',
        '--limit',
        '5',
        '--frame',
        'fusion',
        '--attribute',
        'DARK',
      ],
      { from: 'user' },
    );

    expect(calls).toEqual([
      {
        id: 1,
        limit: 5,
        filters: { frameType: ['fusion'], attribute: ['DARK'] },
      },
    ]);
  });

  it('reports an error from the use case as a single stderr line, exit 1, and empty stdout', async () => {
    const findInteractions = fakeErroringFindInteractions(
      new Error('Card not found: no such card'),
    );
    const { program, getStdout, getStderr } =
      buildTestProgram(findInteractions);

    await expect(
      program.parseAsync(['interactions', 'no such card'], { from: 'user' }),
    ).rejects.toThrow();

    expect(getStdout()).toBe('');
    expect(getStderr()).toContain('Card not found: no such card');
  });
});
