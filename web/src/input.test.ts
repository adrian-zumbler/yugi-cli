import { describe, expect, it } from 'vitest';
import { detectInput, parseTags } from './input.js';

describe('detectInput', () => {
  it('prefers the URL when it is non-empty', () => {
    expect(detectInput('3 Ash', '  https://ygoprodeck.com/deck/x ').url).toBe(
      'https://ygoprodeck.com/deck/x',
    );
  });

  it('detects a .ydk by its #main header', () => {
    const text = '#created by me\n#main\n123\n#extra\n456\n!side\n';
    expect(detectInput(text, '')).toEqual({ ydk: text });
  });

  it('detects a .ydk that starts with comment lines of digits', () => {
    const text = '#main\n123';
    expect(detectInput(text, '')).toEqual({ ydk: text });
  });

  it('falls back to a plain list', () => {
    expect(detectInput('3 Ash Blossom', '')).toEqual({
      list: '3 Ash Blossom',
    });
  });
});

describe('parseTags', () => {
  it('parses one Card=role per line, splitting on the last =', () => {
    expect(
      parseTags('Ash Blossom & Joyous Spring=hand_trap\n\n  Foo = brick '),
    ).toEqual({ 'Ash Blossom & Joyous Spring': 'hand_trap', Foo: 'brick' });
  });

  it('rejects a malformed line', () => {
    expect(() => parseTags('no role here')).toThrow(/Card=role/);
  });
});
