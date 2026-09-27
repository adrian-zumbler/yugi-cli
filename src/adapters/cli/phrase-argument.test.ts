import { describe, expect, it } from 'vitest';
import { phraseArgument } from './phrase-argument.js';

describe('phraseArgument', () => {
  it('returns a single word unchanged', () => {
    expect(phraseArgument('nekr*')).toBe('nekr*');
  });

  it('wraps a multi-word argument in quotes to form a phrase', () => {
    expect(phraseArgument('ritual monster')).toBe('"ritual monster"');
  });

  it('leaves an argument that is already a quoted phrase unchanged', () => {
    expect(phraseArgument('"already quoted"')).toBe('"already quoted"');
  });

  it('removes inner double quotes before wrapping a multi-word argument', () => {
    expect(phraseArgument('Add 1 "Nekroz" Spell')).toBe('"Add 1 Nekroz Spell"');
  });

  it('leaves a single word with an embedded quote unchanged (no whitespace)', () => {
    expect(phraseArgument('a"b')).toBe('a"b');
  });
});
