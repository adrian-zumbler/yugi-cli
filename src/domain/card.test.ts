import { describe, expect, it } from 'vitest';
import { BAN_STATUSES, CARD_ATTRIBUTES, CARD_FORMATS } from './card.js';

describe('card constants', () => {
  it('CARD_ATTRIBUTES lists the seven known monster attributes', () => {
    expect(CARD_ATTRIBUTES).toEqual([
      'DARK',
      'EARTH',
      'LIGHT',
      'WATER',
      'WIND',
      'FIRE',
      'DIVINE',
    ]);
  });

  it('BAN_STATUSES lists the three known banlist statuses', () => {
    expect(BAN_STATUSES).toEqual(['Forbidden', 'Limited', 'Semi-Limited']);
  });

  it('CARD_FORMATS lists the nine known play formats', () => {
    expect(CARD_FORMATS).toEqual([
      'TCG',
      'OCG',
      'Master Duel',
      'Duel Links',
      'Speed Duel',
      'Common Charity',
      'Edison',
      'GOAT',
      'OCG GOAT',
    ]);
  });
});
