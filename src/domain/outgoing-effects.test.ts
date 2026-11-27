import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCatalogCard } from '../adapters/ygoprodeck/parse-catalog-card.js';
import type { Card } from './card.js';
import {
  type CardZone,
  effectAllowsCard,
  hasStructuredField,
  matchesSpec,
  type OutgoingEffect,
  parseOutgoingEffects,
  parseSendEffects,
  parseTargetSpec,
  type TargetSpec,
  toSearchQuery,
} from './outgoing-effects.js';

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

function extraDeckSummonCard(name: string): Card {
  const card = extraDeckSummonCards.find((c) => c.name === name);
  if (!card) {
    throw new Error(`Fixture card not found: ${name}`);
  }
  return card;
}

function fixtureCard(name: string): Card {
  const card = fixtureCards.find((c) => c.name === name);
  if (!card) {
    throw new Error(`Fixture card not found: ${name}`);
  }
  return card;
}

// For grammar edge cases not exercised verbatim by the 8-card fixture: the
// `description` values used below are either exact real card text (verified
// against the live YGOPRODeck API) recombined with another real card's exact
// zone/destination wording, or, where noted, a minimal constructed probe —
// never a hand-written approximation of an existing card's own full text.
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

describe('parseOutgoingEffects', () => {
  it('parses a search that starts a sentence with a capitalized "Add" (Fiendsmith\'s Tract)', () => {
    const tract = makeCard({
      id: 98567237,
      name: "Fiendsmith's Tract",
      type: 'Spell Card',
      description:
        'Add 1 LIGHT Fiend monster from your Deck to your hand, then discard 1 card. You can banish this card from your GY; Fusion Summon 1 "Fiendsmith" Fusion Monster from your Extra Deck, using monsters from your hand or field. You can only use each effect of "Fiendsmith\'s Tract" once per turn.',
    });

    const effects = parseOutgoingEffects(tract).filter(
      (effect) => effect.action === 'search',
    );

    expect(effects).toEqual([
      {
        action: 'search',
        from: ['Deck'],
        spec: {
          raw: 'LIGHT Fiend monster',
          attribute: ['LIGHT'],
          race: ['Fiend'],
          kind: 'monster',
        },
        sentence:
          'Add 1 LIGHT Fiend monster from your Deck to your hand, then discard 1 card.',
      },
    ]);
  });

  it('parses a Set effect with a quoted archetype and Spell/Trap kind (Diabellstar the Black Witch)', () => {
    const diabellstar = fixtureCard('Diabellstar the Black Witch');

    const effects = parseOutgoingEffects(diabellstar);

    expect(effects).toContainEqual({
      action: 'set',
      from: ['Deck'],
      spec: {
        raw: '"Sinful Spoils" Spell/Trap',
        archetype: 'Sinful Spoils',
        kind: 'spell/trap',
      },
      sentence:
        'If this card is Normal or Special Summoned: You can Set 1 "Sinful Spoils" Spell/Trap directly from your Deck.',
    });
  });

  it('splits a compound "1 X or 1 Y" search sentence into a resolved name spec and a back-reference fragment resolved via mentions (Dark Magician of Destruction)', () => {
    const darkMagicianOfDestruction = fixtureCard(
      'Dark Magician of Destruction',
    );

    const effects = parseOutgoingEffects(darkMagicianOfDestruction).filter(
      (effect) => effect.action === 'search',
    );

    expect(effects).toEqual([
      {
        action: 'search',
        from: ['Deck'],
        spec: { raw: '"Dark Magician"', name: 'Dark Magician' },
        sentence:
          'If this card is Special Summoned: You can add 1 "Dark Magician" or 1 card that mentions it from your Deck to your hand.',
      },
      {
        action: 'search',
        from: ['Deck'],
        spec: {
          raw: 'card that mentions it',
          kind: 'card',
          mentions: 'Dark Magician',
        },
        sentence:
          'If this card is Special Summoned: You can add 1 "Dark Magician" or 1 card that mentions it from your Deck to your hand.',
      },
    ]);
  });

  it('parses a search effect whose spec is a Spell/Trap kind and resolves its trailing "that specifically lists" clause via mentions (Magician\'s Rod)', () => {
    const magiciansRod = fixtureCard("Magician's Rod");

    const effects = parseOutgoingEffects(magiciansRod).filter(
      (effect) => effect.action === 'search',
    );

    expect(effects).toEqual([
      {
        action: 'search',
        from: ['Deck'],
        spec: {
          raw: 'Spell/Trap that specifically lists the card "Dark Magician" in its text',
          kind: 'spell/trap',
          mentions: 'Dark Magician',
        },
        sentence:
          'When this card is Normal Summoned: You can add 1 Spell/Trap from your Deck to your hand, that specifically lists the card "Dark Magician" in its text.',
      },
    ]);
  });

  it('parses a summon effect with attribute/race/kind and accepts "their" pronoun zones (Dark Magical Curtain)', () => {
    const darkMagicalCurtain = fixtureCard('Dark Magical Curtain');

    const effects = parseOutgoingEffects(darkMagicalCurtain).filter(
      (effect) => effect.action === 'summon',
    );

    expect(effects).toEqual([
      {
        action: 'summon',
        from: ['hand', 'Deck'],
        spec: {
          raw: 'DARK Spellcaster monster',
          attribute: ['DARK'],
          race: ['Spellcaster'],
          kind: 'monster',
        },
        sentence:
          'Each player can Special Summon 1 DARK Spellcaster monster from their hand or Deck (but neither player can activate their effects this turn), then if you Special Summoned a monster whose original name is "Dark Magician" or "Dark Magician Girl", you can add 1 Spell/Trap that mentions "Dark Magician" from your Deck to your hand, except "Dark Magical Curtain".',
      },
    ]);
  });

  it('parses a Level window plus attribute and kind (Snake-Eye Ash)', () => {
    const snakeEyeAsh = fixtureCard('Snake-Eye Ash');

    const effects = parseOutgoingEffects(snakeEyeAsh).filter(
      (effect) => effect.action === 'search',
    );

    expect(effects).toEqual([
      {
        action: 'search',
        from: ['Deck'],
        spec: {
          raw: 'Level 1 FIRE monster',
          level: { min: 1, max: 1 },
          attribute: ['FIRE'],
          kind: 'monster',
        },
        sentence:
          'If this card is Normal or Special Summoned: You can add 1 Level 1 FIRE monster from your Deck to your hand.',
      },
    ]);
  });

  it('resolves a quoted-archetype summon spec (Snake-Eye Ash Special Summons a "Snake-Eye" monster)', () => {
    const snakeEyeAsh = fixtureCard('Snake-Eye Ash');

    const effects = parseOutgoingEffects(snakeEyeAsh).filter(
      (effect) => effect.action === 'summon',
    );

    expect(effects).toEqual([
      {
        action: 'summon',
        from: ['hand', 'Deck'],
        spec: {
          raw: '"Snake-Eye" monster',
          archetype: 'Snake-Eye',
          kind: 'monster',
        },
        sentence:
          'You can send 2 face-up cards you control to the GY, including this card; Special Summon 1 "Snake-Eye" monster from your hand or Deck, except "Snake-Eye Ash".',
      },
    ]);
  });

  it('resolves a quoted-archetype "card" kind spec (Deception of the Sinful Spoils adds an "Azamina" card)', () => {
    const deception = fixtureCard('Deception of the Sinful Spoils');

    const effects = parseOutgoingEffects(deception);

    expect(effects).toEqual([
      {
        action: 'search',
        from: ['Deck'],
        spec: { raw: '"Azamina" card', archetype: 'Azamina', kind: 'card' },
        sentence:
          'You can Tribute 1 monster from your hand or field; add 1 "Azamina" card from your Deck to your hand.',
      },
    ]);
  });

  it('returns no effects for a Normal Monster with flavor-only text (Dark Magician)', () => {
    const darkMagician = fixtureCard('Dark Magician');

    expect(parseOutgoingEffects(darkMagician)).toEqual([]);
  });

  it('parses a frame-word search spec and a bare monster-kind summon spec (Cyberse Contract Witch)', () => {
    const cyberseContractWitch = fixtureCard('Cyberse Contract Witch');

    const effects = parseOutgoingEffects(cyberseContractWitch);

    expect(effects).toContainEqual({
      action: 'search',
      from: ['Deck'],
      spec: { raw: 'Ritual Monster', frames: ['Ritual'], kind: 'monster' },
      sentence:
        'If this card is Link Summoned, or a monster(s) is Special Summoned to a zone(s) this card points to: You can send 1 Spell from your hand or face-up field to the GY; add 1 Ritual Monster from your Deck to your hand.',
    });
    expect(effects).toContainEqual({
      action: 'summon',
      from: ['GY'],
      spec: { raw: 'monster', kind: 'monster' },
      sentence:
        'You can target 1 Ritual, Fusion, Synchro, or Xyz Monster this card points to; Special Summon 1 monster from your GY with the same Type but a different card type (Ritual, Fusion, Synchro, or Xyz).',
    });
  });

  it('parses a "Level N or lower" window as an upper-bounded range (real "Level 4 or lower" wording, from Fabled Krus)', () => {
    const card = makeCard({
      id: 1,
      name: 'Test Level Window',
      description:
        'You can add 1 Level 4 or lower monster from your Deck to your hand.',
    });

    expect(parseOutgoingEffects(card)).toEqual([
      {
        action: 'search',
        from: ['Deck'],
        spec: {
          raw: 'Level 4 or lower monster',
          level: { max: 4 },
          kind: 'monster',
        },
        sentence:
          'You can add 1 Level 4 or lower monster from your Deck to your hand.',
      },
    ]);
  });

  it('parses a race "A or B monster" alternative', () => {
    const card = makeCard({
      id: 2,
      name: 'Test Race Alternative',
      description:
        'You can add 1 Zombie or Fiend monster from your Deck to your hand.',
    });

    expect(parseOutgoingEffects(card)).toEqual([
      {
        action: 'search',
        from: ['Deck'],
        spec: {
          raw: 'Zombie or Fiend monster',
          race: ['Zombie', 'Fiend'],
          kind: 'monster',
        },
        sentence:
          'You can add 1 Zombie or Fiend monster from your Deck to your hand.',
      },
    ]);
  });

  it('accepts an "up to N" count', () => {
    const card = makeCard({
      id: 3,
      name: 'Test Up To Count',
      description:
        'You can add up to 2 "Fire King" cards from your Deck to your hand.',
    });

    expect(parseOutgoingEffects(card)).toEqual([
      {
        action: 'search',
        from: ['Deck'],
        spec: {
          raw: '"Fire King" cards',
          archetype: 'Fire King',
          kind: 'card',
        },
        sentence:
          'You can add up to 2 "Fire King" cards from your Deck to your hand.',
      },
    ]);
  });

  it('ignores a back-reference spec ("Special Summon it") instead of emitting an effect for it', () => {
    // Constructed probe: real self-recursion text (e.g. Fabled Lurrie's
    // "Special Summon it.") never carries a leading count, so this exercises
    // the ignore-list defensively rather than reproducing one verbatim.
    const card = makeCard({
      id: 4,
      name: 'Test Back Reference',
      description: 'Special Summon 1 it from your GY.',
    });

    expect(parseOutgoingEffects(card)).toEqual([]);
  });

  it('infers kind monster from a bare unquoted frame word with no following noun', () => {
    const card = makeCard({
      id: 8,
      name: 'Test Bare Unquoted Frame',
      description: 'You can add 1 DARK Tuner from your Deck to your hand.',
    });

    expect(parseOutgoingEffects(card)).toEqual([
      {
        action: 'search',
        from: ['Deck'],
        spec: {
          raw: 'DARK Tuner',
          attribute: ['DARK'],
          frames: ['Tuner'],
          kind: 'monster',
        },
        sentence: 'You can add 1 DARK Tuner from your Deck to your hand.',
      },
    ]);
  });

  it('resolves a quoted archetype followed by a frame word and a noun (real wording pattern, "Nouvelles" Ritual Monster)', () => {
    const card = makeCard({
      id: 6,
      name: 'Test Quoted Frame Archetype',
      description:
        'You can add 1 "Nouvelles" Ritual Monster from your Deck to your hand.',
    });

    expect(parseOutgoingEffects(card)).toEqual([
      {
        action: 'search',
        from: ['Deck'],
        spec: {
          raw: '"Nouvelles" Ritual Monster',
          archetype: 'Nouvelles',
          frames: ['Ritual'],
          kind: 'monster',
        },
        sentence:
          'You can add 1 "Nouvelles" Ritual Monster from your Deck to your hand.',
      },
    ]);
  });

  it('infers kind monster from a bare frame word with no following noun (real wording pattern, "Crystron" Tuner)', () => {
    const card = makeCard({
      id: 7,
      name: 'Test Quoted Bare Frame',
      description:
        'You can add 1 "Crystron" Tuner from your Deck to your hand.',
    });

    expect(parseOutgoingEffects(card)).toEqual([
      {
        action: 'search',
        from: ['Deck'],
        spec: {
          raw: '"Crystron" Tuner',
          archetype: 'Crystron',
          frames: ['Tuner'],
          kind: 'monster',
        },
        sentence: 'You can add 1 "Crystron" Tuner from your Deck to your hand.',
      },
    ]);
  });

  it('parses a race name followed by a "-Type" suffix (real text, Zoodiac Broadbull)', () => {
    const card = makeCard({
      id: 5,
      name: 'Zoodiac Broadbull',
      description:
        'Once per turn: You can detach 1 Xyz Material from this card; add 1 Beast-Warrior-Type monster, that can be Normal Summoned/Set, from your Deck to your hand.',
    });

    expect(parseOutgoingEffects(card)).toEqual([
      {
        action: 'search',
        from: ['Deck'],
        spec: {
          raw: 'Beast-Warrior-Type monster, that can be Normal Summoned/Set,',
          race: ['Beast-Warrior'],
          kind: 'monster',
        },
        sentence:
          'Once per turn: You can detach 1 Xyz Material from this card; add 1 Beast-Warrior-Type monster, that can be Normal Summoned/Set, from your Deck to your hand.',
      },
    ]);
  });
});

describe('parseOutgoingEffects mentions specs', () => {
  it('resolves a "Spell/Trap that mentions "X"" spec to a mentions field (Dark Magical Curtain)', () => {
    const darkMagicalCurtain = fixtureCard('Dark Magical Curtain');

    const effects = parseOutgoingEffects(darkMagicalCurtain).filter(
      (effect) => effect.action === 'search',
    );

    expect(effects).toEqual([
      {
        action: 'search',
        from: ['Deck'],
        spec: {
          raw: 'Spell/Trap that mentions "Dark Magician"',
          kind: 'spell/trap',
          mentions: 'Dark Magician',
        },
        sentence:
          'Each player can Special Summon 1 DARK Spellcaster monster from their hand or Deck (but neither player can activate their effects this turn), then if you Special Summoned a monster whose original name is "Dark Magician" or "Dark Magician Girl", you can add 1 Spell/Trap that mentions "Dark Magician" from your Deck to your hand, except "Dark Magical Curtain".',
      },
    ]);
  });
});

describe('parseTargetSpec noun-reached rule', () => {
  it('discards a partially parsed attribute/race when the grammar never reaches a noun keyword or a bare frame word (constructed probe, real PSCT vocabulary: "DARK Dragon that was Special Summoned")', () => {
    const spec = parseTargetSpec('DARK Dragon that was Special Summoned');

    expect(spec).toEqual({ raw: 'DARK Dragon that was Special Summoned' });
    expect(hasStructuredField(spec)).toBe(false);
  });
});

describe('matchesSpec', () => {
  it('matches an exact name spec against the candidate name', () => {
    const spec: TargetSpec = { raw: '"Dark Magician"', name: 'Dark Magician' };

    expect(matchesSpec(makeCard({ id: 1, name: 'Dark Magician' }), spec)).toBe(
      true,
    );
    expect(
      matchesSpec(makeCard({ id: 2, name: 'Dark Magician Girl' }), spec),
    ).toBe(false);
  });

  it('matches an exact archetype spec against the candidate archetype', () => {
    const spec: TargetSpec = {
      raw: '"Sinful Spoils" Spell/Trap',
      archetype: 'Sinful Spoils',
      kind: 'spell/trap',
    };

    expect(
      matchesSpec(
        makeCard({
          id: 1,
          name: 'X',
          type: 'Spell Card',
          archetype: 'Sinful Spoils',
        }),
        spec,
      ),
    ).toBe(true);
    expect(
      matchesSpec(
        makeCard({
          id: 2,
          name: 'Y',
          type: 'Spell Card',
          archetype: 'Something Else',
        }),
        spec,
      ),
    ).toBe(false);
  });

  it('requires a non-null attribute for kind monster', () => {
    const spec: TargetSpec = { raw: 'monster', kind: 'monster' };

    expect(
      matchesSpec(
        makeCard({
          id: 1,
          name: 'A',
          type: 'Effect Monster',
          attribute: 'DARK',
        }),
        spec,
      ),
    ).toBe(true);
    expect(
      matchesSpec(
        makeCard({ id: 2, name: 'B', type: 'Spell Card', attribute: null }),
        spec,
      ),
    ).toBe(false);
  });

  it('accepts any listed attribute alternative (a DARK candidate for a LIGHT-or-DARK spec)', () => {
    const spec: TargetSpec = {
      raw: 'LIGHT or DARK monster',
      attribute: ['LIGHT', 'DARK'],
      kind: 'monster',
    };

    expect(
      matchesSpec(makeCard({ id: 1, name: 'A', attribute: 'DARK' }), spec),
    ).toBe(true);
    expect(
      matchesSpec(makeCard({ id: 2, name: 'B', attribute: 'LIGHT' }), spec),
    ).toBe(true);
    expect(
      matchesSpec(makeCard({ id: 3, name: 'C', attribute: 'FIRE' }), spec),
    ).toBe(false);
  });

  it('matches either Spell Card or Trap Card for kind spell/trap', () => {
    const spec: TargetSpec = { raw: 'Spell/Trap', kind: 'spell/trap' };

    expect(
      matchesSpec(makeCard({ id: 1, name: 'A', type: 'Spell Card' }), spec),
    ).toBe(true);
    expect(
      matchesSpec(makeCard({ id: 2, name: 'B', type: 'Trap Card' }), spec),
    ).toBe(true);
    expect(
      matchesSpec(
        makeCard({
          id: 3,
          name: 'C',
          type: 'Effect Monster',
          attribute: 'DARK',
        }),
        spec,
      ),
    ).toBe(false);
  });

  it('matches any card for kind card (unconstrained)', () => {
    const spec: TargetSpec = { raw: 'card', kind: 'card' };

    expect(
      matchesSpec(makeCard({ id: 1, name: 'A', type: 'Spell Card' }), spec),
    ).toBe(true);
    expect(
      matchesSpec(
        makeCard({
          id: 2,
          name: 'B',
          type: 'Effect Monster',
          attribute: 'DARK',
        }),
        spec,
      ),
    ).toBe(true);
  });

  it('matches a race alternative against either listed race', () => {
    const spec: TargetSpec = {
      raw: 'Zombie or Fiend monster',
      race: ['Zombie', 'Fiend'],
    };

    expect(
      matchesSpec(makeCard({ id: 1, name: 'A', race: 'Zombie' }), spec),
    ).toBe(true);
    expect(
      matchesSpec(makeCard({ id: 2, name: 'B', race: 'Fiend' }), spec),
    ).toBe(true);
    expect(
      matchesSpec(makeCard({ id: 3, name: 'C', race: 'Dragon' }), spec),
    ).toBe(false);
  });

  it('matches a Level window inclusively at both bounds', () => {
    const spec: TargetSpec = {
      raw: 'Level 4 or lower monster',
      level: { max: 4 },
    };

    expect(matchesSpec(makeCard({ id: 1, name: 'A', level: 4 }), spec)).toBe(
      true,
    );
    expect(matchesSpec(makeCard({ id: 2, name: 'B', level: 5 }), spec)).toBe(
      false,
    );
    expect(matchesSpec(makeCard({ id: 3, name: 'C', level: null }), spec)).toBe(
      false,
    );
  });

  it('requires every frame word to be present in typeline', () => {
    const spec: TargetSpec = { raw: 'Fusion Monster', frames: ['Fusion'] };

    expect(
      matchesSpec(
        makeCard({
          id: 1,
          name: 'A',
          typeline: ['Spellcaster', 'Fusion', 'Effect'],
        }),
        spec,
      ),
    ).toBe(true);
    expect(
      matchesSpec(
        makeCard({ id: 2, name: 'B', typeline: ['Spellcaster', 'Effect'] }),
        spec,
      ),
    ).toBe(false);
  });

  it("requires the candidate's own description to quote the mentioned name, independent of kind (both candidates are Spell Cards)", () => {
    const spec: TargetSpec = {
      raw: 'Spell/Trap that mentions "Dark Magician"',
      kind: 'spell/trap',
      mentions: 'Dark Magician',
    };

    expect(
      matchesSpec(
        makeCard({
          id: 1,
          name: 'Dark Magical Curtain',
          type: 'Spell Card',
          description:
            'you can add 1 Spell/Trap that mentions "Dark Magician" from your Deck to your hand.',
        }),
        spec,
      ),
    ).toBe(true);
    expect(
      matchesSpec(
        makeCard({
          id: 2,
          name: 'Some Other Spell',
          type: 'Spell Card',
          description: 'Add 1 monster from your Deck to your hand.',
        }),
        spec,
      ),
    ).toBe(false);
  });
});

describe('toSearchQuery', () => {
  it('returns an empty query for a name spec (resolved via findByName instead)', () => {
    expect(
      toSearchQuery({ raw: '"Dark Magician"', name: 'Dark Magician' }),
    ).toEqual({});
  });

  it('returns the archetype filter for an archetype spec', () => {
    expect(
      toSearchQuery({
        raw: '"Sinful Spoils" Spell/Trap',
        archetype: 'Sinful Spoils',
        kind: 'spell/trap',
      }),
    ).toEqual({
      archetype: 'Sinful Spoils',
      type: ['Spell Card', 'Trap Card'],
    });
  });

  it('returns every attribute as a candidate for kind monster with no specific attribute', () => {
    const query = toSearchQuery({ raw: 'monster', kind: 'monster' });

    expect(query.attribute).toEqual([
      'DARK',
      'EARTH',
      'LIGHT',
      'WATER',
      'WIND',
      'FIRE',
      'DIVINE',
    ]);
  });

  it('returns only the given attribute for kind monster with a specific attribute', () => {
    expect(
      toSearchQuery({
        raw: 'FIRE monster',
        attribute: ['FIRE'],
        kind: 'monster',
      }),
    ).toEqual({ attribute: ['FIRE'] });
  });

  it('returns the Spell Card type for kind spell and the Trap Card type for kind trap', () => {
    expect(toSearchQuery({ raw: 'Spell', kind: 'spell' })).toEqual({
      type: ['Spell Card'],
    });
    expect(toSearchQuery({ raw: 'Trap', kind: 'trap' })).toEqual({
      type: ['Trap Card'],
    });
  });

  it('returns the level range and race for their respective spec fields', () => {
    expect(
      toSearchQuery({
        raw: 'Level 1 FIRE monster',
        level: { min: 1, max: 1 },
        attribute: ['FIRE'],
        kind: 'monster',
      }),
    ).toEqual({ level: { min: 1, max: 1 }, attribute: ['FIRE'] });
  });

  it('maps a Fusion frame to the "fusion" frameType', () => {
    expect(
      toSearchQuery({
        raw: 'Ritual Monster',
        frames: ['Ritual'],
        kind: 'monster',
      }),
    ).toEqual({ frameType: ['ritual'], attribute: expect.any(Array) });
  });

  it('maps a Pendulum frame to both pendulum frameType variants', () => {
    const query = toSearchQuery({
      raw: 'Pendulum Monster',
      frames: ['Pendulum'],
    });

    expect(query.frameType).toEqual(
      expect.arrayContaining(['normal_pendulum', 'effect_pendulum']),
    );
  });

  it('maps a Tuner frame to a text candidate phrase, never a frameType', () => {
    const query = toSearchQuery({ raw: 'Tuner monster', frames: ['Tuner'] });

    expect(query.text).toBe('Tuner');
    expect(query.frameType).toBeUndefined();
  });

  it('returns the quoted mentioned name as a text candidate phrase, plus the kind filter', () => {
    expect(
      toSearchQuery({
        raw: 'Spell/Trap that mentions "Dark Magician"',
        kind: 'spell/trap',
        mentions: 'Dark Magician',
      }),
    ).toEqual({
      text: '"Dark Magician"',
      type: ['Spell Card', 'Trap Card'],
    });
  });
});

describe('hasStructuredField', () => {
  it('is false for a spec with only raw (nothing resolved)', () => {
    expect(hasStructuredField({ raw: 'card that mentions it' })).toBe(false);
  });

  it('is false for a bare kind "card" spec (imposes no real constraint)', () => {
    expect(hasStructuredField({ raw: 'card', kind: 'card' })).toBe(false);
  });

  it('is false for a bare kind "spell/trap" spec with no other field (kind alone is never a real constraint)', () => {
    expect(hasStructuredField({ raw: 'Spell/Trap', kind: 'spell/trap' })).toBe(
      false,
    );
  });

  it('is false for a bare kind "monster" spec with no other field', () => {
    expect(hasStructuredField({ raw: 'monster', kind: 'monster' })).toBe(false);
  });

  it('is true for an archetype + kind "spell/trap" spec (Diabellstar\'s "Sinful Spoils" Spell/Trap)', () => {
    expect(
      hasStructuredField({
        raw: '"Sinful Spoils" Spell/Trap',
        archetype: 'Sinful Spoils',
        kind: 'spell/trap',
      }),
    ).toBe(true);
  });

  it('is true for a bare frame word spec (frames narrows even with no other field, e.g. "Tuner")', () => {
    expect(
      hasStructuredField({ raw: 'Tuner', frames: ['Tuner'], kind: 'monster' }),
    ).toBe(true);
  });

  it('is true when an archetype is present, even alongside kind "card"', () => {
    expect(
      hasStructuredField({
        raw: '"Azamina" card',
        archetype: 'Azamina',
        kind: 'card',
      }),
    ).toBe(true);
  });

  it("is true for a mentions-only spec (a quoted name the candidate's own text must contain)", () => {
    expect(
      hasStructuredField({
        raw: 'card that mentions it',
        kind: 'card',
        mentions: 'Dark Magician',
      }),
    ).toBe(true);
  });
});

describe('parseOutgoingEffects Extra Deck summon verbs', () => {
  it('parses "Fusion Summon 1 Fusion Monster that mentions X as material from your Extra Deck" as a summon with a mentions spec (Branded Fusion)', () => {
    const effects = parseOutgoingEffects(extraDeckSummonCard('Branded Fusion'));

    expect(effects).toContainEqual(
      expect.objectContaining({
        action: 'summon',
        from: ['Extra Deck'],
        spec: {
          raw: 'Fusion Monster that mentions "Fallen of Albaz"',
          kind: 'monster',
          frames: ['Fusion'],
          mentions: 'Fallen of Albaz',
        },
      }),
    );
  });

  it('parses a Level window Fusion Monster summoned from the Extra Deck, ignoring the trailing "except" clause (Albion the Branded Dragon)', () => {
    const effects = parseOutgoingEffects(
      extraDeckSummonCard('Albion the Branded Dragon'),
    ).filter((effect) => effect.action === 'summon');

    expect(effects).toEqual([
      expect.objectContaining({
        from: ['Extra Deck'],
        spec: {
          raw: 'Level 8 or lower Fusion Monster',
          level: { max: 8 },
          frames: ['Fusion'],
          kind: 'monster',
        },
      }),
    ]);
  });

  it('parses "Fusion Summon 1 Level 8 or higher Fusion Monster from your Extra Deck, using monsters ..." (Blazing Cartesia, the Virtuous)', () => {
    const effects = parseOutgoingEffects(
      extraDeckSummonCard('Blazing Cartesia, the Virtuous'),
    ).filter((effect) => effect.action === 'summon');

    expect(effects).toEqual([
      expect.objectContaining({
        from: ['Extra Deck'],
        spec: {
          raw: 'Level 8 or higher Fusion Monster',
          level: { min: 8 },
          frames: ['Fusion'],
          kind: 'monster',
        },
      }),
    ]);
  });
});

describe('effectAllowsCard', () => {
  const synchro = makeCard({
    id: 1,
    name: 'Test Synchro',
    typeline: ['Spellcaster', 'Synchro', 'Effect'],
  });
  const effectFrom = (from: CardZone[]): OutgoingEffect => ({
    action: 'summon',
    from,
    spec: { raw: 'monster', kind: 'monster' },
    sentence: 's',
  });

  it('rejects an Extra Deck monster for hand/Deck-only zones but keeps it for GY, banished, field, Extra Deck, mixed and empty zones', () => {
    expect(effectAllowsCard(effectFrom(['Deck']), synchro)).toBe(false);
    expect(effectAllowsCard(effectFrom(['hand', 'Deck']), synchro)).toBe(false);
    expect(effectAllowsCard(effectFrom(['GY']), synchro)).toBe(true);
    expect(effectAllowsCard(effectFrom(['banished']), synchro)).toBe(true);
    expect(effectAllowsCard(effectFrom(['field']), synchro)).toBe(true);
    expect(effectAllowsCard(effectFrom(['Extra Deck']), synchro)).toBe(true);
    expect(effectAllowsCard(effectFrom(['Deck', 'GY']), synchro)).toBe(true);
    expect(effectAllowsCard(effectFrom([]), synchro)).toBe(true);
  });
});

describe('parseTargetSpec quoted archetype after a Level window', () => {
  it('parses `Level 5 "Madolche" monsters` into level, archetype, and kind', () => {
    expect(parseTargetSpec('Level 5 "Madolche" monsters')).toEqual({
      raw: 'Level 5 "Madolche" monsters',
      level: { min: 5, max: 5 },
      archetype: 'Madolche',
      kind: 'monster',
    });
  });

  it('parses `Level 5 "Noble Knight" monsters` the same way', () => {
    expect(parseTargetSpec('Level 5 "Noble Knight" monsters')).toMatchObject({
      level: { min: 5, max: 5 },
      archetype: 'Noble Knight',
      kind: 'monster',
    });
  });
});

describe('parseSendEffects', () => {
  const crimsonTears = makeCard({
    id: 1,
    name: 'Lacrima the Crimson Tears',
    description:
      'If this card is Normal or Special Summoned: You can send 1 "Fiendsmith" card from your Deck to the GY, except "Lacrima the Crimson Tears". During your opponent\'s turn, if this card is in your GY (Quick Effect): You can target 1 "Fiendsmith" Link Monster in your GY; shuffle this card into the Deck, and if you do, Special Summon that monster.',
  });

  it('reads a send from the Deck to the GY as a send effect', () => {
    expect(parseSendEffects(crimsonTears)).toEqual([
      {
        action: 'send',
        from: ['Deck'],
        spec: {
          raw: '"Fiendsmith" card',
          archetype: 'Fiendsmith',
          kind: 'card',
        },
        sentence:
          'If this card is Normal or Special Summoned: You can send 1 "Fiendsmith" card from your Deck to the GY, except "Lacrima the Crimson Tears".',
      },
    ]);
  });

  it('ignores a send from the hand or field, which is a cost and not a tutor', () => {
    const card = makeCard({
      id: 2,
      name: 'Cost Payer',
      description:
        'You can send 1 monster from your hand or field to the GY; draw 1 card.',
    });

    expect(parseSendEffects(card)).toEqual([]);
  });

  it('leaves parseOutgoingEffects without send effects (previous behavior)', () => {
    expect(parseOutgoingEffects(crimsonTears)).toEqual([]);
  });
});
