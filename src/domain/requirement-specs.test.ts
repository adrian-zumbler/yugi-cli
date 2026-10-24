import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCatalogCard } from '../adapters/ygoprodeck/parse-catalog-card.js';
import type { Card } from './card.js';
import { parseRequirements } from './requirement-specs.js';

const fixturePath = fileURLToPath(
  new URL(
    '../adapters/ygoprodeck/fixtures/outgoing-effects-sample.json',
    import.meta.url,
  ),
);
const fixtureCards: Card[] = (
  JSON.parse(readFileSync(fixturePath, 'utf8')) as { data: unknown[] }
).data.map((dto) => parseCatalogCard(dto));

const extraDeckSummonFixturePath = fileURLToPath(
  new URL(
    '../adapters/ygoprodeck/fixtures/extra-deck-summon-sample.json',
    import.meta.url,
  ),
);
const extraDeckSummonCards: Card[] = (
  JSON.parse(readFileSync(extraDeckSummonFixturePath, 'utf8')) as {
    data: unknown[];
  }
).data.map((dto) => parseCatalogCard(dto));

function fixtureCard(name: string): Card {
  const card = fixtureCards.find((c) => c.name === name);
  if (!card) {
    throw new Error(`Fixture card not found: ${name}`);
  }
  return card;
}

describe('parseRequirements material line', () => {
  it('parses a generic Extra Deck material line (2 monsters with the same Type) as a material effect with only a bare kind resolved, the rest staying in raw (Cyberse Contract Witch)', () => {
    const cyberseContractWitch = fixtureCard('Cyberse Contract Witch');

    const effects = parseRequirements(cyberseContractWitch);

    expect(effects).toContainEqual({
      action: 'material',
      from: [],
      spec: { raw: 'monsters with the same Type', kind: 'monster' },
      sentence: '2 monsters with the same Type',
    });
  });

  it("parses a real archetype-material Extra Deck monster's material line into one archetype spec and one race spec (Elemental HERO Clay Guardian)", () => {
    const clayGuardian = fixtureCard('Elemental HERO Clay Guardian');

    const effects = parseRequirements(clayGuardian);
    const materialEffects = effects.filter(
      (effect) => effect.action === 'material',
    );

    expect(materialEffects).toEqual([
      {
        action: 'material',
        from: [],
        spec: {
          raw: '"Elemental HERO" monster',
          archetype: 'Elemental HERO',
          kind: 'monster',
        },
        sentence: '1 "Elemental HERO" monster + 1 Warrior monster',
      },
      {
        action: 'material',
        from: [],
        spec: {
          raw: 'Warrior monster',
          race: ['Warrior'],
          kind: 'monster',
        },
        sentence: '1 "Elemental HERO" monster + 1 Warrior monster',
      },
    ]);
  });

  it('parses a real Tuner/non-Tuner Synchro material line: "1 Tuner" resolves via frames, "1+ non-Tuner monsters" stays generic (Stardust Dragon)', () => {
    const stardustDragon = fixtureCard('Stardust Dragon');

    const effects = parseRequirements(stardustDragon);
    const materialEffects = effects.filter(
      (effect) => effect.action === 'material',
    );

    expect(materialEffects).toEqual([
      {
        action: 'material',
        from: [],
        spec: { raw: 'Tuner', frames: ['Tuner'], kind: 'monster' },
        sentence: '1 Tuner + 1+ non-Tuner monsters',
      },
      {
        action: 'material',
        from: [],
        spec: { raw: 'non-Tuner monsters' },
        sentence: '1 Tuner + 1+ non-Tuner monsters',
      },
    ]);
  });

  it('parses a real attribute-alternation material line fragment ("1 LIGHT or DARK monster") into a two-value attribute list, not a wrong single-attribute spec (Dark Magician of Destruction)', () => {
    const dmod = fixtureCard('Dark Magician of Destruction');

    const effects = parseRequirements(dmod);
    const materialEffects = effects.filter(
      (effect) => effect.action === 'material',
    );

    expect(materialEffects).toContainEqual({
      action: 'material',
      from: [],
      spec: {
        raw: 'LIGHT or DARK monster',
        attribute: ['LIGHT', 'DARK'],
        kind: 'monster',
      },
      sentence: '"Dark Magician" + 1 LIGHT or DARK monster',
    });
  });
});

describe('parseRequirements in-text material clause', () => {
  it('parses a "by banishing ... you control as material" clause (Dark Magician of Destruction)', () => {
    const dmod = fixtureCard('Dark Magician of Destruction');

    const effects = parseRequirements(dmod);

    expect(effects).toContainEqual({
      action: 'material',
      from: [],
      spec: {
        raw: 'Level 6 or higher DARK Spellcaster monster',
        level: { min: 6 },
        attribute: ['DARK'],
        race: ['Spellcaster'],
        kind: 'monster',
      },
      sentence:
        'Must be either Fusion Summoned, or Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
    });
  });
});

describe('parseRequirements you-control condition', () => {
  it('parses a real "If you control <spec>" condition (Sinful Spoils of Slumber - Morrian)', () => {
    const morrian = fixtureCard('Sinful Spoils of Slumber - Morrian');

    const effects = parseRequirements(morrian);
    const conditionEffects = effects.filter(
      (effect) => effect.action === 'condition',
    );

    expect(conditionEffects).toEqual([
      {
        action: 'condition',
        from: [],
        spec: {
          raw: 'Level 5 or higher Illusion monster, while this card is in your GY',
          level: { min: 5 },
          race: ['Illusion'],
          kind: 'monster',
        },
        sentence:
          'If you control a Level 5 or higher Illusion monster, while this card is in your GY: You can Set this card, but banish it when it leaves the field.',
      },
    ]);
  });

  it('parses a real three-way comma race list condition ("Fiend, Illusion, or Spellcaster monster") into a three-value race list (Sinful Spoils of the White Forest)', () => {
    const whiteForest = fixtureCard('Sinful Spoils of the White Forest');

    const effects = parseRequirements(whiteForest);
    const conditionEffects = effects.filter(
      (effect) => effect.action === 'condition',
    );

    expect(conditionEffects).toContainEqual({
      action: 'condition',
      from: [],
      spec: {
        raw: 'Fiend, Illusion, or Spellcaster monster',
        race: ['Fiend', 'Illusion', 'Spellcaster'],
        kind: 'monster',
      },
      sentence:
        'If you control a Fiend, Illusion, or Spellcaster monster: Activate 1 of these effects;',
    });
  });

  it('never derives a condition from "your opponent controls" (Sinful Spoils Awakening)', () => {
    const awakening = fixtureCard('Sinful Spoils Awakening');

    const effects = parseRequirements(awakening);
    const conditionEffects = effects.filter(
      (effect) => effect.action === 'condition',
    );

    // The card's own first sentence opens with "If your opponent controls 3
    // or more monsters and you control a Level 5 or higher Illusion
    // monster" — "you control" here is not immediately preceded by a
    // trigger word (it follows "and", not "If"), so this sentence yields no
    // condition at all: never a false "3 or more monsters" requirement of
    // the opponent's, and the embedded "you control" clause is skipped too,
    // consistent with only ever resolving "(trigger) you control <spec>".
    expect(
      conditionEffects.some((effect) =>
        effect.sentence.startsWith('If your opponent controls'),
      ),
    ).toBe(false);
    // The card's second sentence ("If you control a Level 5 or higher
    // Illusion monster and this card is in your GY") is a real
    // trigger-adjacent "you control" clause and does resolve.
    expect(conditionEffects).toHaveLength(1);
    expect(conditionEffects[0]?.spec).toEqual({
      raw: 'Level 5 or higher Illusion monster and this card is in your GY',
      level: { min: 5 },
      race: ['Illusion'],
      kind: 'monster',
    });
  });

  it('never derives a condition from "you control no ..." (constructed probe, real PSCT vocabulary)', () => {
    const card = fixtureCard('Cyberse Contract Witch');
    const probe: Card = {
      ...card,
      id: 999999,
      name: 'Test No Control Condition',
      typeline: [],
      description:
        'If you control no monsters: You can Special Summon this card from your hand.',
    };

    const effects = parseRequirements(probe);

    expect(effects.some((effect) => effect.action === 'condition')).toBe(false);
  });

  it('splits a compound "you control X or Y" condition into two specs when both resolve to a structured field (constructed probe, real PSCT vocabulary)', () => {
    const card = fixtureCard('Cyberse Contract Witch');
    const probe: Card = {
      ...card,
      id: 999998,
      name: 'Test Compound Control Condition',
      typeline: [],
      description:
        'If you control a "Diabellstar" monster or "Sinful Spoils" Spell/Trap: You can target 1 card on the field; destroy it.',
    };

    const effects = parseRequirements(probe);
    const conditionEffects = effects.filter(
      (effect) => effect.action === 'condition',
    );

    expect(conditionEffects).toEqual([
      {
        action: 'condition',
        from: [],
        spec: {
          raw: '"Diabellstar" monster',
          archetype: 'Diabellstar',
          kind: 'monster',
        },
        sentence: probe.description,
      },
      {
        action: 'condition',
        from: [],
        spec: {
          raw: '"Sinful Spoils" Spell/Trap',
          archetype: 'Sinful Spoils',
          kind: 'spell/trap',
        },
        sentence: probe.description,
      },
    ]);
  });
});

describe('parseRequirements in-text cost clause with a zone before a mentions qualifier', () => {
  it('keeps the "that mentions" qualifier when a "from your Extra Deck to the GY" zone sits between the kind and the qualifier (Mirrorjade the Iceblade Dragon)', () => {
    const mirrorjade = extraDeckSummonCards.find(
      (c) => c.name === 'Mirrorjade the Iceblade Dragon',
    ) as Card;

    const effects = parseRequirements(mirrorjade);

    expect(effects).toContainEqual(
      expect.objectContaining({
        action: 'material',
        spec: {
          raw: 'Fusion Monster that mentions "Fallen of Albaz"',
          kind: 'monster',
          frames: ['Fusion'],
          mentions: 'Fallen of Albaz',
        },
      }),
    );
  });
});

describe('parseRequirements material line count "N or more"', () => {
  function xyz(line: string): Card {
    return {
      ...fixtureCard('Cyberse Contract Witch'),
      typeline: ['Xyz', 'Effect'],
      description: `${line}\nSome effect text.`,
    };
  }

  it('treats `3 or more` as a count, leaving the Level/Attribute spec resolved', () => {
    const effects = parseRequirements(xyz('3 or more Level 5 LIGHT monsters'));

    expect(effects.map((effect) => effect.spec)).toEqual([
      {
        raw: 'Level 5 LIGHT monsters',
        level: { min: 5, max: 5 },
        attribute: ['LIGHT'],
        kind: 'monster',
      },
    ]);
  });

  it('resolves the `-Type` race after `2 or more`', () => {
    const effects = parseRequirements(
      xyz('2 or more Level 5 LIGHT Insect-Type monsters'),
    );

    expect(effects[0]?.spec).toMatchObject({
      attribute: ['LIGHT'],
      race: ['Insect'],
      kind: 'monster',
    });
  });
});
