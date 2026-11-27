import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCatalogCard } from '../../adapters/ygoprodeck/parse-catalog-card.js';
import type { Card } from '../../domain/card.js';
import { type CardEdge, extractEdges } from '../../domain/card-edges.js';
import { CatalogVersion } from '../../domain/catalog-version.js';
import type { CardGraphStore, GraphStatus } from '../ports/card-graph-store.js';
import type { CardRepository } from '../ports/card-repository.js';
import { encodeCatalogVersion } from './build-card-graph.js';
import {
  type CardPath,
  FindPaths,
  type FindPathsResult,
  GraphMissingError,
  GraphStaleError,
} from './find-paths.js';
import { CardNotFoundError } from './get-card.js';
import { CatalogEmptyError, InvalidSearchQueryError } from './search-cards.js';

function loadFixture(file: string): Card[] {
  const path = fileURLToPath(
    new URL(`../../adapters/ygoprodeck/fixtures/${file}`, import.meta.url),
  );
  return (
    JSON.parse(readFileSync(path, 'utf8')) as { data: unknown[] }
  ).data.map((dto) => parseCatalogCard(dto));
}

const fixtureCards: Card[] = [
  ...loadFixture('outgoing-effects-sample.json'),
  ...loadFixture('synchro-material-sample.json'),
];

function fixtureCard(name: string): Card {
  const card = fixtureCards.find((c) => c.name === name);
  if (!card) {
    throw new Error(`Fixture card not found: ${name}`);
  }
  return card;
}

const VERSION = new CatalogVersion('1.0', '2026-01-01T00:00:00Z');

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

function edge(
  srcId: number,
  dstId: number,
  overrides: Partial<CardEdge> = {},
): CardEdge {
  return {
    srcId,
    dstId,
    kind: 'searches',
    evidence: `evidence ${srcId}->${dstId}`,
    confidence: 0.9,
    ...overrides,
  };
}

function fakeRepository(cards: Card[]): CardRepository {
  return {
    getStoredVersion: async () => VERSION,
    replaceAll: async () => {},
    countCards: async () => cards.length,
    search: async (query) => {
      const found = cards.filter((c) => query.ids?.includes(c.id) ?? true);
      return { total: found.length, cards: found };
    },
    findById: async (id) => cards.find((c) => c.id === id) ?? null,
    findByName: async (name) =>
      cards.find((c) => c.name.toLowerCase() === name.toLowerCase()) ?? null,
    listAll: async () => cards,
  };
}

function fakeGraphStore(
  edges: CardEdge[],
  status: GraphStatus | null = {
    catalogVersion: encodeCatalogVersion(VERSION),
    extractorVersion: 1,
    edgeCount: edges.length,
  },
): CardGraphStore {
  return {
    replaceAll: async () => {},
    getStatus: async () => status,
    outgoing: async (ids) => edges.filter((e) => ids.includes(e.srcId)),
    incoming: async (ids) => edges.filter((e) => ids.includes(e.dstId)),
  };
}

describe('FindPaths', () => {
  const a = makeCard({ id: 1, name: 'Card A' });
  const b = makeCard({ id: 2, name: 'Card B' });
  const c = makeCard({ id: 3, name: 'Card C' });

  it('returns a one-step path over a stored edge, resolving cards by name', async () => {
    const useCase = new FindPaths({
      repository: fakeRepository([a, b]),
      graphStore: fakeGraphStore([edge(1, 2)]),
    });

    const result = await useCase.execute({
      from: { name: 'card a' },
      to: { name: 'Card B' },
    });

    expect(result.from).toEqual(a);
    expect(result.to).toEqual(b);
    expect(result.truncated).toBe(false);
    expect(result.paths).toHaveLength(1);
    expect(result.paths[0]?.score).toBeCloseTo(0.9);
    expect(result.paths[0]?.steps).toEqual([
      {
        from: { id: 1, name: 'Card A' },
        to: { id: 2, name: 'Card B' },
        kind: 'searches',
        confidence: 0.9,
        evidence: 'evidence 1->2',
      },
    ]);
  });

  it('chains stored edges into a multi-step path scored by the product of confidences', async () => {
    const useCase = new FindPaths({
      repository: fakeRepository([a, b, c]),
      graphStore: fakeGraphStore([
        edge(1, 2, { confidence: 0.9 }),
        edge(2, 3, { kind: 'summons', confidence: 0.7 }),
      ]),
    });

    const result = await useCase.execute({
      from: { id: 1 },
      to: { id: 3 },
    });

    expect(result.paths).toHaveLength(1);
    expect(result.paths[0]?.score).toBeCloseTo(0.63);
    expect(
      result.paths[0]?.steps.map((s) => [s.from.id, s.to.id, s.kind]),
    ).toEqual([
      [1, 2, 'searches'],
      [2, 3, 'summons'],
    ]);
  });

  it('never repeats a card within a path', async () => {
    const useCase = new FindPaths({
      repository: fakeRepository([a, b, c]),
      graphStore: fakeGraphStore([edge(1, 2), edge(2, 1), edge(2, 3)]),
    });

    const result = await useCase.execute({ from: { id: 1 }, to: { id: 3 } });

    expect(result.paths).toHaveLength(1);
    expect(result.paths[0]?.steps).toHaveLength(2);
  });

  it('drops edges below minConfidence (default 0.5) and honors a lowered floor', async () => {
    const useCase = new FindPaths({
      repository: fakeRepository([a, b]),
      graphStore: fakeGraphStore([
        edge(1, 2, { kind: 'mentions', confidence: 0.3 }),
      ]),
    });
    const query = { from: { id: 1 }, to: { id: 2 } };

    expect((await useCase.execute(query)).paths).toHaveLength(0);
    expect(
      (await useCase.execute({ ...query, minConfidence: 0.3 })).paths,
    ).toHaveLength(1);
  });

  it('only searches up to maxSteps edges', async () => {
    const useCase = new FindPaths({
      repository: fakeRepository([a, b, c]),
      graphStore: fakeGraphStore([edge(1, 2), edge(2, 3)]),
    });
    const query = { from: { id: 1 }, to: { id: 3 } };

    expect(
      (await useCase.execute({ ...query, maxSteps: 1 })).paths,
    ).toHaveLength(0);
    expect(
      (await useCase.execute({ ...query, maxSteps: 2 })).paths,
    ).toHaveLength(1);
  });

  it('ranks by score, then fewer steps, then ids, and returns at most limit paths', async () => {
    const d = makeCard({ id: 4, name: 'Card D' });
    const e = makeCard({ id: 5, name: 'Card E' });
    const useCase = new FindPaths({
      repository: fakeRepository([a, b, c, d, e]),
      graphStore: fakeGraphStore([
        edge(1, 2, { confidence: 1 }),
        edge(2, 3, { confidence: 0.5 }),
        edge(1, 5, { confidence: 1 }),
        edge(5, 3, { confidence: 0.5 }),
        edge(1, 3, { confidence: 0.5 }),
        edge(1, 4, { confidence: 0.8 }),
        edge(4, 3, { confidence: 1 }),
      ]),
    });
    const query = { from: { id: 1 }, to: { id: 3 } };

    const result = await useCase.execute({ ...query, limit: 3 });

    expect(
      result.paths.map((p) => p.steps.map((s) => s.to.id).join('>')),
    ).toEqual(['4>3', '3', '2>3']);
    const all = await useCase.execute(query);
    expect(all.paths.map((p) => p.steps.map((s) => s.to.id).join('>'))).toEqual(
      ['4>3', '3', '2>3', '5>3'],
    );
  });

  it('throws CardNotFoundError when an endpoint does not exist', async () => {
    const useCase = new FindPaths({
      repository: fakeRepository([a]),
      graphStore: fakeGraphStore([]),
    });

    await expect(
      useCase.execute({ from: { id: 1 }, to: { name: 'Nope' } }),
    ).rejects.toBeInstanceOf(CardNotFoundError);
    await expect(
      useCase.execute({ from: { id: 99 }, to: { id: 1 } }),
    ).rejects.toBeInstanceOf(CardNotFoundError);
  });

  it('throws CatalogEmptyError when the catalog was never synced', async () => {
    const useCase = new FindPaths({
      repository: fakeRepository([]),
      graphStore: fakeGraphStore([]),
    });

    await expect(
      useCase.execute({ from: { id: 1 }, to: { id: 2 } }),
    ).rejects.toBeInstanceOf(CatalogEmptyError);
  });

  it('throws GraphMissingError when no graph was built', async () => {
    const useCase = new FindPaths({
      repository: fakeRepository([a, b]),
      graphStore: fakeGraphStore([], null),
    });

    await expect(
      useCase.execute({ from: { id: 1 }, to: { id: 2 } }),
    ).rejects.toBeInstanceOf(GraphMissingError);
  });

  it('throws GraphStaleError when the graph was built for another catalog version', async () => {
    const useCase = new FindPaths({
      repository: fakeRepository([a, b]),
      graphStore: fakeGraphStore([], {
        catalogVersion: encodeCatalogVersion(
          new CatalogVersion('0.9', '2025-01-01T00:00:00Z'),
        ),
        extractorVersion: 1,
        edgeCount: 0,
      }),
    });

    await expect(
      useCase.execute({ from: { id: 1 }, to: { id: 2 } }),
    ).rejects.toBeInstanceOf(GraphStaleError);
  });

  it.each([
    [
      'both id and name for from',
      { from: { id: 1, name: 'Card A' }, to: { id: 2 } },
    ],
    ['neither id nor name for to', { from: { id: 1 }, to: {} }],
    ['maxSteps 0', { from: { id: 1 }, to: { id: 2 }, maxSteps: 0 }],
    ['maxSteps 7', { from: { id: 1 }, to: { id: 2 }, maxSteps: 7 }],
    ['non-integer maxSteps', { from: { id: 1 }, to: { id: 2 }, maxSteps: 1.5 }],
    [
      'minConfidence -0.1',
      { from: { id: 1 }, to: { id: 2 }, minConfidence: -0.1 },
    ],
    [
      'minConfidence 1.1',
      { from: { id: 1 }, to: { id: 2 }, minConfidence: 1.1 },
    ],
    ['limit 0', { from: { id: 1 }, to: { id: 2 }, limit: 0 }],
    ['limit 51', { from: { id: 1 }, to: { id: 2 }, limit: 51 }],
  ])('rejects invalid input: %s', async (_label, input) => {
    const useCase = new FindPaths({
      repository: fakeRepository([a, b]),
      graphStore: fakeGraphStore([]),
    });

    await expect(useCase.execute(input)).rejects.toBeInstanceOf(
      InvalidSearchQueryError,
    );
  });

  it("adds no generic final step when the path holds fewer monsters than the target's full material line needs (Magician's Rod alone no longer reaches Cyberse Contract Witch)", async () => {
    const rod = fixtureCard("Magician's Rod");
    const witch = fixtureCard('Cyberse Contract Witch');
    const useCase = new FindPaths({
      repository: fakeRepository(fixtureCards),
      graphStore: fakeGraphStore([]),
    });

    const result = await useCase.execute({
      from: { id: rod.id },
      to: { id: witch.id },
    });

    expect(result.paths).toEqual([]);
  });

  it('adds a query-time generic final step naming the materials once the board covers the target full material line', async () => {
    const rod = fixtureCard("Magician's Rod");
    const magician = fixtureCard('Dark Magician');
    const witch = fixtureCard('Cyberse Contract Witch');
    const useCase = new FindPaths({
      repository: fakeRepository(fixtureCards),
      graphStore: fakeGraphStore([
        edge(rod.id, magician.id, { kind: 'summons', confidence: 0.9 }),
      ]),
    });

    const result = await useCase.execute({
      from: { id: rod.id },
      to: { id: witch.id },
    });

    expect(result.paths).toHaveLength(1);
    expect(result.paths[0]?.score).toBeCloseTo(0.45);
    expect(result.paths[0]?.steps.at(-1)).toEqual({
      from: { id: magician.id, name: magician.name },
      to: { id: witch.id, name: witch.name },
      kind: 'generic',
      confidence: 0.5,
      evidence: '2 monsters with the same Type',
      materials: [
        { id: rod.id, name: rod.name },
        { id: magician.id, name: magician.name },
      ],
    });
  });

  it('keeps one final step per path when both a stored edge and a generic match reach the target (a two-monster board now backs the generic match)', async () => {
    const rod = fixtureCard("Magician's Rod");
    const magician = fixtureCard('Dark Magician');
    const witch = fixtureCard('Cyberse Contract Witch');
    const useCase = new FindPaths({
      repository: fakeRepository(fixtureCards),
      graphStore: fakeGraphStore([
        edge(rod.id, magician.id, { kind: 'summons', confidence: 0.9 }),
        edge(magician.id, witch.id, { kind: 'summons', confidence: 0.9 }),
      ]),
    });

    const result = await useCase.execute({
      from: { id: rod.id },
      to: { id: witch.id },
    });

    expect(result.paths).toHaveLength(1);
    expect(result.paths[0]?.steps.at(-1)?.kind).toBe('summons');
    expect(result.paths[0]?.steps.at(-1)?.materials).toBeUndefined();
    expect(result.paths[0]?.score).toBeCloseTo(0.81);
  });

  it('does not treat a Spell as satisfying a monster-material requirement of the target', async () => {
    const spoils = fixtureCard('Deception of the Sinful Spoils');
    const witch = fixtureCard('Cyberse Contract Witch');
    const useCase = new FindPaths({
      repository: fakeRepository(fixtureCards),
      graphStore: fakeGraphStore([]),
    });

    const result = await useCase.execute({
      from: { id: spoils.id },
      to: { id: witch.id },
    });

    expect(result.paths).toEqual([]);
  });

  it('drops a generic step whose confidence is below minConfidence', async () => {
    const rod = fixtureCard("Magician's Rod");
    const magician = fixtureCard('Dark Magician');
    const witch = fixtureCard('Cyberse Contract Witch');
    const useCase = new FindPaths({
      repository: fakeRepository(fixtureCards),
      graphStore: fakeGraphStore([
        edge(rod.id, magician.id, { kind: 'summons', confidence: 0.9 }),
      ]),
    });

    const result = await useCase.execute({
      from: { id: rod.id },
      to: { id: witch.id },
      minConfidence: 0.6,
    });

    expect(result.paths).toEqual([]);
  });

  describe('Fusion/Synchro/Xyz/Link Summon effects consume board materials', () => {
    const fusionSentence =
      'You can banish this card from your GY; Fusion Summon 1 "Fiendsmith" Fusion Monster from your Extra Deck, using monsters from your hand or field.';
    const tract = makeCard({
      id: 10,
      name: "Fiendsmith's Tract",
      type: 'Spell Card',
      frameType: 'spell',
      race: 'Normal',
    });
    const lightFiend = (id: number, name: string) =>
      makeCard({
        id,
        name,
        race: 'Fiend',
        attribute: 'LIGHT',
        level: 4,
        typeline: ['Fiend', 'Effect'],
      });
    const engraver = lightFiend(11, 'Fiendsmith Engraver');
    const crimsonTears = lightFiend(12, 'Lacrima the Crimson Tears');
    const lacrima = makeCard({
      id: 13,
      name: "Fiendsmith's Lacrima",
      type: 'Fusion Monster',
      frameType: 'fusion',
      race: 'Fiend',
      attribute: 'LIGHT',
      level: 6,
      typeline: ['Fiend', 'Fusion', 'Effect'],
      description:
        '2 LIGHT Fiend monsters\nMonsters your opponent controls lose 600 ATK.',
    });
    const requiem = makeCard({
      id: 14,
      name: "Fiendsmith's Requiem",
      type: 'Link Monster',
      frameType: 'link',
      race: 'Fiend',
      attribute: 'LIGHT',
      typeline: ['Fiend', 'Link', 'Effect'],
      description: '1 LIGHT Fiend monster\nYou can Tribute this card.',
    });
    const cards = [tract, engraver, crimsonTears, lacrima, requiem];
    const fusionEdge = (srcId: number) =>
      edge(srcId, lacrima.id, {
        kind: 'summons',
        evidence: fusionSentence,
        confidence: 0.9,
      });

    it('never closes a path with a Fusion Summon whose materials are not on the board', async () => {
      const useCase = new FindPaths({
        repository: fakeRepository(cards),
        graphStore: fakeGraphStore([fusionEdge(tract.id)]),
      });

      const result = await useCase.execute({
        from: { id: tract.id },
        to: { id: lacrima.id },
      });

      expect(result.paths).toEqual([]);
    });

    it('never expands a Fusion Summon whose materials are not on the board', async () => {
      const useCase = new FindPaths({
        repository: fakeRepository(cards),
        graphStore: fakeGraphStore([fusionEdge(tract.id)]),
      });

      const result = await useCase.execute({
        from: { id: tract.id },
        to: { id: requiem.id },
      });

      expect(result.paths).toEqual([]);
    });

    it('uses a Fusion Summon once the board covers the material line, naming and consuming the materials', async () => {
      const useCase = new FindPaths({
        repository: fakeRepository(cards),
        graphStore: fakeGraphStore([
          edge(engraver.id, crimsonTears.id, {
            kind: 'summons',
            confidence: 0.9,
          }),
          fusionEdge(crimsonTears.id),
        ]),
      });

      const result = await useCase.execute({
        from: { id: engraver.id },
        to: { id: lacrima.id },
      });

      expect(result.paths).toHaveLength(1);
      expect(result.paths[0]?.steps.at(-1)).toEqual({
        from: { id: crimsonTears.id, name: crimsonTears.name },
        to: { id: lacrima.id, name: lacrima.name },
        kind: 'summons',
        confidence: 0.9,
        evidence: fusionSentence,
        materials: [
          { id: engraver.id, name: engraver.name },
          { id: crimsonTears.id, name: crimsonTears.name },
        ],
      });
    });
  });

  it('finds the Diabellstar to Cyberse Contract Witch golden lines over the extracted fixture graph', async () => {
    const edges = extractEdges(fixtureCards).edges;
    const useCase = new FindPaths({
      repository: fakeRepository(fixtureCards),
      graphStore: fakeGraphStore(edges),
    });

    const result = await useCase.execute({
      from: { name: 'Diabellstar the Black Witch' },
      to: { name: 'Cyberse Contract Witch' },
      maxSteps: 5,
      limit: 50,
    });

    const lines = result.paths.map((p) => [
      p.steps.map((s) => s.to.name).join(' > '),
      p.steps.map((s) => s.kind).join(','),
      Number(p.score.toFixed(3)),
    ]);
    expect(lines).toContainEqual([
      "Dark Magician of Destruction > Magician's Rod > Cyberse Contract Witch",
      'material_for,searches,generic',
      0.315,
    ]);
    expect(lines).toContainEqual([
      "Dark Magician of Destruction > Magician's Rod > Dark Magical Curtain > Dark Magician > Cyberse Contract Witch",
      'material_for,searches,searches,summons,generic',
      0.198,
    ]);
  });

  describe('Extra Deck materials against the path board', () => {
    const ecclesiaLine = async (
      via: { name: string }[] = [],
    ): Promise<FindPathsResult> =>
      new FindPaths({
        repository: fakeRepository(fixtureCards),
        graphStore: fakeGraphStore(extractEdges(fixtureCards).edges),
      }).execute({
        from: { name: 'Dark Magician of Destruction' },
        to: { name: 'Ecclesia and the Dark Dragon' },
        ...(via.length > 0 ? { via } : {}),
        maxSteps: 4,
        limit: 50,
      });
    const names = (path: CardPath) =>
      path.steps.map((s) => s.to.name).join('>');
    const rodCurtainSvartalf =
      "Magician's Rod>Dark Magical Curtain>Svartalf of the Nordic Alfar>Ecclesia and the Dark Dragon";

    it('finds the Rod, Curtain, Svartalf line into Ecclesia without waypoints and names the materials it uses', async () => {
      const result = await ecclesiaLine();

      const line = result.paths.find((p) => names(p) === rodCurtainSvartalf);
      const final = line?.steps.at(-1);
      expect(final?.kind).toBe('generic');
      expect(final?.evidence).toBe('1 Tuner + 1+ non-Tuners');
      expect(final?.materials?.map((m) => m.name).sort()).toEqual([
        "Magician's Rod",
        'Svartalf of the Nordic Alfar',
      ]);
    });

    it('still finds the line when a hub fans out past the beam at the last level, since a partial that can only close is checked on arrival', async () => {
      const dmod = fixtureCard('Dark Magician of Destruction');
      const hub = makeCard({ id: 899_998, name: 'Hub' });
      const relay = makeCard({ id: 899_999, name: 'Relay' });
      const fillers = Array.from({ length: 300 }, (_, i) =>
        makeCard({ id: 900_000 + i, name: `Filler ${i}` }),
      );
      const cards = [...fixtureCards, hub, relay, ...fillers];
      const edges = [
        ...extractEdges(fixtureCards).edges,
        edge(dmod.id, hub.id, { kind: 'summons', confidence: 1 }),
        edge(hub.id, relay.id, { kind: 'summons', confidence: 1 }),
        ...fillers.map((f) =>
          edge(relay.id, f.id, { kind: 'summons', confidence: 1 }),
        ),
      ];

      const result = await new FindPaths({
        repository: fakeRepository(cards),
        graphStore: fakeGraphStore(edges),
        beamWidth: 100,
      }).execute({
        from: { name: 'Dark Magician of Destruction' },
        to: { name: 'Ecclesia and the Dark Dragon' },
        maxSteps: 4,
        limit: 50,
      });

      const line = result.paths.find((p) => names(p) === rodCurtainSvartalf);
      expect(
        line?.steps
          .at(-1)
          ?.materials?.map((m) => m.name)
          .sort(),
      ).toEqual(["Magician's Rod", 'Svartalf of the Nordic Alfar']);
    });

    it('does not expand a partial whose board cannot supply the missing materials in the steps left (not counted as explored)', async () => {
      const curtain = fixtureCard('Dark Magical Curtain');
      const first = makeCard({ id: 910_001, name: 'Spell One' });
      const second = makeCard({ id: 910_002, name: 'Spell Two' });
      const result = await new FindPaths({
        repository: fakeRepository([...fixtureCards, first, second]),
        graphStore: fakeGraphStore([
          edge(curtain.id, first.id, { kind: 'summons', confidence: 1 }),
          edge(first.id, second.id, { kind: 'summons', confidence: 1 }),
        ]),
      }).execute({
        from: { name: 'Dark Magical Curtain' },
        to: { name: 'Ecclesia and the Dark Dragon' },
        maxSteps: 3,
      });

      expect(result.explored).toBe(0);
      expect(result.paths).toEqual([]);
    });

    it('keeps the board across waypoint segments (Rod and Curtain as waypoints)', async () => {
      const result = await ecclesiaLine([
        { name: "Magician's Rod" },
        { name: 'Dark Magical Curtain' },
      ]);

      const line = result.paths.find((p) => names(p) === rodCurtainSvartalf);
      expect(
        line?.steps
          .at(-1)
          ?.materials?.map((m) => m.name)
          .sort(),
      ).toEqual(["Magician's Rod", 'Svartalf of the Nordic Alfar']);
      expect(
        result.paths.every((p) =>
          ["Magician's Rod", 'Dark Magical Curtain'].every((w) =>
            p.steps.some((s) => s.to.name === w),
          ),
        ),
      ).toBe(true);
    });

    it('yields no path when the Tuner on the board has no Level-compatible non-Tuner (Dark Magician 7 + Svartalf 5 is not 8)', async () => {
      const magician = fixtureCard('Dark Magician');
      const svartalf = fixtureCard('Svartalf of the Nordic Alfar');
      const ecclesia = fixtureCard('Ecclesia and the Dark Dragon');

      const result = await new FindPaths({
        repository: fakeRepository(fixtureCards),
        graphStore: fakeGraphStore([
          edge(magician.id, svartalf.id, { kind: 'summons', confidence: 0.9 }),
        ]),
      }).execute({ from: { id: magician.id }, to: { id: ecclesia.id } });

      expect(result.paths).toEqual([]);
    });

    it('never lets a Spell on the path stand in for the non-Tuner material', async () => {
      const svartalf = fixtureCard('Svartalf of the Nordic Alfar');
      const curtain = fixtureCard('Dark Magical Curtain');
      const ecclesia = fixtureCard('Ecclesia and the Dark Dragon');

      const result = await new FindPaths({
        repository: fakeRepository(fixtureCards),
        graphStore: fakeGraphStore([
          edge(svartalf.id, curtain.id, { kind: 'searches', confidence: 0.9 }),
        ]),
      }).execute({ from: { id: svartalf.id }, to: { id: ecclesia.id } });

      expect(result.paths).toEqual([]);
    });

    it('does not spend the Normal Summon twice: a second Level 4 or lower search stays in hand', async () => {
      const rod = fixtureCard("Magician's Rod");
      const svartalf = fixtureCard('Svartalf of the Nordic Alfar');
      const ecclesia = fixtureCard('Ecclesia and the Dark Dragon');
      const tuner = { ...svartalf, id: 99, name: 'Searched Tuner', level: 5 };

      const result = await new FindPaths({
        repository: fakeRepository([...fixtureCards, tuner]),
        graphStore: fakeGraphStore([
          edge(rod.id, 99, { kind: 'searches', confidence: 0.9 }),
        ]),
      }).execute({ from: { id: rod.id }, to: { id: ecclesia.id } });

      // Level 5 searched monsters are never Normal Summoned, so the board is
      // still only the Rod.
      expect(result.paths).toEqual([]);
    });

    it('names two Spellcasters as materials on the Diabellstar to Cyberse Contract Witch golden lines', async () => {
      const result = await new FindPaths({
        repository: fakeRepository(fixtureCards),
        graphStore: fakeGraphStore(extractEdges(fixtureCards).edges),
      }).execute({
        from: { name: 'Diabellstar the Black Witch' },
        to: { name: 'Cyberse Contract Witch' },
        maxSteps: 5,
        limit: 50,
      });

      const short = result.paths.find(
        (p) =>
          names(p) ===
          "Dark Magician of Destruction>Magician's Rod>Cyberse Contract Witch",
      );
      const materials = short?.steps.at(-1)?.materials ?? [];
      expect(materials).toHaveLength(2);
      expect(materials.map((m) => fixtureCard(m.name).race)).toEqual([
        'Spellcaster',
        'Spellcaster',
      ]);
    });
  });

  describe('via waypoints', () => {
    const d = makeCard({ id: 4, name: 'Card D' });
    const diamond = [
      edge(1, 2, { confidence: 0.9 }),
      edge(1, 3, { confidence: 0.6 }),
      edge(2, 4, { confidence: 0.9 }),
      edge(3, 4, { confidence: 0.6 }),
    ];
    const build = (edges = diamond, cards = [a, b, c, d]) =>
      new FindPaths({
        repository: fakeRepository(cards),
        graphStore: fakeGraphStore(edges),
      });

    it('returns only paths that pass through the waypoint', async () => {
      const result = await build().execute({
        from: { id: 1 },
        to: { id: 4 },
        via: [{ name: 'Card C' }],
      });

      expect(
        result.paths.map((p) => p.steps.map((s) => s.to.id).join('>')),
      ).toEqual(['3>4']);
      expect(result.paths[0]?.score).toBeCloseTo(0.36);
    });

    it('chains several waypoints in the given order', async () => {
      const result = await build([
        edge(1, 2),
        edge(2, 3),
        edge(3, 4),
        edge(1, 3),
        edge(3, 2),
      ]).execute({
        from: { id: 1 },
        to: { id: 4 },
        via: [{ id: 2 }, { id: 3 }],
      });

      expect(
        result.paths.map((p) => p.steps.map((s) => s.to.id).join('>')),
      ).toEqual(['2>3>4']);
    });

    it('treats maxSteps as the total budget across all segments', async () => {
      const edges = [edge(1, 2), edge(2, 3), edge(3, 4)];
      const tight = await build(edges).execute({
        from: { id: 1 },
        to: { id: 4 },
        via: [{ id: 3 }],
        maxSteps: 2,
      });
      const enough = await build(edges).execute({
        from: { id: 1 },
        to: { id: 4 },
        via: [{ id: 3 }],
        maxSteps: 3,
      });

      expect(tight.paths).toEqual([]);
      expect(enough.paths).toHaveLength(1);
    });

    it('skips combinations that repeat a card across segments', async () => {
      const result = await build([
        edge(1, 2),
        edge(2, 3),
        edge(3, 2),
        edge(3, 4),
      ]).execute({
        from: { id: 1 },
        to: { id: 4 },
        via: [{ id: 3 }],
        maxSteps: 4,
      });

      expect(
        result.paths.map((p) => p.steps.map((s) => s.to.id).join('>')),
      ).toEqual(['2>3>4']);
    });

    it('reaches a waypoint only through stored edges, never a generic step', async () => {
      const spec = makeCard({
        id: 5,
        name: 'Needs Dragon',
        type: 'Fusion Monster',
        frameType: 'fusion',
        description: '1 Dragon monster + 1 Dragon monster',
      });
      const result = await build([], [a, c, spec]).execute({
        from: { id: 1 },
        to: { id: 5 },
        via: [{ id: 3 }],
      });

      expect(result.paths).toEqual([]);
    });

    it('rejects a waypoint that equals an endpoint, repeats, or exceeds the budget', async () => {
      const run = (via: { id: number }[], maxSteps?: number) =>
        build().execute({
          from: { id: 1 },
          to: { id: 4 },
          via,
          ...(maxSteps !== undefined ? { maxSteps } : {}),
        });

      await expect(run([{ id: 1 }])).rejects.toBeInstanceOf(
        InvalidSearchQueryError,
      );
      await expect(run([{ id: 4 }])).rejects.toBeInstanceOf(
        InvalidSearchQueryError,
      );
      await expect(run([{ id: 2 }, { id: 2 }])).rejects.toBeInstanceOf(
        InvalidSearchQueryError,
      );
      await expect(run([{ id: 2 }, { id: 3 }], 2)).rejects.toBeInstanceOf(
        InvalidSearchQueryError,
      );
    });

    it('rejects a waypoint with both or neither of id and name', async () => {
      await expect(
        build().execute({
          from: { id: 1 },
          to: { id: 4 },
          via: [{ id: 2, name: 'Card B' }],
        }),
      ).rejects.toBeInstanceOf(InvalidSearchQueryError);
    });

    it('throws CardNotFoundError for an unknown waypoint', async () => {
      await expect(
        build().execute({
          from: { id: 1 },
          to: { id: 4 },
          via: [{ name: 'Nope' }],
        }),
      ).rejects.toBeInstanceOf(CardNotFoundError);
    });

    it('applies format legality to waypoints', async () => {
      const tcg = (card: Card) => ({ ...card, formats: ['TCG'] });
      const result = await build(diamond, [
        tcg(a),
        tcg(b),
        makeCard({ id: 3, name: 'Card C', formats: ['OCG'] }),
        tcg(d),
      ]).execute({
        from: { id: 1 },
        to: { id: 4 },
        via: [{ id: 3 }],
        format: 'TCG',
      });

      expect(result.paths).toEqual([]);
    });

    it('reports truncated when any segment hit a bound', async () => {
      const result = await new FindPaths({
        repository: fakeRepository([a, b, c, d]),
        graphStore: fakeGraphStore(diamond),
        maxExplored: 1,
      }).execute({
        from: { id: 1 },
        to: { id: 4 },
        via: [{ id: 3 }],
      });

      expect(result.truncated).toBe(true);
    });

    it('finds the 5-step golden line through Dark Magical Curtain', async () => {
      const result = await new FindPaths({
        repository: fakeRepository(fixtureCards),
        graphStore: fakeGraphStore(extractEdges(fixtureCards).edges),
      }).execute({
        from: { name: 'Diabellstar the Black Witch' },
        to: { name: 'Cyberse Contract Witch' },
        via: [{ name: 'Dark Magical Curtain' }],
        maxSteps: 5,
        limit: 50,
      });

      const goldenNames =
        "Dark Magician of Destruction>Magician's Rod>Dark Magical Curtain>Dark Magician>Cyberse Contract Witch";
      const golden = result.paths.find(
        (p) => p.steps.map((s) => s.to.name).join('>') === goldenNames,
      );
      expect(golden?.steps.map((s) => s.to.name)).toEqual([
        'Dark Magician of Destruction',
        "Magician's Rod",
        'Dark Magical Curtain',
        'Dark Magician',
        'Cyberse Contract Witch',
      ]);
      expect(golden?.score).toBeCloseTo(0.198, 3);
      expect(
        result.paths.every((p) =>
          p.steps.some((s) => s.to.name === 'Dark Magical Curtain'),
        ),
      ).toBe(true);
    });
  });

  describe('format legality', () => {
    const legal = (id: number, name: string, tcg: string | null = null) =>
      makeCard({
        id,
        name,
        formats: ['TCG', 'OCG'],
        banlist: { tcg, ocg: null, goat: null },
      });
    const start = legal(1, 'Start');
    const end = legal(3, 'End');
    const graph = fakeGraphStore([edge(1, 2), edge(2, 3)]);

    it('finds the route when every card on it is legal in the format', async () => {
      const useCase = new FindPaths({
        repository: fakeRepository([start, legal(2, 'Middle', 'Limited'), end]),
        graphStore: graph,
      });

      const result = await useCase.execute({
        from: { id: 1 },
        to: { id: 3 },
        format: 'tcg',
      });

      expect(result.paths).toHaveLength(1);
    });

    it('never passes through a card that is Forbidden on that format banlist', async () => {
      const useCase = new FindPaths({
        repository: fakeRepository([
          start,
          legal(2, 'Middle', 'Forbidden'),
          end,
        ]),
        graphStore: graph,
      });

      const forbidden = await useCase.execute({
        from: { id: 1 },
        to: { id: 3 },
        format: 'TCG',
      });
      const unfiltered = await useCase.execute({
        from: { id: 1 },
        to: { id: 3 },
      });

      expect(forbidden.paths).toEqual([]);
      expect(unfiltered.paths).toHaveLength(1);
    });

    it('never passes through a card that is not in the format at all', async () => {
      const outsider = makeCard({ id: 2, name: 'Middle', formats: ['OCG'] });
      const useCase = new FindPaths({
        repository: fakeRepository([start, outsider, end]),
        graphStore: graph,
      });

      const result = await useCase.execute({
        from: { id: 1 },
        to: { id: 3 },
        format: 'TCG',
      });

      expect(result.paths).toEqual([]);
    });
  });

  describe('search bounds', () => {
    const mids = [10, 11, 12, 13, 14].map((id) =>
      makeCard({ id, name: `Mid ${id}` }),
    );
    const cards = [a, c, ...mids];
    const edges = [
      ...mids.map((m, i) => edge(1, m.id, { confidence: 0.9 - i * 0.1 })),
      ...mids.map((m) => edge(m.id, 3)),
    ];

    it('keeps only the best-scoring partial paths per level and reports truncated', async () => {
      const useCase = new FindPaths({
        repository: fakeRepository(cards),
        graphStore: fakeGraphStore(edges),
        beamWidth: 2,
      });

      const result = await useCase.execute({ from: { id: 1 }, to: { id: 3 } });

      expect(result.truncated).toBe(true);
      expect(result.paths.map((p) => p.steps[0]?.to.id)).toEqual([10, 11]);
    });

    it('stops expanding once the explored budget is spent and reports truncated', async () => {
      const useCase = new FindPaths({
        repository: fakeRepository(cards),
        graphStore: fakeGraphStore(edges),
        maxExplored: 3,
      });

      const result = await useCase.execute({ from: { id: 1 }, to: { id: 3 } });

      expect(result.truncated).toBe(true);
      expect(result.explored).toBe(3);
      expect(result.paths).toEqual([]);
    });

    it('reports truncated false when no bound cut the search', async () => {
      const useCase = new FindPaths({
        repository: fakeRepository(cards),
        graphStore: fakeGraphStore(edges),
      });

      const result = await useCase.execute({ from: { id: 1 }, to: { id: 3 } });

      expect(result.truncated).toBe(false);
      expect(result.paths).toHaveLength(5);
    });
  });

  it('returns no paths when from and to are the same card', async () => {
    const witch = fixtureCard('Cyberse Contract Witch');
    const useCase = new FindPaths({
      repository: fakeRepository(fixtureCards),
      graphStore: fakeGraphStore([]),
    });

    const result = await useCase.execute({
      from: { id: witch.id },
      to: { id: witch.id },
    });

    expect(result.paths).toEqual([]);
  });

  it('reloads destination cards in chunks of at most 500 ids', async () => {
    const many = Array.from({ length: 1200 }, (_, i) =>
      makeCard({ id: 1000 + i, name: `Bulk ${i}` }),
    );
    const repository = fakeRepository([a, c, ...many]);
    const idBatchSizes: number[] = [];
    const search = repository.search;
    repository.search = async (query) => {
      idBatchSizes.push(query.ids?.length ?? 0);
      return search(query);
    };
    const useCase = new FindPaths({
      repository,
      graphStore: fakeGraphStore(many.map((m) => edge(1, m.id))),
    });

    await useCase.execute({ from: { id: 1 }, to: { id: 3 } });

    expect(idBatchSizes).toEqual([500, 500, 200]);
  });
});
