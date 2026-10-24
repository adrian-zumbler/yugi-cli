import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCatalogCard } from '../adapters/ygoprodeck/parse-catalog-card.js';
import type { Card } from './card.js';
import { buildDeckGraph } from './deck-graph.js';
import type { DeckCard, ResolvedDeck } from './deck-stats.js';

function makeCard(
  overrides: Partial<Card> & { id: number; name: string },
): Card {
  return {
    type: 'Effect Monster',
    frameType: 'effect',
    humanReadableType: 'Effect Monster',
    description: 'desc',
    race: 'Spellcaster',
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
    typeline: ['Spellcaster', 'Effect'],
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

const dc = (card: Card, copies = 1): DeckCard => ({ card, copies });
function deck(parts: Partial<ResolvedDeck>): ResolvedDeck {
  return { name: null, main: [], extra: [], side: [], ...parts };
}

describe('buildDeckGraph', () => {
  const searcher = makeCard({
    id: 1,
    name: 'Searcher',
    description:
      'When this card is Normal Summoned: You can add 1 "Target" monster from your Deck to your hand.',
  });
  const target = makeCard({ id: 2, name: 'Target', archetype: 'Target' });

  it('lists the pool in main/extra order with sections and links edges to their cards', () => {
    const graph = buildDeckGraph(
      deck({ main: [dc(searcher, 3), dc(target)] }),
      {
        includeSide: false,
      },
    );
    expect(graph.cards.map((c) => [c.id, c.section, c.copies])).toEqual([
      [1, 'main', 3],
      [2, 'main', 1],
    ]);
    const searches = graph.edges.filter((e) => e.kind === 'searches');
    expect(searches).toHaveLength(1);
    expect(searches[0]).toMatchObject({
      from: { id: 1, name: 'Searcher' },
      to: { id: 2, name: 'Target' },
    });
    expect(graph.cards[0]?.outgoing).toEqual(
      graph.edges.filter((e) => e.from.id === 1),
    );
    expect(graph.cards[1]?.incoming).toContainEqual(searches[0]);
    expect(graph.cards[0]?.incoming.map((e) => e.kind)).toEqual(['mentions']);
    expect(graph.report).toEqual({
      structuredSpecs: 1,
      broadSpecsSkipped: 0,
      unresolvedSpecs: 0,
    });
  });

  it('adds side cards only with includeSide and lists a card once', () => {
    const side = makeCard({ id: 3, name: 'Side Card' });
    const d = deck({ main: [dc(target)], side: [dc(target), dc(side)] });
    expect(
      buildDeckGraph(d, { includeSide: false }).cards.map((c) => c.id),
    ).toEqual([2]);
    expect(
      buildDeckGraph(d, { includeSide: true }).cards.map((c) => [
        c.id,
        c.section,
      ]),
    ).toEqual([
      [2, 'main'],
      [3, 'side'],
    ]);
  });

  it('builds material options with per-fragment candidates and an example', () => {
    const tuner = makeCard({
      id: 10,
      name: 'Tuner Three',
      level: 3,
      typeline: ['Fiend', 'Tuner', 'Effect'],
    });
    const six = makeCard({ id: 11, name: 'Six', level: 6 });
    const sevenTuner = makeCard({
      id: 12,
      name: 'Tuner Seven',
      level: 7,
      typeline: ['Fiend', 'Tuner', 'Effect'],
    });
    const synchro = makeCard({
      id: 20,
      name: 'Nine Synchro',
      type: 'Synchro Monster',
      frameType: 'synchro',
      level: 9,
      typeline: ['Spellcaster', 'Synchro', 'Effect'],
      description:
        '1 Tuner + 1 non-Tuner Spellcaster monster\nSome effect text.',
    });
    const graph = buildDeckGraph(
      deck({
        main: [dc(tuner), dc(six), dc(sevenTuner)],
        extra: [dc(synchro)],
      }),
      { includeSide: false },
    );
    expect(graph.materialOptions).toHaveLength(1);
    const option = graph.materialOptions[0];
    expect(option?.target).toEqual({ id: 20, name: 'Nine Synchro' });
    expect(option?.summonKind).toBe('synchro');
    expect(option?.level).toBe(9);
    expect(option?.fragments.map((f) => f.candidates.map((c) => c.id))).toEqual(
      [[10, 12], [11]],
    );
    expect(option?.fragments[1]).toMatchObject({
      min: 1,
      max: 1,
      nonTuner: true,
    });
    expect(option?.example?.map((c) => c.id)).toEqual([10, 11]);
  });

  it('analyzes the real Elfnote deck fixture', () => {
    const path = fileURLToPath(
      new URL(
        '../adapters/ygoprodeck/fixtures/deck-739740-cards.json',
        import.meta.url,
      ),
    );
    const byId = new Map(
      (JSON.parse(readFileSync(path, 'utf8')) as { data: unknown[] }).data
        .map((dto) => parseCatalogCard(dto))
        .map((card) => [card.id, card] as const),
    );
    const pick = (ids: number[]): DeckCard[] =>
      ids.map((id) => {
        const card = byId.get(id);
        if (!card) throw new Error(`fixture lacks ${id}`);
        return dc(card);
      });
    const graph = buildDeckGraph(
      deck({
        main: pick([
          13597785, 56651978, 59581480, 85976588, 12375297, 97556336, 90875418,
          36270527, 99753860, 62368221, 70488851, 10266279, 42141493, 84192580,
          27204311, 14558128, 59438930, 94145021, 64491754, 36709484, 37279096,
          25661743, 24224830, 24092792,
        ]),
        extra: pick([
          5559570, 42302563, 50954680, 73580471, 30983281, 37706769, 31114334,
          5914858, 66122213, 33158448, 8165596, 27184601, 31822037, 4063756,
          29301450,
        ]),
      }),
      { includeSide: false },
    );
    const card = (id: number) => graph.cards.find((c) => c.id === id);
    const targets = (id: number, kind: string) =>
      card(id)
        ?.outgoing.filter((e) => e.kind === kind)
        .map((e) => e.to.name);

    expect(targets(13597785, 'searches')).toEqual([
      'Junoldo the Shadespirit Power Patron',
      'Elfnote Power Patron',
      'Elfnote Regina',
      'Elfnote Tinia',
      'Elfnote Fortuna',
    ]);
    expect(targets(56651978, 'summons')).toEqual([
      'Junoldo the Shadespirit Power Patron',
      'Elfnote Power Patron',
      'Elfnote Lucina',
      'Elfnote Tinia',
      'Elfnote Fortuna',
    ]);
    expect(graph.edges).toHaveLength(149);
    expect(graph.report).toEqual({
      structuredSpecs: 39,
      broadSpecsSkipped: 0,
      unresolvedSpecs: 21,
    });

    const option = (id: number) =>
      graph.materialOptions.find((o) => o.target.id === id);
    const names = (refs: { name: string }[] | null | undefined) =>
      refs?.map((r) => r.name);

    const june = option(5559570);
    expect(names(june?.fragments[0]?.candidates)).toEqual([
      'Elfnote Power Patron',
      'Ash Blossom & Joyous Spring',
      'Ghost Ogre & Snow Rabbit',
      'The Executor of the Underworld - Pluto',
    ]);
    expect(june?.fragments[1]?.candidates).toHaveLength(28);
    expect(names(june?.fragments[1]?.candidates?.slice(0, 4))).toEqual([
      'Elfnote Lucina',
      'Elfnote Regina',
      'Elfnote Tinia',
      'Elfnote Fortuna',
    ]);
    // No main-deck pair reaches Level 10; the only sum is with an Extra Deck Synchro.
    expect(names(june?.example)).toEqual([
      'Elfnote Power Patron',
      'Assault Blackwing - Kusanagi the Gathering Storm',
    ]);

    expect(names(option(8165596)?.fragments[0]?.candidates)).toEqual([
      'Ars Magna the Finite and the Infinite',
      'Ars Magna the Division and the Union',
      'Ars Magna the Corruption and the Purification',
      'Crystal Wing Synchro Dragon',
      'Accel Synchro Stardust Dragon',
      'Artmage Diactorus',
    ]);
    expect(names(option(8165596)?.example)).toEqual([
      'Ars Magna the Finite and the Infinite',
      'Ars Magna the Division and the Union',
    ]);

    const artmage = option(27184601);
    expect(names(artmage?.fragments[0]?.candidates)).toEqual([
      'Medius the Pure',
    ]);
    expect(artmage?.fragments[1]?.candidates).toEqual([]);
    expect(artmage?.example).toBeNull();
  });
});
