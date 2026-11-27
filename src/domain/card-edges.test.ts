import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCatalogCard } from '../adapters/ygoprodeck/parse-catalog-card.js';
import type { Card } from './card.js';
import {
  BROAD_SPEC_THRESHOLD,
  type CardEdge,
  extractEdges,
} from './card-edges.js';

const fixturePath = fileURLToPath(
  new URL(
    '../adapters/ygoprodeck/fixtures/outgoing-effects-sample.json',
    import.meta.url,
  ),
);
const fixtureCards: Card[] = (
  JSON.parse(readFileSync(fixturePath, 'utf8')) as { data: unknown[] }
).data.map((dto) => parseCatalogCard(dto));

function fixtureCard(name: string): Card {
  const card = fixtureCards.find((c) => c.name === name);
  if (!card) {
    throw new Error(`Fixture card not found: ${name}`);
  }
  return card;
}

const zoneFixturePath = fileURLToPath(
  new URL(
    '../adapters/ygoprodeck/fixtures/extra-deck-summon-sample.json',
    import.meta.url,
  ),
);
const zoneFixtureCards: Card[] = (
  JSON.parse(readFileSync(zoneFixturePath, 'utf8')) as { data: unknown[] }
).data.map((dto) => parseCatalogCard(dto));
const synchroFixturePath = fileURLToPath(
  new URL(
    '../adapters/ygoprodeck/fixtures/synchro-material-sample.json',
    import.meta.url,
  ),
);
const synchroFixtureCards: Card[] = (
  JSON.parse(readFileSync(synchroFixturePath, 'utf8')) as { data: unknown[] }
).data.map((dto) => parseCatalogCard(dto));

function findEdge(
  edges: CardEdge[],
  src: Card,
  dst: Card,
  kind: CardEdge['kind'],
): CardEdge | undefined {
  return edges.find(
    (edge) =>
      edge.srcId === src.id && edge.dstId === dst.id && edge.kind === kind,
  );
}

// Minimal constructed Card helper for synthetic scenarios (dedupe, broad-spec
// skipping, determinism) that do not need the real 13-card fixture; same
// shape/defaults as outgoing-effects.test.ts's makeCard.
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

describe('extractEdges', () => {
  it('drops a summon whose trigger needs the opponent to attack', () => {
    const kuriboh = makeCard({
      id: 1,
      name: 'Galactikuriboh',
      attribute: 'LIGHT',
      race: 'Fiend',
      level: 1,
      typeline: ['Fiend', 'Effect'],
      description:
        'When an opponent\'s monster declares an attack: You can discard this card; Special Summon 1 "Galaxy-Eyes Photon Dragon" from your hand or Deck, then change the attack target to it.',
    });
    const galaxy = makeCard({
      id: 2,
      name: 'Galaxy-Eyes Photon Dragon',
      attribute: 'LIGHT',
      level: 8,
      typeline: ['Dragon', 'Effect'],
    });

    const report = extractEdges([kuriboh, galaxy]);

    expect(findEdge(report.edges, kuriboh, galaxy, 'summons')).toBeUndefined();
  });

  it('keeps a summon whose trigger is the card own Normal Summon', () => {
    const chain = makeCard({
      id: 1,
      name: 'Chain Resonator',
      attribute: 'LIGHT',
      race: 'Fiend',
      level: 1,
      typeline: ['Fiend', 'Tuner', 'Effect'],
      description:
        'When this card is Normal Summoned while a Synchro Monster is on the field: You can Special Summon 1 "Resonator" monster from your Deck, except "Chain Resonator".',
    });
    const mirror = makeCard({
      id: 2,
      name: 'Mirror Resonator',
      archetype: 'Resonator',
      attribute: 'DARK',
      race: 'Fiend',
      level: 1,
      typeline: ['Fiend', 'Tuner', 'Effect'],
    });

    const report = extractEdges([chain, mirror]);

    expect(findEdge(report.edges, chain, mirror, 'summons')).toBeDefined();
  });

  it('finds Diabellstar -> Deception of the Sinful Spoils as a sets edge, confidence 0.9', () => {
    const diabellstar = fixtureCard('Diabellstar the Black Witch');
    const deception = fixtureCard('Deception of the Sinful Spoils');

    const report = extractEdges(fixtureCards);

    const edge = findEdge(report.edges, diabellstar, deception, 'sets');
    expect(edge).toEqual({
      srcId: diabellstar.id,
      dstId: deception.id,
      kind: 'sets',
      confidence: 0.9,
      evidence:
        'If this card is Normal or Special Summoned: You can Set 1 "Sinful Spoils" Spell/Trap directly from your Deck.',
    });
  });

  it('finds Diabellstar -> Dark Magician of Destruction as a material_for edge, confidence 0.7, evidence the banish sentence', () => {
    const diabellstar = fixtureCard('Diabellstar the Black Witch');
    const dmod = fixtureCard('Dark Magician of Destruction');

    const report = extractEdges(fixtureCards);

    const edge = findEdge(report.edges, diabellstar, dmod, 'material_for');
    expect(edge).toEqual({
      srcId: diabellstar.id,
      dstId: dmod.id,
      kind: 'material_for',
      confidence: 0.7,
      evidence:
        'Must be either Fusion Summoned, or Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
    });
  });

  it('finds Dark Magician of Destruction -> Dark Magician as a searches edge, confidence 1.0', () => {
    const dmod = fixtureCard('Dark Magician of Destruction');
    const darkMagician = fixtureCard('Dark Magician');

    const report = extractEdges(fixtureCards);

    const edge = findEdge(report.edges, dmod, darkMagician, 'searches');
    expect(edge?.confidence).toBe(1);
  });

  it('finds Dark Magician of Destruction -> Magician\'s Rod and -> Dark Magical Curtain as searches edges, confidence 0.9 (mentions "Dark Magician")', () => {
    const dmod = fixtureCard('Dark Magician of Destruction');
    const rod = fixtureCard("Magician's Rod");
    const curtain = fixtureCard('Dark Magical Curtain');

    const report = extractEdges(fixtureCards);

    expect(findEdge(report.edges, dmod, rod, 'searches')?.confidence).toBe(0.9);
    expect(findEdge(report.edges, dmod, curtain, 'searches')?.confidence).toBe(
      0.9,
    );
  });

  it("finds Magician's Rod -> Dark Magical Curtain as a searches edge, confidence 0.9", () => {
    const rod = fixtureCard("Magician's Rod");
    const curtain = fixtureCard('Dark Magical Curtain');

    const report = extractEdges(fixtureCards);

    const edge = findEdge(report.edges, rod, curtain, 'searches');
    expect(edge?.confidence).toBe(0.9);
  });

  it('finds Dark Magical Curtain -> Dark Magician as a summons edge, confidence 0.7', () => {
    const curtain = fixtureCard('Dark Magical Curtain');
    const darkMagician = fixtureCard('Dark Magician');

    const report = extractEdges(fixtureCards);

    const edge = findEdge(report.edges, curtain, darkMagician, 'summons');
    expect(edge?.confidence).toBe(0.7);
  });

  it("finds Dark Magician -> Magician's Rod as a mentions edge, confidence 0.3, from Magician's Rod's own exact quote of Dark Magician's name", () => {
    const darkMagician = fixtureCard('Dark Magician');
    const rod = fixtureCard("Magician's Rod");

    const report = extractEdges(fixtureCards);

    const edge = findEdge(report.edges, darkMagician, rod, 'mentions');
    expect(edge).toEqual({
      srcId: darkMagician.id,
      dstId: rod.id,
      kind: 'mentions',
      confidence: 0.3,
      evidence:
        'When this card is Normal Summoned: You can add 1 Spell/Trap from your Deck to your hand, that specifically lists the card "Dark Magician" in its text.',
    });
  });

  it("never creates a self edge for Magician's Rod's own quoted-name OPT clause", () => {
    const rod = fixtureCard("Magician's Rod");

    const report = extractEdges(fixtureCards);

    expect(
      report.edges.some(
        (edge) => edge.srcId === rod.id && edge.dstId === rod.id,
      ),
    ).toBe(false);
  });

  it('counts Cyberse Contract Witch\'s generic Link material ("2 monsters with the same Type") as unresolved, producing no material_for edges into it', () => {
    const cyberseContractWitch = fixtureCard('Cyberse Contract Witch');

    const report = extractEdges(fixtureCards);

    expect(
      report.edges.some(
        (edge) =>
          edge.dstId === cyberseContractWitch.id &&
          edge.kind === 'material_for',
      ),
    ).toBe(false);
    expect(report.unresolvedSpecs).toBeGreaterThan(0);
  });

  it('sorts edges by srcId, then dstId, then kind', () => {
    const report = extractEdges(fixtureCards);

    for (let i = 1; i < report.edges.length; i++) {
      const previous = report.edges[i - 1] as CardEdge;
      const current = report.edges[i] as CardEdge;
      const key = (edge: CardEdge) =>
        [edge.srcId, edge.dstId, edge.kind] as const;
      const [prevSrc, prevDst, prevKind] = key(previous);
      const [curSrc, curDst, curKind] = key(current);
      const cmp =
        prevSrc - curSrc ||
        prevDst - curDst ||
        (prevKind < curKind ? -1 : prevKind > curKind ? 1 : 0);
      expect(cmp).toBeLessThanOrEqual(0);
    }
  });

  it('is deterministic: the same input produces an identical edge list', () => {
    const first = extractEdges(fixtureCards);
    const second = extractEdges(fixtureCards);

    expect(second.edges).toEqual(first.edges);
  });

  it('reports coverage and per-kind counts', () => {
    const report = extractEdges(fixtureCards);

    expect(report.cardCount).toBe(fixtureCards.length);
    expect(report.cardsWithOutgoing).toBeGreaterThan(0);
    expect(report.cardsWithIncoming).toBeGreaterThan(0);
    expect(
      Object.values(report.edgesByKind).reduce((sum, n) => sum + n, 0),
    ).toBe(report.edges.length);
  });

  it('dedupes the same (src, dst, kind) triple, keeping the highest-confidence evidence', () => {
    // Card A's text can search Card B two different ways: a generic
    // property-based spec (confidence 0.7) and, later, an exact-name spec
    // (confidence 1.0) for the very same card — real PSCT grammar allows a
    // card to name a target both generically and by name in the same text.
    const cardB = makeCard({
      id: 1001,
      name: 'Test Target Monster',
      attribute: 'DARK',
      race: 'Spellcaster',
    });
    const cardA = makeCard({
      id: 1002,
      name: 'Test Searcher',
      description:
        'You can add 1 DARK Spellcaster monster from your Deck to your hand. You can add 1 "Test Target Monster" from your Deck to your hand.',
    });

    const report = extractEdges([cardA, cardB]);

    const edge = findEdge(report.edges, cardA, cardB, 'searches');
    expect(edge?.confidence).toBe(1);
  });

  it('skips a structured spec whose match count exceeds the broad-spec threshold, counting it as broadSpecsSkipped', () => {
    const searcher = makeCard({
      id: 2000,
      name: 'Broad Searcher',
      description:
        'You can add 1 DARK Spellcaster monster from your Deck to your hand.',
    });
    const targets = Array.from({ length: 3 }, (_, index) =>
      makeCard({
        id: 2001 + index,
        name: `DARK Spellcaster ${index}`,
        attribute: 'DARK',
        race: 'Spellcaster',
      }),
    );

    const report = extractEdges([searcher, ...targets], {
      broadSpecThreshold: 2,
    });

    expect(report.edges.some((edge) => edge.srcId === searcher.id)).toBe(false);
    expect(report.broadSpecsSkipped).toBe(1);
  });

  it('never materializes a structured spec matching more than the default BROAD_SPEC_THRESHOLD (500) cards', () => {
    const searcher = makeCard({
      id: 3000,
      name: 'Very Broad Searcher',
      description:
        'You can add 1 DARK Spellcaster monster from your Deck to your hand.',
    });
    const targets = Array.from(
      { length: BROAD_SPEC_THRESHOLD + 1 },
      (_, index) =>
        makeCard({
          id: 3001 + index,
          name: `DARK Spellcaster Broad ${index}`,
          attribute: 'DARK',
          race: 'Spellcaster',
        }),
    );

    const report = extractEdges([searcher, ...targets]);

    expect(report.edges.some((edge) => edge.srcId === searcher.id)).toBe(false);
    expect(report.broadSpecsSkipped).toBe(1);
  });

  it('on a confidence tie, keeps the evidence of the more specific (more structured-field) spec', () => {
    // Both a generic attribute-only material spec and a more specific
    // level+attribute+race material spec resolve to the same 0.7 confidence
    // tier; the more specific one's sentence should be kept as evidence.
    const material = makeCard({
      id: 4000,
      name: 'Specific Material Target',
      attribute: 'DARK',
      race: 'Spellcaster',
      level: 7,
    });
    const fusion = makeCard({
      id: 4001,
      name: 'Test Fusion',
      typeline: ['Spellcaster', 'Fusion', 'Effect'],
      description:
        '1 LIGHT or DARK monster\nMust be Fusion Summoned, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
    });

    const report = extractEdges([material, fusion]);

    const edge = findEdge(report.edges, material, fusion, 'material_for');
    expect(edge?.evidence).toBe(
      'Must be Fusion Summoned, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
    );
  });
});

describe('extractEdges zone precision', () => {
  const pool = [...zoneFixtureCards, ...synchroFixtureCards];
  const byName = (name: string): Card => {
    const card = pool.find((c) => c.name === name);
    if (!card) {
      throw new Error(`Fixture card not found: ${name}`);
    }
    return card;
  };

  it('never links a Deck search to an Extra Deck monster (Familiar-Possessed - Dharc must not search Ecclesia and the Dark Dragon)', () => {
    const { edges } = extractEdges(pool);

    expect(
      findEdge(
        edges,
        byName('Familiar-Possessed - Dharc'),
        byName('Ecclesia and the Dark Dragon'),
        'searches',
      ),
    ).toBeUndefined();
  });

  it('never links a Deck summon to a Fusion monster (Magician Navigation must not summon El Shaddoll Apkallone)', () => {
    const { edges } = extractEdges(pool);

    expect(
      findEdge(
        edges,
        byName('Magician Navigation'),
        byName('El Shaddoll Apkallone'),
        'summons',
      ),
    ).toBeUndefined();
  });

  it('still links an Extra Deck summon to an Extra Deck monster (Albion the Branded Dragon summons a Level 8 or lower Fusion Monster)', () => {
    const { edges } = extractEdges(pool);

    expect(
      edges.some(
        (edge) =>
          edge.srcId === byName('Albion the Branded Dragon').id &&
          edge.kind === 'summons',
      ),
    ).toBe(true);
  });

  it('turns a send from the Deck to the GY into a sends edge', () => {
    const crimsonTears = makeCard({
      id: 1,
      name: 'Lacrima the Crimson Tears',
      archetype: 'Fiendsmith',
      attribute: 'LIGHT',
      race: 'Fiend',
      level: 4,
      typeline: ['Fiend', 'Effect'],
      description:
        'If this card is Normal or Special Summoned: You can send 1 "Fiendsmith" card from your Deck to the GY, except "Lacrima the Crimson Tears". During your opponent\'s turn, if this card is in your GY (Quick Effect): You can target 1 "Fiendsmith" Link Monster in your GY; shuffle this card into the Deck, and if you do, Special Summon that monster.',
    });
    const engraver = makeCard({
      id: 2,
      name: 'Fiendsmith Engraver',
      archetype: 'Fiendsmith',
      attribute: 'LIGHT',
      race: 'Fiend',
      level: 6,
      typeline: ['Fiend', 'Effect'],
    });

    const report = extractEdges([crimsonTears, engraver]);

    expect(findEdge(report.edges, crimsonTears, engraver, 'sends')).toEqual({
      srcId: crimsonTears.id,
      dstId: engraver.id,
      kind: 'sends',
      evidence:
        'If this card is Normal or Special Summoned: You can send 1 "Fiendsmith" card from your Deck to the GY, except "Lacrima the Crimson Tears".',
      confidence: 0.9,
    });
    expect(report.edgesByKind.sends).toBe(1);
  });
});
