/**
 * Function words and question meta-words dropped from a natural-language
 * question before it becomes the FTS OR-leg's search terms: English and
 * Spanish articles, prepositions, pronouns, common auxiliary/copula verb
 * forms, conjunctions, and phrasing such as "which cards can..." / "dame
 * las cartas que...". Deliberately excludes real Yu-Gi-Oh vocabulary that
 * happens to double as an everyday word (e.g. "search", "add", "destroy").
 */
export const QUESTION_STOPWORDS: ReadonlySet<string> = new Set([
  // English question meta-words.
  'cards',
  'card',
  'show',
  'give',
  'list',
  'find',
  'which',
  'what',
  'that',
  'this',
  'these',
  'those',
  'can',
  'could',
  'would',
  'should',
  'there',
  'here',
  'please',
  'want',
  'need',
  // English articles, prepositions, pronouns, conjunctions, auxiliaries.
  'the',
  'and',
  'but',
  'not',
  'for',
  'with',
  'from',
  'into',
  'onto',
  'about',
  'your',
  'you',
  'its',
  'his',
  'her',
  'their',
  'them',
  'they',
  'are',
  'was',
  'were',
  'been',
  'being',
  'has',
  'have',
  'had',
  'does',
  'did',
  // Spanish question meta-words.
  'dame',
  'cartas',
  'carta',
  'muéstrame',
  'muestra',
  'lista',
  'listar',
  'cuáles',
  'cuál',
  'puedan',
  'pueden',
  'puede',
  'quiero',
  'necesito',
  // Spanish articles, prepositions, pronouns, conjunctions, auxiliaries.
  'que',
  'con',
  'sin',
  'para',
  'por',
  'como',
  'una',
  'uno',
  'unos',
  'unas',
  'los',
  'las',
  'del',
  'al',
  'sus',
  'tus',
  'mis',
  'esta',
  'este',
  'estas',
  'estos',
  'esa',
  'ese',
  'esas',
  'esos',
  'son',
  'está',
  'están',
  'ser',
  'estar',
  'tiene',
  'tienen',
  'hay',
]);

const MIN_TOKEN_LENGTH = 3;
const NUMERIC_TOKEN = /^\d+$/;
/** Unicode-aware: sequences of letters (including accented ones) or digits. */
const TOKEN_PATTERN = /[\p{L}\p{N}]+/gu;

/**
 * Turns a natural-language question into the terms fed to the FTS OR-leg of
 * hybrid retrieval: lowercased, split into letter/digit runs, with short
 * (1-2 character) non-numeric tokens and stopwords removed. A purely
 * numeric token (e.g. `8`) is always kept regardless of length.
 */
export function extractQuestionTerms(question: string): string[] {
  const tokens = question.toLowerCase().match(TOKEN_PATTERN) ?? [];

  return tokens.filter((token) => {
    if (QUESTION_STOPWORDS.has(token)) {
      return false;
    }
    if (NUMERIC_TOKEN.test(token)) {
      return true;
    }
    return token.length >= MIN_TOKEN_LENGTH;
  });
}
