import { describe, expect, it } from 'vitest';
import { extractQuestionTerms } from './question-terms.js';

describe('extractQuestionTerms', () => {
  it('extracts the Spanish example, dropping stopwords and short tokens', () => {
    expect(
      extractQuestionTerms(
        'Dame las cartas que puedan buscar un ritual level 8 a la mano',
      ),
    ).toEqual(['buscar', 'ritual', 'level', '8', 'mano']);
  });

  it('extracts the English example, dropping stopwords and short tokens', () => {
    expect(
      extractQuestionTerms(
        'Which cards can add a Level 8 Ritual Monster to the hand?',
      ),
    ).toEqual(['add', 'level', '8', 'ritual', 'monster', 'hand']);
  });

  it('keeps accented letters as part of a token, not splitting on them', () => {
    expect(extractQuestionTerms('negar la invocación de un monstruo')).toEqual([
      'negar',
      'invocación',
      'monstruo',
    ]);
  });

  it('returns an empty array when only stopwords/short tokens remain', () => {
    expect(extractQuestionTerms('dame las')).toEqual([]);
  });

  it('returns an empty array for empty or whitespace-only input', () => {
    expect(extractQuestionTerms('')).toEqual([]);
    expect(extractQuestionTerms('   ')).toEqual([]);
  });

  it('keeps a purely numeric token even when shorter than 3 characters', () => {
    expect(extractQuestionTerms('level 8 dragon')).toEqual([
      'level',
      '8',
      'dragon',
    ]);
    expect(extractQuestionTerms('8')).toEqual(['8']);
  });

  it('drops a short non-numeric token (1-2 characters)', () => {
    expect(extractQuestionTerms('a la mano de un dragon')).toEqual([
      'mano',
      'dragon',
    ]);
  });

  it('keeps real game vocabulary that doubles as an everyday word (e.g. "search", "add", "destroy")', () => {
    expect(
      extractQuestionTerms('search and add and destroy the monster'),
    ).toEqual(['search', 'add', 'destroy', 'monster']);
  });

  it('lowercases tokens', () => {
    expect(extractQuestionTerms('RITUAL Monster')).toEqual([
      'ritual',
      'monster',
    ]);
  });
});
