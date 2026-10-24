import { describe, expect, it } from 'vitest';
import type {
  AskQuestion,
  AskQuestionInput,
  AskQuestionResult,
} from '../../../application/use-cases/ask-question.js';
import type { Card } from '../../../domain/card.js';
import { buildProgram } from '../program.js';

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

function fakeAskQuestion(result: AskQuestionResult): {
  askQuestion: AskQuestion;
  calls: AskQuestionInput[];
} {
  const calls: AskQuestionInput[] = [];
  const askQuestion = {
    execute: async (input: AskQuestionInput) => {
      calls.push(input);
      return result;
    },
  } as unknown as AskQuestion;

  return { askQuestion, calls };
}

function fakeErroringAskQuestion(error: Error): AskQuestion {
  return {
    execute: async () => {
      throw error;
    },
  } as unknown as AskQuestion;
}

function buildTestProgram(askQuestion: AskQuestion) {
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
    askQuestion,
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

describe('question command', () => {
  it('passes the positional text as the question, with default limit', async () => {
    const { askQuestion, calls } = fakeAskQuestion({
      question: 'dame las cartas',
      modelId: 'Xenova/multilingual-e5-small',
      cards: [],
    });
    const { program } = buildTestProgram(askQuestion);

    await program.parseAsync(['question', 'dame las cartas'], {
      from: 'user',
    });

    expect(calls[0]).toEqual({ question: 'dame las cartas', filters: {} });
  });

  it('passes --limit through', async () => {
    const { askQuestion, calls } = fakeAskQuestion({
      question: 'q',
      modelId: 'test-model',
      cards: [],
    });
    const { program } = buildTestProgram(askQuestion);

    await program.parseAsync(['question', 'q', '--limit', '5'], {
      from: 'user',
    });

    expect(calls[0]).toEqual({ question: 'q', limit: 5, filters: {} });
  });

  it('builds structured filters from the shared filter options', async () => {
    const { askQuestion, calls } = fakeAskQuestion({
      question: 'q',
      modelId: 'test-model',
      cards: [],
    });
    const { program } = buildTestProgram(askQuestion);

    await program.parseAsync(
      ['question', 'q', '--type', 'Spell Card', '--ban-tcg', 'Forbidden'],
      { from: 'user' },
    );

    expect(calls[0]).toEqual({
      question: 'q',
      filters: { type: ['Spell Card'], banTcg: 'Forbidden' },
    });
  });

  it('prints one numbered line per card with score, vector rank, and text rank', async () => {
    const card = makeCard({
      id: 96729612,
      name: 'Preparation of Rites',
      type: 'Spell Card',
      race: 'Ritual',
    });
    const { askQuestion } = fakeAskQuestion({
      question: 'q',
      modelId: 'test-model',
      cards: [{ card, score: 0.03125, vectorRank: 3, textRank: 1 }],
    });
    const { program, getStdout } = buildTestProgram(askQuestion);

    await program.parseAsync(['question', 'q'], { from: 'user' });

    expect(getStdout()).toBe(
      '1. 96729612  Preparation of Rites — Spell Card · Ritual  (score 0.0313, vector #3, text #1)\n',
    );
  });

  it('renders a null vector or text rank as a dash', async () => {
    const card = makeCard({ id: 1, name: 'Only Text Hit' });
    const { askQuestion } = fakeAskQuestion({
      question: 'q',
      modelId: 'test-model',
      cards: [{ card, score: 0.01639, vectorRank: null, textRank: 1 }],
    });
    const { program, getStdout } = buildTestProgram(askQuestion);

    await program.parseAsync(['question', 'q'], { from: 'user' });

    expect(getStdout()).toContain('vector #-, text #1');
  });

  it('prints "No cards match." when there are no results', async () => {
    const { askQuestion } = fakeAskQuestion({
      question: 'q',
      modelId: 'test-model',
      cards: [],
    });
    const { program, getStdout } = buildTestProgram(askQuestion);

    await program.parseAsync(['question', 'q'], { from: 'user' });

    expect(getStdout()).toBe('No cards match.\n');
  });

  it('prints the result as JSON with --json', async () => {
    const card = makeCard({ id: 1 });
    const result: AskQuestionResult = {
      question: 'q',
      modelId: 'test-model',
      cards: [{ card, score: 0.5, vectorRank: 1, textRank: null }],
    };
    const { askQuestion } = fakeAskQuestion(result);
    const { program, getStdout } = buildTestProgram(askQuestion);

    await program.parseAsync(['question', 'q', '--json'], { from: 'user' });

    expect(JSON.parse(getStdout())).toEqual(result);
  });

  it('reports an error from the use case as a single stderr line, exit 1, and empty stdout', async () => {
    const askQuestion = fakeErroringAskQuestion(
      new Error('No vector index. Run "yugi-cli index" first.'),
    );
    const { program, getStdout, getStderr } = buildTestProgram(askQuestion);

    await expect(
      program.parseAsync(['question', 'q'], { from: 'user' }),
    ).rejects.toThrow();
    expect(getStdout()).toBe('');
    expect(getStderr()).toContain('No vector index');
  });
});
