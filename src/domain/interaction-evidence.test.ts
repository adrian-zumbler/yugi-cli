import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { findInteractionEvidence } from './interaction-evidence.js';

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

describe('findInteractionEvidence', () => {
  it('finds the sentence quoting the source name for mentioned_by_name', () => {
    const nekrozKaleidoscope = makeCard({
      id: 4351,
      name: 'Nekroz Kaleidoscope',
      type: 'Spell Card',
      frameType: 'spell',
      race: 'Ritual',
      archetype: 'Nekroz',
      description:
        'This card can be used to Ritual Summon any number of "Nekroz" Ritual Monsters. Tribute 1 monster from your hand or field, or send 1 monster from your Extra Deck to the GY, also after that, Ritual Summon any number of "Nekroz" monsters whose total Levels exactly equal the Level of that monster. You can only use this effect of "Nekroz Kaleidoscope" once per turn.',
    });
    const source = makeCard({
      id: 1,
      name: 'Nekroz Kaleidoscope',
    });

    const evidence = findInteractionEvidence(
      source,
      nekrozKaleidoscope,
      'mentioned_by_name',
    );

    expect(evidence).toEqual({
      sentence:
        'You can only use this effect of "Nekroz Kaleidoscope" once per turn.',
      matchedProperties: [],
    });
  });

  it('returns null for mentioned_by_name when the candidate is the source itself', () => {
    const card = makeCard({
      id: 42,
      name: 'Ash Blossom & Joyous Spring',
      description:
        'You can only use this effect of "Ash Blossom & Joyous Spring" once per turn.',
    });

    expect(findInteractionEvidence(card, card, 'mentioned_by_name')).toBeNull();
  });

  it('returns null for mentioned_by_name when no sentence quotes the exact name', () => {
    const source = makeCard({ id: 1, name: 'Blue-Eyes White Dragon' });
    const candidate = makeCard({
      id: 2,
      name: 'Unrelated Card',
      description: 'This legendary dragon is a powerful engine of destruction.',
    });

    expect(
      findInteractionEvidence(source, candidate, 'mentioned_by_name'),
    ).toBeNull();
  });

  it('finds the sentence quoting the source archetype for mentioned_by_archetype', () => {
    const source = makeCard({
      id: 1,
      name: 'A Fusion Monster',
      archetype: 'Dracoslayer',
    });
    const candidate = makeCard({
      id: 91634850,
      name: 'Dinoster Power, the Mighty Dracoslayer',
      type: 'Pendulum Effect Monster',
      frameType: 'effect_pendulum',
      typeline: ['Dinosaur', 'Pendulum', 'Effect'],
      description:
        '1 "Dracoslayer" Pendulum Monster + 1 Pendulum Monster\r\nMust first be Special Summoned (from your Extra Deck) by Tributing the above cards.',
    });

    const evidence = findInteractionEvidence(
      source,
      candidate,
      'mentioned_by_archetype',
    );

    expect(evidence).toEqual({
      sentence: '1 "Dracoslayer" Pendulum Monster + 1 Pendulum Monster',
      matchedProperties: [],
    });
  });

  it('returns null for mentioned_by_archetype when the source has no archetype', () => {
    const source = makeCard({ id: 1, name: 'A Feint Plan', archetype: null });
    const candidate = makeCard({
      id: 2,
      name: 'Dinoster Power, the Mighty Dracoslayer',
      description: '1 "Dracoslayer" Pendulum Monster + 1 Pendulum Monster',
    });

    expect(
      findInteractionEvidence(source, candidate, 'mentioned_by_archetype'),
    ).toBeNull();
  });

  it('finds the enabled_by_properties sentence and matched properties for the Diabellstar -> Dark Magician of Destruction line', () => {
    const diabellstar = makeCard({
      id: 72270339,
      name: 'Diabellstar the Black Witch',
      race: 'Spellcaster',
      attribute: 'DARK',
      level: 7,
      typeline: ['Spellcaster', 'Effect'],
    });
    const darkMagicianOfDestruction = makeCard({
      id: 59400890,
      name: 'Dark Magician of Destruction',
      type: 'Fusion Monster',
      frameType: 'fusion',
      race: 'Spellcaster',
      attribute: 'DARK',
      level: 8,
      typeline: ['Spellcaster', 'Fusion', 'Effect'],
      description:
        '"Dark Magician" + 1 LIGHT or DARK monster\r\nMust be either Fusion Summoned, or Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material. You can only Special Summon "Dark Magician of Destruction" once per turn this way, no matter which method you use. This card\'s name becomes "Dark Magician" while on the field or in the GY. If this card is Special Summoned: You can add 1 "Dark Magician" or 1 card that mentions it from your Deck to your hand.',
    });

    const evidence = findInteractionEvidence(
      diabellstar,
      darkMagicianOfDestruction,
      'enabled_by_properties',
    );

    expect(evidence).toEqual({
      sentence:
        'Must be either Fusion Summoned, or Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
      matchedProperties: ['DARK', 'Spellcaster', 'Level 6 or higher'],
    });
  });

  it('contributes nothing for an unsatisfied Level window (source level too low)', () => {
    const lowLevelSource = makeCard({
      id: 1,
      name: 'Low Level Spellcaster',
      race: 'Spellcaster',
      attribute: 'DARK',
      level: 4,
      typeline: ['Spellcaster', 'Effect'],
    });
    const candidate = makeCard({
      id: 59400890,
      name: 'Dark Magician of Destruction',
      description:
        'Must be either Fusion Summoned, or Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
    });

    const evidence = findInteractionEvidence(
      lowLevelSource,
      candidate,
      'enabled_by_properties',
    );

    // DARK and Spellcaster still match; only the level clause is dropped.
    expect(evidence).toEqual({
      sentence:
        'Must be either Fusion Summoned, or Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
      matchedProperties: ['DARK', 'Spellcaster'],
    });
  });

  it('returns null for enabled_by_properties when no sentence references any source property', () => {
    const source = makeCard({
      id: 1,
      name: 'Something',
      race: 'Warrior',
      attribute: 'WIND',
      level: 5,
      typeline: ['Warrior', 'Effect'],
    });
    const candidate = makeCard({
      id: 2,
      name: 'Nekroz Kaleidoscope',
      description:
        'This card can be used to Ritual Summon any number of "Nekroz" Ritual Monsters.',
    });

    expect(
      findInteractionEvidence(source, candidate, 'enabled_by_properties'),
    ).toBeNull();
  });

  it('matches a Rank clause for an Xyz source and picks the sentence with the most matched properties (Planckton)', () => {
    const utopia = makeCard({
      id: 84013237,
      name: 'Number 39: Utopia',
      type: 'XYZ Monster',
      frameType: 'xyz',
      race: 'Warrior',
      attribute: 'LIGHT',
      level: 4,
      typeline: ['Warrior', 'Xyz', 'Effect'],
    });
    const planckton = makeCard({
      id: 10282757,
      name: 'Planckton',
      type: 'Trap Card',
      frameType: 'trap',
      race: 'Normal',
      description:
        'Apply these effects until the end of this turn.\n● Rank 3 or lower Xyz Monsters gain 500 ATK and DEF.\n● Rank 4 or higher Xyz Monsters cannot attack.',
    });

    const evidence = findInteractionEvidence(
      utopia,
      planckton,
      'enabled_by_properties',
    );

    // Utopia is Rank 4: "Rank 4 or higher" is satisfied (matches 'Xyz Monster'
    // too), "Rank 3 or lower" is not satisfied by a Rank of 4.
    expect(evidence).toEqual({
      sentence: '● Rank 4 or higher Xyz Monsters cannot attack.',
      matchedProperties: ['Rank 4 or higher', 'Xyz Monster'],
    });
  });

  it('matches multiple frame words on the same sentence (Synchro + Tuner, Cosmic Quasar Dragon)', () => {
    const formulaSynchron = makeCard({
      id: 50091196,
      name: 'Formula Synchron',
      type: 'Synchro Tuner Monster',
      frameType: 'synchro',
      race: 'Machine',
      attribute: 'LIGHT',
      level: 2,
      typeline: ['Machine', 'Synchro', 'Tuner', 'Effect'],
    });
    const cosmicQuasarDragon = makeCard({
      id: 37442336,
      name: 'Cosmic Quasar Dragon',
      type: 'Synchro Monster',
      frameType: 'synchro',
      race: 'Dragon',
      description: '1 Tuner Synchro Monster + 2+ non-Tuner Synchro Monsters',
    });

    const evidence = findInteractionEvidence(
      formulaSynchron,
      cosmicQuasarDragon,
      'enabled_by_properties',
    );

    expect(evidence).toEqual({
      sentence: '1 Tuner Synchro Monster + 2+ non-Tuner Synchro Monsters',
      matchedProperties: ['Synchro Monster', 'Tuner'],
    });
  });

  it('counts a level clause at most once per sentence, keeping the first satisfied clause in text order (Advance Force)', () => {
    const source = makeCard({
      id: 72270339,
      name: 'Diabellstar the Black Witch',
      race: 'Spellcaster',
      attribute: 'DARK',
      level: 7,
      typeline: ['Spellcaster', 'Effect'],
    });
    const advanceForce = makeCard({
      id: 38589847,
      name: 'Advance Force',
      type: 'Spell Card',
      frameType: 'spell',
      race: 'Normal',
      description:
        'You can Tribute 1 Level 5 or higher monster to Tribute Summon a Level 7 or higher monster.',
    });

    const evidence = findInteractionEvidence(
      source,
      advanceForce,
      'enabled_by_properties',
    );

    // Both "Level 5 or higher" and "Level 7 or higher" are satisfied by a
    // Level 7 source; only the first one in text order counts, so this
    // purely-generic level match never outranks a hit that also references
    // the source's attribute/race/frame.
    expect(evidence).toEqual({
      sentence:
        'You can Tribute 1 Level 5 or higher monster to Tribute Summon a Level 7 or higher monster.',
      matchedProperties: ['Level 5 or higher'],
    });
  });

  it('skips an earlier unsatisfied level window and keeps the first satisfied one (Degen-Force)', () => {
    const source = makeCard({
      id: 1,
      name: 'Some Spellcaster',
      race: 'Spellcaster',
      attribute: 'DARK',
      level: 2,
      typeline: ['Spellcaster', 'Effect'],
    });
    const degenForce = makeCard({
      id: 2,
      name: 'Degen-Force',
      type: 'Trap Card',
      frameType: 'trap',
      race: 'Normal',
      description:
        'Tribute 1 Level 4 or higher Dinosaur-Type monster; Special Summon 2 Level 3 or lower Reptile-Type monsters from your hand and/or Graveyard.',
    });

    const evidence = findInteractionEvidence(
      source,
      degenForce,
      'enabled_by_properties',
    );

    // "Level 4 or higher" (first, in text order) is not satisfied by a Level
    // 2 source; "Level 3 or lower" (second) is, and is the one kept.
    expect(evidence).toEqual({
      sentence:
        'Tribute 1 Level 4 or higher Dinosaur-Type monster; Special Summon 2 Level 3 or lower Reptile-Type monsters from your hand and/or Graveyard.',
      matchedProperties: ['Level 3 or lower'],
    });
  });

  it('does not match a race preceded by "Winged " (a Beast source vs "Winged Beast monsters")', () => {
    const source = makeCard({
      id: 1,
      name: 'Some Beast',
      race: 'Beast',
      attribute: 'WIND',
      typeline: ['Beast', 'Effect'],
    });
    const elborz = makeCard({
      id: 2,
      name: 'Elborz, the Sacred Lands of Simorgh',
      type: 'Field Spell Card',
      frameType: 'spell',
      race: 'Field',
      attribute: null,
      description:
        'All WIND Winged Beast monsters on the field gain 300 ATK/DEF.',
    });

    expect(
      findInteractionEvidence(source, elborz, 'enabled_by_properties'),
    ).toBeNull();
  });

  it('does not match a race preceded by a hyphen (a Warrior source vs "Beast-Warrior monsters")', () => {
    const source = makeCard({
      id: 1,
      name: 'Some Warrior',
      race: 'Warrior',
      attribute: 'EARTH',
      typeline: ['Warrior', 'Effect'],
    });
    const sogen = makeCard({
      id: 2,
      name: 'Sogen',
      type: 'Spell Card',
      frameType: 'spell',
      race: 'Field',
      attribute: null,
      description:
        'All Warrior and Beast-Warrior monsters on the field gain 200 ATK/DEF.',
    });

    expect(
      findInteractionEvidence(source, sogen, 'enabled_by_properties'),
    ).toBeNull();
  });

  it('does not match Tuner preceded by "non-" (Phantom King Hydride)', () => {
    const source = makeCard({
      id: 1,
      name: 'Some Tuner',
      race: 'Fiend',
      attribute: null,
      typeline: ['Fiend', 'Tuner', 'Effect'],
    });
    const phantomKingHydride = makeCard({
      id: 2,
      name: 'Phantom King Hydride',
      race: 'Fiend',
      attribute: 'DARK',
      description:
        'If you use this card you control for a Synchro Summon, you can treat it as a non-Tuner monster.',
    });

    expect(
      findInteractionEvidence(
        source,
        phantomKingHydride,
        'enabled_by_properties',
      ),
    ).toBeNull();
  });

  it('matches a real, non-"non-"-preceded Tuner mention (Scrap Archfiend material line)', () => {
    const source = makeCard({
      id: 1,
      name: 'Some Tuner',
      race: 'Fiend',
      attribute: null,
      typeline: ['Fiend', 'Tuner', 'Effect'],
    });
    const scrapArchfiend = makeCard({
      id: 2,
      name: 'Scrap Archfiend',
      race: 'Fiend',
      attribute: 'EARTH',
      description: '1 Tuner + 1 or more non-Tuner monsters',
    });

    const evidence = findInteractionEvidence(
      source,
      scrapArchfiend,
      'enabled_by_properties',
    );

    expect(evidence).toEqual({
      sentence: '1 Tuner + 1 or more non-Tuner monsters',
      matchedProperties: ['Tuner'],
    });
  });
});
