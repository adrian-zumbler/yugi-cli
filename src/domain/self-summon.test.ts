import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { gySummonOf, selfSummonOf } from './self-summon.js';

function monster(description: string): Card {
  return {
    id: 1,
    name: 'card',
    type: 'Effect Monster',
    frameType: 'effect',
    humanReadableType: 'Effect Monster',
    description,
    race: 'Fiend',
    archetype: null,
    attribute: 'LIGHT',
    level: 1,
    atk: null,
    def: null,
    linkValue: null,
    linkMarkers: [],
    pendulumScale: null,
    pendulumDescription: null,
    monsterDescription: null,
    typeline: ['Fiend', 'Effect'],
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
  };
}

describe('selfSummonOf', () => {
  it('reads a discard trigger that Special Summons the card itself', () => {
    const self = selfSummonOf(
      monster('If this card is discarded to the GY: Special Summon it.'),
    );

    expect(self?.trigger).toBe('discard');
    expect(self?.condition.impossible).toBeNull();
  });

  it('reads a Special Summon from the hand with its board condition', () => {
    const self = selfSummonOf(
      monster(
        'If you control no monsters, you can Special Summon this card (from your hand).',
      ),
    );

    expect(self?.trigger).toBe('hand');
    expect(self?.condition.emptyBoard).toBe(true);
  });

  it('reads a trigger that Special Summons the card from the hand', () => {
    const self = selfSummonOf(
      monster(
        'If you control a "Fabled" monster: You can Special Summon this card from your hand.',
      ),
    );

    expect(self?.trigger).toBe('hand');
    expect(self?.condition.specs[0]?.archetype).toBe('Fabled');
  });

  it('ignores a self summon that needs the opponent to act', () => {
    expect(
      selfSummonOf(
        monster(
          "When an opponent's monster declares an attack: You can Special Summon this card from your hand.",
        ),
      ),
    ).toBeNull();
  });

  it('ignores a self summon whose condition cannot be confirmed', () => {
    expect(
      selfSummonOf(
        monster(
          'If a Trap Card is activated (except during the Damage Step): You can Special Summon this card from your hand.',
        ),
      ),
    ).toBeNull();
  });

  it("ignores a summon onto the opponent's field", () => {
    expect(
      selfSummonOf(
        monster(
          "During your Main Phase: You can Special Summon this card from your hand to your opponent's field in face-down Defense Position.",
        ),
      ),
    ).toBeNull();
  });

  it('ignores a revival from the GY', () => {
    expect(
      selfSummonOf(
        monster(
          'If this card is in your GY: You can banish 1 card from your GY; Special Summon this card.',
        ),
      ),
    ).toBeNull();
  });

  it('ignores Spells and Traps', () => {
    expect(
      selfSummonOf({
        ...monster('If this card is discarded to the GY: Special Summon it.'),
        attribute: null,
      }),
    ).toBeNull();
  });
});

describe('gySummonOf', () => {
  it('reads a GY revival with its cost paid by another monster in the GY', () => {
    const revival = gySummonOf(
      monster(
        'You can discard this card; add 1 "Fiendsmith" Spell/Trap from your Deck to your hand. If this card is in your GY: You can shuffle 1 other LIGHT Fiend monster from your GY into the Deck/Extra Deck; Special Summon this card.',
      ),
    );

    expect(revival?.cost).toEqual({
      raw: 'LIGHT Fiend monster',
      attribute: ['LIGHT'],
      race: ['Fiend'],
      kind: 'monster',
    });
    expect(revival?.sentence).toBe(
      'If this card is in your GY: You can shuffle 1 other LIGHT Fiend monster from your GY into the Deck/Extra Deck; Special Summon this card.',
    );
  });

  it('reads a GY revival without a cost', () => {
    const revival = gySummonOf(
      monster('If this card is in your GY: You can Special Summon this card.'),
    );

    expect(revival?.cost).toBeNull();
  });

  it('is null when the GY effect summons another card on the opponent turn', () => {
    expect(
      gySummonOf(
        monster(
          'If this card is Normal or Special Summoned: You can send 1 "Fiendsmith" card from your Deck to the GY, except "Lacrima the Crimson Tears". During your opponent\'s turn, if this card is in your GY (Quick Effect): You can target 1 "Fiendsmith" Link Monster in your GY; shuffle this card into the Deck, and if you do, Special Summon that monster.',
        ),
      ),
    ).toBeNull();
  });

  it('is null when the cost is not one it can check (fail closed)', () => {
    expect(
      gySummonOf(
        monster(
          'If this card is in your GY: You can pay 1000 LP; Special Summon this card.',
        ),
      ),
    ).toBeNull();
  });
});
