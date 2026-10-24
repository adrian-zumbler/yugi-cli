import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCatalogCard } from '../adapters/ygoprodeck/parse-catalog-card.js';
import type { Card } from './card.js';
import {
  isGenericMaterial,
  matchMaterials,
  missingMaterials,
  parseMaterialRequirement,
  satisfyMaterials,
} from './material-requirements.js';

function loadFixture(file: string): Card[] {
  const path = fileURLToPath(
    new URL(`../adapters/ygoprodeck/fixtures/${file}`, import.meta.url),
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

describe('parseMaterialRequirement', () => {
  it('parses a Synchro material line into its Level and counted fragments, flagging the non-Tuner one (Ecclesia and the Dark Dragon)', () => {
    const requirement = parseMaterialRequirement(
      fixtureCard('Ecclesia and the Dark Dragon'),
    );

    expect(requirement).toEqual({
      summonKind: 'synchro',
      level: 8,
      line: '1 Tuner + 1+ non-Tuners',
      fragments: [
        {
          spec: { raw: 'Tuner', kind: 'monster', frames: ['Tuner'] },
          min: 1,
          max: 1,
          nonTuner: false,
        },
        {
          spec: { raw: 'non-Tuners' },
          min: 1,
          max: Number.POSITIVE_INFINITY,
          nonTuner: true,
        },
      ],
    });
  });
});

function monster(
  overrides: Partial<Card> & { id: number; name: string },
): Card {
  return {
    ...fixtureCard("Magician's Rod"),
    archetype: null,
    typeline: ['Warrior', 'Effect'],
    race: 'Warrior',
    ...overrides,
  };
}

describe('satisfyMaterials', () => {
  const ecclesia = parseMaterialRequirement(
    fixtureCard('Ecclesia and the Dark Dragon'),
  ) as NonNullable<ReturnType<typeof parseMaterialRequirement>>;

  it("returns the distinct monsters that cover every fragment with an exact Synchro Level sum (Magician's Rod 3 + Svartalf of the Nordic Alfar 5 = 8)", () => {
    const rod = fixtureCard("Magician's Rod");
    const svartalf = fixtureCard('Svartalf of the Nordic Alfar');

    const materials = satisfyMaterials(
      [rod, fixtureCard('Dark Magician of Destruction'), svartalf],
      ecclesia,
    );

    expect(materials?.map((c) => c.name).sort()).toEqual([
      "Magician's Rod",
      'Svartalf of the Nordic Alfar',
    ]);
  });

  it('rejects a board whose Levels do not sum to the Synchro Level (Svartalf 5 + Dark Magician 7 = 12)', () => {
    const materials = satisfyMaterials(
      [
        fixtureCard('Svartalf of the Nordic Alfar'),
        fixtureCard('Dark Magician'),
      ],
      ecclesia,
    );

    expect(materials).toBeNull();
  });

  it('gives no partial credit when the board has no Tuner', () => {
    const materials = satisfyMaterials(
      [
        fixtureCard("Magician's Rod"),
        fixtureCard('Dark Magician of Destruction'),
      ],
      ecclesia,
    );

    expect(materials).toBeNull();
  });

  it('never accepts a Spell for a non-Tuner fragment, even when it is the only card missing', () => {
    const materials = satisfyMaterials(
      [
        fixtureCard('Svartalf of the Nordic Alfar'),
        fixtureCard('Dark Magical Curtain'),
      ],
      ecclesia,
    );

    expect(materials).toBeNull();
  });

  it('never counts a Tuner as a non-Tuner, nor reuses one card for two fragments', () => {
    const svartalf = fixtureCard('Svartalf of the Nordic Alfar');
    const secondTuner = { ...svartalf, id: 1, name: 'Another Tuner', level: 3 };

    expect(satisfyMaterials([svartalf], ecclesia)).toBeNull();
    expect(satisfyMaterials([svartalf, secondTuner], ecclesia)).toBeNull();
  });

  it('counts Link materials only, never their rating (Cyberse Contract Witch needs two monsters)', () => {
    const witch = parseMaterialRequirement(
      fixtureCard('Cyberse Contract Witch'),
    ) as NonNullable<ReturnType<typeof parseMaterialRequirement>>;
    const rod = fixtureCard("Magician's Rod");
    const magician = fixtureCard('Dark Magician');

    expect(satisfyMaterials([rod], witch)).toBeNull();
    expect(satisfyMaterials([rod, magician], witch)?.length).toBe(2);
  });

  it('checks Fusion fragments only, each against a distinct card (Elemental HERO Clay Guardian)', () => {
    const clay = parseMaterialRequirement(
      fixtureCard('Elemental HERO Clay Guardian'),
    ) as NonNullable<ReturnType<typeof parseMaterialRequirement>>;
    const hero = monster({
      id: 1,
      name: 'A HERO',
      archetype: 'Elemental HERO',
    });
    const warrior = monster({ id: 2, name: 'A Warrior' });

    expect(satisfyMaterials([hero], clay)).toBeNull();
    expect(satisfyMaterials([hero, warrior], clay)?.length).toBe(2);
    expect(satisfyMaterials([warrior, warrior], clay)).toBeNull();
  });

  it('honours an "up to N" fragment as at most N cards', () => {
    const upTo = parseMaterialRequirement(
      monster({
        id: 9,
        name: 'Up To Link',
        typeline: ['Cyberse', 'Link', 'Effect'],
        description: '1 Warrior monster + up to 1 Warrior monster',
      }),
    ) as NonNullable<ReturnType<typeof parseMaterialRequirement>>;
    const cards = [1, 2, 3].map((id) => monster({ id, name: `W${id}` }));

    expect(satisfyMaterials(cards.slice(0, 1), upTo)?.length).toBe(1);
    expect(satisfyMaterials(cards, upTo)?.length).toBe(1);
  });
});

describe('matchMaterials confidence', () => {
  it('is 0.7 when every covered fragment is resolved (a non-Tuner counts) and 0.5 only for a bare one', () => {
    const ecclesia = parseMaterialRequirement(
      fixtureCard('Ecclesia and the Dark Dragon'),
    ) as NonNullable<ReturnType<typeof parseMaterialRequirement>>;
    const clay = parseMaterialRequirement(
      fixtureCard('Elemental HERO Clay Guardian'),
    ) as NonNullable<ReturnType<typeof parseMaterialRequirement>>;
    const hero = monster({
      id: 1,
      name: 'A HERO',
      archetype: 'Elemental HERO',
    });
    const warrior = monster({ id: 2, name: 'A Warrior' });

    expect(
      matchMaterials(
        [
          fixtureCard("Magician's Rod"),
          fixtureCard('Svartalf of the Nordic Alfar'),
        ],
        ecclesia,
      )?.confidence,
    ).toBe(0.7);
    expect(matchMaterials([hero, warrior], clay)?.confidence).toBe(0.7);
    const witch = parseMaterialRequirement(
      fixtureCard('Cyberse Contract Witch'),
    ) as NonNullable<ReturnType<typeof parseMaterialRequirement>>;
    expect(matchMaterials([hero, warrior], witch)?.confidence).toBe(0.5);
  });
});

describe('missingMaterials', () => {
  const ecclesia = parseMaterialRequirement(
    fixtureCard('Ecclesia and the Dark Dragon'),
  ) as NonNullable<ReturnType<typeof parseMaterialRequirement>>;
  const rod = fixtureCard("Magician's Rod");
  const svartalf = fixtureCard('Svartalf of the Nordic Alfar');

  it('needs every fragment slot when the board is empty (1 Tuner + 1+ non-Tuners = 2)', () => {
    expect(missingMaterials([], ecclesia)).toBe(2);
  });

  it('needs one more monster when the board covers one fragment (Rod as the non-Tuner)', () => {
    expect(missingMaterials([rod], ecclesia)).toBe(1);
  });

  it('needs none once every fragment is covered, Level sum aside (Rod + Svartalf)', () => {
    expect(missingMaterials([rod, svartalf], ecclesia)).toBe(0);
  });

  it('ignores a Spell on the board', () => {
    expect(
      missingMaterials([fixtureCard('Dark Magical Curtain')], ecclesia),
    ).toBe(2);
  });

  it('never counts one card for two fragments (a lone Tuner leaves the non-Tuner slot open)', () => {
    expect(missingMaterials([svartalf], ecclesia)).toBe(1);
  });
});

describe('isGenericMaterial', () => {
  function extraDeck(
    kind: 'Fusion' | 'Synchro' | 'Xyz' | 'Link',
    line: string,
  ): Card {
    return {
      ...fixtureCard('Ecclesia and the Dark Dragon'),
      typeline: [kind, 'Effect'],
      description: `${line}\nSome effect text.`,
    };
  }

  function generic(card: Card): boolean {
    const requirement = parseMaterialRequirement(card);
    return requirement !== null && isGenericMaterial(requirement);
  }

  it.each([
    ['Xyz', '2 Level 5 monsters'],
    ['Link', '2+ Level 4 monsters'],
    ['Synchro', '1 Tuner + 1+ non-Tuner monsters'],
    ['Xyz', '2 monsters'],
    ['Link', '2 monsters with the same Type'],
  ] as const)('treats %s "%s" as generic', (kind, line) => {
    expect(generic(extraDeck(kind, line))).toBe(true);
  });

  it.each([
    ['Xyz', '2 Level 5 LIGHT monsters'],
    ['Xyz', '2 Level 4 Dragon monsters'],
    ['Fusion', '"Dark Magician" + 1 Dragon monster'],
    ['Link', '2 Effect Monsters'],
  ] as const)('treats %s "%s" as not generic', (kind, line) => {
    expect(generic(extraDeck(kind, line))).toBe(false);
  });
});
