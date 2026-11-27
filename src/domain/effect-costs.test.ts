import { describe, expect, it } from 'vitest';
import {
  activatesFromGy,
  costPaysSelfFromHand,
  costRemovesSelfFromField,
  monsterActsFromGy,
} from './effect-costs.js';

describe('costRemovesSelfFromField', () => {
  it('is true for a Tribute this card cost', () => {
    expect(
      costRemovesSelfFromField(
        'During the Main Phase (Quick Effect): You can Tribute this card; Special Summon 1 "Fiendsmith" monster from your hand or Deck.',
      ),
    ).toBe(true);
  });

  it('is false for a self cost paid from the GY', () => {
    expect(
      costRemovesSelfFromField(
        'You can banish this card from your GY; Fusion Summon 1 "Fiendsmith" Fusion Monster from your Extra Deck, using monsters from your hand or field.',
      ),
    ).toBe(false);
  });

  it('is false when "this card" appears only after the cost', () => {
    expect(
      costRemovesSelfFromField(
        'If this card is Normal Summoned: You can Special Summon 1 monster from your hand; Tribute this card.',
      ),
    ).toBe(false);
  });

  it('is false for a sentence without a cost', () => {
    expect(
      costRemovesSelfFromField(
        'Add 1 LIGHT Fiend monster from your Deck to your hand, then discard 1 card.',
      ),
    ).toBe(false);
  });
});

describe('activatesFromGy', () => {
  it('is true for a banish-this-card-from-your-GY cost', () => {
    expect(
      activatesFromGy(
        'You can banish this card from your GY; Fusion Summon 1 "Fiendsmith" Fusion Monster from your Extra Deck, using monsters from your hand or field.',
      ),
    ).toBe(true);
  });

  it('is false for a field cost or no cost', () => {
    expect(
      activatesFromGy(
        'During the Main Phase (Quick Effect): You can Tribute this card; Special Summon 1 "Fiendsmith" monster from your hand or Deck.',
      ),
    ).toBe(false);
    expect(
      activatesFromGy('Add 1 LIGHT Fiend monster from your Deck to your hand.'),
    ).toBe(false);
  });
});

describe('costPaysSelfFromHand', () => {
  it('is true for a discard this card cost', () => {
    expect(
      costPaysSelfFromHand(
        'You can discard this card; add 1 "Fiendsmith" Spell/Trap from your Deck to your hand.',
      ),
    ).toBe(true);
  });

  it('is true for a send this card from your hand to the GY cost', () => {
    expect(
      costPaysSelfFromHand(
        'If you control a "Fabled" monster: You can send this card from your hand to the GY; add 1 "Fabled" monster from your Deck to your hand, except "Fabled Grimro".',
      ),
    ).toBe(true);
  });

  it('is false for a cost paid from the field or the GY', () => {
    expect(
      costPaysSelfFromHand(
        'During the Main Phase (Quick Effect): You can Tribute this card; Special Summon 1 "Fiendsmith" monster from your hand or Deck.',
      ),
    ).toBe(false);
    expect(
      costPaysSelfFromHand(
        'You can banish this card from your GY; Special Summon 1 "Fiendsmith" monster from your hand.',
      ),
    ).toBe(false);
  });

  it('is false when the discard is not the cost, or not this card', () => {
    expect(
      costPaysSelfFromHand(
        'Add 1 LIGHT Fiend monster from your Deck to your hand, then discard 1 card.',
      ),
    ).toBe(false);
    expect(
      costPaysSelfFromHand(
        'You can discard 1 card; Special Summon this card from your hand.',
      ),
    ).toBe(false);
  });
});

describe('monsterActsFromGy', () => {
  it('is true for an effect about being in, or sent to, the GY', () => {
    expect(
      monsterActsFromGy(
        'If this card is in your GY: You can shuffle 1 other LIGHT Fiend monster from your GY into the Deck/Extra Deck; Special Summon this card.',
      ),
    ).toBe(true);
    expect(
      monsterActsFromGy(
        'If this card is sent to the GY: You can add 1 "Fabled" monster from your Deck to your hand.',
      ),
    ).toBe(true);
  });

  it('is false for an effect that needs the card on the field', () => {
    expect(
      monsterActsFromGy(
        'When this card is Normal Summoned: You can add 1 "Chronomaly" card from your Deck to your hand.',
      ),
    ).toBe(false);
  });
});
