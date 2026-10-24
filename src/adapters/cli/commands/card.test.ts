import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type {
  GetCard,
  GetCardInput,
} from '../../../application/use-cases/get-card.js';
import { CardNotFoundError } from '../../../application/use-cases/get-card.js';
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
    description: 'A short effect description.',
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

function fakeGetCard(result: Card): {
  getCard: GetCard;
  calls: GetCardInput[];
} {
  const calls: GetCardInput[] = [];
  const getCard = {
    execute: async (input: GetCardInput) => {
      calls.push(input);
      return result;
    },
  } as unknown as GetCard;

  return { getCard, calls };
}

function fakeErroringGetCard(error: Error): GetCard {
  return {
    execute: async () => {
      throw error;
    },
  } as unknown as GetCard;
}

function buildTestProgram(getCard: GetCard) {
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
    getCard,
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

describe('card command', () => {
  it('looks up by numeric id and prints a full text card', async () => {
    const card = makeCard({
      id: 89631139,
      name: 'Blue-Eyes White Dragon',
      type: 'Normal Monster',
      frameType: 'normal',
      race: 'Dragon',
      attribute: 'LIGHT',
      level: 8,
      atk: 3000,
      def: 2500,
      archetype: 'Blue-Eyes',
      formats: ['TCG', 'OCG'],
      banlist: { tcg: 'Limited', ocg: null, goat: null },
      tcgDate: '2002-03-08',
      ocgDate: '1999-03-06',
      mdRarity: 'Ultra Rare',
      imageUrl: 'https://images.ygoprodeck.com/images/cards/89631139.jpg',
      description: 'This legendary dragon is a powerful engine of destruction.',
    });
    const { getCard, calls } = fakeGetCard(card);
    const { program, getStdout } = buildTestProgram(getCard);

    await program.parseAsync(['card', '89631139'], { from: 'user' });

    expect(calls).toEqual([{ id: 89631139 }]);
    expect(getStdout()).toBe(
      [
        'Blue-Eyes White Dragon (89631139)',
        'Normal Monster (normal) · Dragon · LIGHT',
        'Level 8',
        'ATK 3000 / DEF 2500',
        'Archetype: Blue-Eyes',
        'Formats: TCG, OCG',
        'Banlist: TCG Limited',
        'Released: TCG 2002-03-08, OCG 1999-03-06',
        'Rarity: Ultra Rare',
        'Image: https://images.ygoprodeck.com/images/cards/89631139.jpg',
        '',
        'This legendary dragon is a powerful engine of destruction.',
        '',
      ].join('\n'),
    );
  });

  it('looks up by non-numeric name', async () => {
    const card = makeCard({ id: 51124303, name: 'Nekroz Kaleidoscope' });
    const { getCard, calls } = fakeGetCard(card);
    const { program } = buildTestProgram(getCard);

    await program.parseAsync(['card', 'Nekroz Kaleidoscope'], {
      from: 'user',
    });

    expect(calls).toEqual([{ name: 'Nekroz Kaleidoscope' }]);
  });

  it('omits optional lines for a minimal card', async () => {
    const card = makeCard({ id: 1, name: 'A Feint Plan', type: 'Trap Card' });
    const { getCard } = fakeGetCard(card);
    const { program, getStdout } = buildTestProgram(getCard);

    await program.parseAsync(['card', '1'], { from: 'user' });

    expect(getStdout()).toBe(
      [
        'A Feint Plan (1)',
        'Trap Card (effect) · Dragon',
        '',
        'A short effect description.',
        '',
      ].join('\n'),
    );
  });

  it('prints the card as JSON with --json', async () => {
    const card = makeCard({ id: 51124303, name: 'Nekroz Kaleidoscope' });
    const { getCard } = fakeGetCard(card);
    const { program, getStdout } = buildTestProgram(getCard);

    await program.parseAsync(['card', '51124303', '--json'], {
      from: 'user',
    });

    expect(JSON.parse(getStdout())).toEqual(card);
  });

  it('reports CardNotFoundError as a single stderr line, exit 1, and empty stdout', async () => {
    const getCard = fakeErroringGetCard(new CardNotFoundError('no such card'));
    const { program, getStdout, getStderr } = buildTestProgram(getCard);

    await expect(
      program.parseAsync(['card', 'no such card'], { from: 'user' }),
    ).rejects.toThrow();

    expect(getStdout()).toBe('');
    expect(getStderr()).toContain('Card not found: no such card');
  });
});
