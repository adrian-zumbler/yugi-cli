import { describe, expect, it } from 'vitest';
import {
  conditionHolds,
  parseActivationCondition,
} from './activation-conditions.js';
import type { Card } from './card.js';

function monster(overrides: Partial<Card> & { id: number }): Card {
  return {
    name: `card ${overrides.id}`,
    type: 'Effect Monster',
    frameType: 'effect',
    humanReadableType: 'Effect Monster',
    description: '',
    race: 'Fiend',
    archetype: null,
    attribute: 'LIGHT',
    level: 4,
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
    ...overrides,
  };
}

describe('parseActivationCondition', () => {
  it('has no condition for a sentence without a trigger clause', () => {
    expect(
      parseActivationCondition(
        'Add 1 LIGHT Fiend monster from your Deck to your hand, then discard 1 card.',
      ),
    ).toEqual({
      impossible: null,
      specs: [],
      emptyBoard: false,
      unrecognized: null,
    });
  });

  it('accepts the source card own summon triggers and Main Phase timing', () => {
    for (const sentence of [
      'If this card is Normal Summoned: You can add 1 "Fabled" monster from your Deck to your hand.',
      'During the Main Phase (Quick Effect): You can Tribute this card; Special Summon 1 "Fiendsmith" monster from your hand or Deck.',
      'You can banish this card from your GY; Fusion Summon 1 "Fiendsmith" Fusion Monster from your Extra Deck.',
    ]) {
      expect(parseActivationCondition(sentence)).toEqual({
        impossible: null,
        specs: [],
        emptyBoard: false,
        unrecognized: null,
      });
    }
  });

  it('marks an opponent attack trigger as impossible during your own combo', () => {
    const condition = parseActivationCondition(
      'When an opponent\'s monster declares an attack: You can discard this card; Special Summon 1 "Galaxy-Eyes Photon Dragon" from your hand or Deck.',
    );

    expect(condition.impossible).toBe(
      "When an opponent's monster declares an attack",
    );
  });

  it('marks an opponent summon trigger as impossible', () => {
    const condition = parseActivationCondition(
      'If your opponent Special Summons a monster: You can Special Summon this card from your hand.',
    );

    expect(condition.impossible).not.toBeNull();
  });

  it('never marks a clause impossible when one of its alternatives can happen on your own turn', () => {
    for (const clause of [
      'If this card is sent to the GY by card effect, or by being destroyed by battle',
      'If this card is sent to the GY by a card effect or because it was destroyed by battle',
      'If this card is sent to the GY, except by battle',
      "During the Main Phase or your opponent's Battle Phase",
      'During your Main or Battle Phase',
      'If this card is Link Summoned, or your opponent Special Summons a monster',
      'If you gain LP, even during the Damage Step',
    ]) {
      expect(
        parseActivationCondition(
          `${clause}: You can add 1 monster from your Deck to your hand.`,
        ).impossible,
      ).toBeNull();
    }
  });

  it('marks a clause impossible when every alternative needs the opponent or a battle', () => {
    expect(
      parseActivationCondition(
        'If this card is destroyed by battle, or your opponent Special Summons a monster: You can add 1 monster from your Deck to your hand.',
      ).impossible,
    ).not.toBeNull();
  });

  it('turns "while a Synchro Monster is on the field" into a board spec', () => {
    const condition = parseActivationCondition(
      'When this card is Normal Summoned while a Synchro Monster is on the field: You can Special Summon 1 "Resonator" monster from your Deck, except "Chain Resonator".',
    );

    expect(condition.impossible).toBeNull();
    expect(condition.unrecognized).toBeNull();
    expect(condition.specs).toHaveLength(1);
    expect(condition.specs[0]?.frames).toEqual(['Synchro']);
  });

  it('turns "If you control a "Fabled" monster" into a board spec', () => {
    const condition = parseActivationCondition(
      'If you control a "Fabled" monster: You can send this card from your hand to the GY; add 1 "Fabled" monster from your Deck to your hand, except "Fabled Grimro".',
    );

    expect(condition.unrecognized).toBeNull();
    expect(condition.specs).toHaveLength(1);
    expect(condition.specs[0]?.archetype).toBe('Fabled');
  });

  it('reads "If you control no monsters" as an empty board', () => {
    const condition = parseActivationCondition(
      'If you control no monsters: You can Special Summon this card from your hand.',
    );

    expect(condition.emptyBoard).toBe(true);
    expect(condition.unrecognized).toBeNull();
  });

  it('keeps a condition it cannot classify as unrecognized', () => {
    const condition = parseActivationCondition(
      'If a Spell/Trap Card is activated in this card\'s column (except during the Damage Step): You can Special Summon 1 Level 4 or lower "Magical Musket" monster from your Deck in Defense Position.',
    );

    expect(condition.impossible).toBeNull();
    expect(condition.unrecognized).toBe(
      "If a Spell/Trap Card is activated in this card's column",
    );
  });
});

describe('conditionHolds', () => {
  const src = monster({ id: 1 });
  const synchro = monster({
    id: 2,
    type: 'Synchro Monster',
    typeline: ['Dragon', 'Synchro', 'Effect'],
  });

  it('holds a board spec only when a board monster matches it', () => {
    const condition = parseActivationCondition(
      'When this card is Normal Summoned while a Synchro Monster is on the field: You can Special Summon 1 "Resonator" monster from your Deck.',
    );

    expect(conditionHolds(condition, [src], src)).toBe(false);
    expect(conditionHolds(condition, [src, synchro], src)).toBe(true);
  });

  it('never holds an impossible condition', () => {
    const condition = parseActivationCondition(
      "When an opponent's monster declares an attack: You can discard this card; Special Summon 1 monster from your hand.",
    );

    expect(conditionHolds(condition, [src, synchro], src)).toBe(false);
  });

  it('holds an empty-board condition when nothing but the source is on the field', () => {
    const condition = parseActivationCondition(
      'If you control no monsters: You can Special Summon this card from your hand.',
    );

    expect(conditionHolds(condition, [], src)).toBe(true);
    expect(conditionHolds(condition, [src], src)).toBe(true);
    expect(conditionHolds(condition, [src, synchro], src)).toBe(false);
  });
});

describe('parseActivationCondition summon triggers', () => {
  it('treats "Normal or Special Summoned" as the card own trigger', () => {
    expect(
      parseActivationCondition(
        'If this card is Normal or Special Summoned: You can send 1 "Fiendsmith" card from your Deck to the GY, except "Lacrima the Crimson Tears".',
      ),
    ).toEqual({
      impossible: null,
      specs: [],
      emptyBoard: false,
      unrecognized: null,
    });
  });
});
