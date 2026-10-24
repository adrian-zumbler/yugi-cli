import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCatalogCard } from '../../adapters/ygoprodeck/parse-catalog-card.js';
import type { Card } from '../../domain/card.js';
import type { DeckEntry, DeckList } from '../../domain/deck.js';
import { combinations } from '../../domain/deck-probabilities.js';
import type { CardRepository } from '../ports/card-repository.js';
import {
  AnalyzeDeck,
  CardNotFoundError,
  CatalogEmptyError,
  InvalidSearchQueryError,
} from './analyze-deck.js';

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
    attribute: 'DARK',
    level: 4,
    atk: null,
    def: null,
    linkValue: null,
    linkMarkers: [],
    pendulumScale: null,
    pendulumDescription: null,
    monsterDescription: null,
    typeline: ['Dragon', 'Effect'],
    formats: [],
    banlist: { tcg: null, ocg: null, goat: null },
    konamiId: null,
    tcgDate: null,
    ocgDate: null,
    hasEffect: true,
    mdRarity: null,
    staple: false,
    imageUrl: null,
    ygoprodeckUrl: 'https://ygoprodeck.com/card',
    alternateIds: [],
    ...overrides,
  };
}

function fakeRepository(cards: Card[]): CardRepository {
  return {
    getStoredVersion: async () => null,
    replaceAll: async () => {},
    countCards: async () => cards.length,
    search: async () => ({ cards: [], total: 0 }),
    findById: async (id) =>
      cards.find((c) => c.id === id) ??
      cards.find((c) => c.alternateIds.includes(id)) ??
      null,
    findByName: async (name) =>
      cards.find((c) => c.name.toLowerCase() === name.toLowerCase()) ?? null,
    listAll: async () => cards,
  } as CardRepository;
}

const dragon = makeCard({ id: 1, name: 'Blue Dragon' });
const synchro = makeCard({
  id: 2,
  name: 'Big Synchro',
  type: 'Synchro Monster',
  frameType: 'synchro',
  typeline: ['Dragon', 'Synchro', 'Effect'],
});
const repo = fakeRepository([dragon, synchro]);

function list(parts: Partial<DeckList>): DeckList {
  return { name: null, main: [], extra: [], side: [], ...parts };
}
const entry = (ref: DeckEntry['ref'], copies = 1): DeckEntry => ({
  ref,
  copies,
});

describe('AnalyzeDeck', () => {
  it('resolves entries by id and by name', async () => {
    const result = await new AnalyzeDeck({ repository: repo }).execute({
      deck: list({
        name: 'Test',
        main: [entry({ id: 1 }, 2)],
        side: [entry({ name: 'big synchro' })],
      }),
    });
    expect(result.deck.name).toBe('Test');
    expect(result.deck.main).toEqual([{ card: dragon, copies: 2 }]);
    expect(result.deck.side).toEqual([{ card: synchro, copies: 1 }]);
    expect(result.format).toBe('tcg');
    expect(result.includeSide).toBe(false);
  });

  it('resolves an alternate-art id to the primary card and merges copies', async () => {
    const ash = makeCard({ id: 100, name: 'Ash', alternateIds: [101] });
    const result = await new AnalyzeDeck({
      repository: fakeRepository([ash]),
    }).execute({
      deck: list({ main: [entry({ id: 101 }, 2), entry({ id: 100 })] }),
    });

    expect(result.deck.main).toEqual([{ card: ash, copies: 3 }]);
  });

  it('throws CardNotFoundError on a miss', async () => {
    const analyze = new AnalyzeDeck({ repository: repo });
    await expect(
      analyze.execute({ deck: list({ main: [entry({ id: 999 })] }) }),
    ).rejects.toThrow(CardNotFoundError);
    await expect(
      analyze.execute({ deck: list({ main: [entry({ name: 'Nope' })] }) }),
    ).rejects.toThrow('Nope');
  });

  it('throws CatalogEmptyError when the catalog is empty', async () => {
    await expect(
      new AnalyzeDeck({ repository: fakeRepository([]) }).execute({
        deck: list({ main: [entry({ id: 1 })] }),
      }),
    ).rejects.toThrow(CatalogEmptyError);
  });

  it('rejects an invalid format', async () => {
    await expect(
      new AnalyzeDeck({ repository: repo }).execute({
        deck: list({ main: [entry({ id: 1 })] }),
        format: 'goat' as never,
      }),
    ).rejects.toThrow(InvalidSearchQueryError);
  });

  it('keeps includeSide and format from the input', async () => {
    const result = await new AnalyzeDeck({ repository: repo }).execute({
      deck: list({ main: [entry({ id: 1 })] }),
      format: 'ocg',
      includeSide: true,
    });
    expect(result.format).toBe('ocg');
    expect(result.includeSide).toBe(true);
  });

  it('moves Extra Deck cards found in main to extra, merging copies', async () => {
    const result = await new AnalyzeDeck({ repository: repo }).execute({
      deck: list({
        main: [entry({ id: 1 }), entry({ id: 2 })],
        extra: [entry({ id: 2 })],
      }),
    });
    expect(result.deck.main).toEqual([{ card: dragon, copies: 1 }]);
    expect(result.deck.extra).toEqual([{ card: synchro, copies: 2 }]);
  });

  it('merges the same card given by id and by name within a section', async () => {
    const result = await new AnalyzeDeck({ repository: repo }).execute({
      deck: list({
        main: [entry({ id: 1 }, 2), entry({ name: 'Blue Dragon' })],
      }),
    });
    expect(result.deck.main).toEqual([{ card: dragon, copies: 3 }]);
  });

  it('adds side cards to the graph only with includeSide', async () => {
    const deck = list({
      main: [entry({ id: 1 })],
      side: [entry({ id: 2 })],
    });
    const useCase = new AnalyzeDeck({ repository: repo });
    const without = await useCase.execute({ deck });
    expect(without.graph.cards.map((c) => c.id)).toEqual([1]);
    const withSide = await useCase.execute({ deck, includeSide: true });
    expect(withSide.graph.cards.map((c) => [c.id, c.section])).toEqual([
      [1, 'main'],
      [2, 'side'],
    ]);
  });

  it('applies tag overrides and counts bricks', async () => {
    const result = await new AnalyzeDeck({ repository: repo }).execute({
      deck: list({ main: [entry({ id: 1 }, 3)] }),
      tags: { 'blue dragon': 'brick' },
    });
    expect(result.roles.assignments).toMatchObject([
      { role: 'brick', source: 'tag', copies: 3 },
    ]);
    expect(result.probabilities.bricks).toBe(3);
    expect(result.probabilities.deckSize).toBe(3);
  });

  it('rejects an invalid tag role or an unknown tag key', async () => {
    const analyze = new AnalyzeDeck({ repository: repo });
    const deck = list({ main: [entry({ id: 1 })] });
    await expect(
      analyze.execute({ deck, tags: { '1': 'wizard' as never } }),
    ).rejects.toThrow(/wizard/);
    await expect(
      analyze.execute({ deck, tags: { Nope: 'brick' } }),
    ).rejects.toThrow(/Nope/);
    await expect(
      analyze.execute({ deck, tags: { Nope: 'brick' } }),
    ).rejects.toThrow(InvalidSearchQueryError);
  });

  it('analyzes the real Elfnote deck fixture', async () => {
    const path = fileURLToPath(
      new URL(
        '../../adapters/ygoprodeck/fixtures/deck-739740-cards.json',
        import.meta.url,
      ),
    );
    const cards = (
      JSON.parse(readFileSync(path, 'utf8')) as { data: unknown[] }
    ).data.map((dto) => parseCatalogCard(dto));
    const e = (pairs: [number, number][]): DeckEntry[] =>
      pairs.map(([id, copies]) => entry({ id }, copies));
    const deck = list({
      main: e([
        [13597785, 3],
        [56651978, 3],
        [59581480, 1],
        [85976588, 1],
        [12375297, 3],
        [97556336, 2],
        [90875418, 1],
        [36270527, 2],
        [99753860, 1],
        [62368221, 1],
        [70488851, 2],
        [10266279, 1],
        [42141493, 3],
        [84192580, 3],
        [27204311, 2],
        [14558128, 3],
        [59438930, 2],
        [94145021, 2],
        [64491754, 1],
        [36709484, 1],
        [37279096, 1],
        [25661743, 1],
        [24224830, 1],
        [24092792, 1],
      ]),
      extra: e(
        [
          5559570, 42302563, 50954680, 73580471, 30983281, 37706769, 31114334,
          5914858, 66122213, 33158448, 8165596, 27184601, 31822037, 4063756,
          29301450,
        ].map((id) => [id, 1] as [number, number]),
      ),
      side: e([
        [49036338, 1],
        [38814750, 1],
        [74203495, 2],
        [24203749, 1],
        [87126721, 2],
        [25311006, 1],
        [14883228, 2],
        [84749824, 2],
        [78114463, 1],
        [41420027, 1],
        [90728287, 1],
      ]),
    });
    const { stats, roles, probabilities } = await new AnalyzeDeck({
      repository: fakeRepository(cards),
    }).execute({ deck });
    expect(stats.counts).toEqual({
      main: { copies: 42, unique: 24 },
      extra: { copies: 15, unique: 15 },
      side: { copies: 15, unique: 11 },
    });
    expect(stats.main.monsters + stats.main.spells + stats.main.traps).toBe(42);
    expect(stats.extra.byFrame.synchro).toBe(10);
    // The deck is an OCG-era list: judged against the TCG banlist it breaks it.
    expect(stats.violations.map((v) => [v.kind, v.section, v.cardId])).toEqual([
      ['forbidden', 'main', 24224830],
      ['forbidden', 'main', 59581480],
      ['copies_over_limit', 'main', 94145021],
      ['forbidden', 'extra', 33158448],
      ['forbidden', 'extra', 50954680],
      ['forbidden', 'side', 25311006],
    ]);
    const roleOf = (id: number) =>
      roles.assignments.find((a) => a.card.id === id);
    const handTraps = roles.assignments
      .filter((a) => a.role === 'hand_trap')
      .map((a) => [a.card.id, a.copies]);
    expect(handTraps).toEqual([
      [42141493, 3],
      [84192580, 3],
      [27204311, 2],
      [14558128, 3],
      [59438930, 2],
      [94145021, 2],
    ]);
    expect(roles.counts.hand_trap).toBe(15);
    for (const id of [13597785, 56651978, 12375297]) {
      expect(roleOf(id)?.role).toBe('starter');
    }
    // Known parser gap: "add to your hand, or Special Summon, 1 ..." yields no
    // searches/summons edge, so Medius the Pure falls back to extender.
    expect(roleOf(97556336)?.role).toBe('extender');
    expect(probabilities.deckSize).toBe(42);
    expect(probabilities.hands.map((h) => h.handSize)).toEqual([5, 6]);
    expect(probabilities.hands[0]?.atLeastOneHandTrap).toBeCloseTo(
      1 - Number(combinations(27, 5)) / Number(combinations(42, 5)),
      4,
    );
  });
});
