import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { buildFtsMatch } from '../../adapters/sqlite/fts-match.js';
import { parseCatalogCard } from '../../adapters/ygoprodeck/parse-catalog-card.js';
import type { Card } from '../../domain/card.js';
import type { SearchQuery } from '../../domain/search-query.js';
import type { CardRepository } from '../ports/card-repository.js';
import { FindInteractions } from './find-interactions.js';
import { CardNotFoundError } from './get-card.js';
import { CatalogEmptyError } from './search-cards.js';

function loadFixtureCards(file: string): Card[] {
  const path = fileURLToPath(
    new URL(`../../adapters/ygoprodeck/fixtures/${file}`, import.meta.url),
  );
  return (
    JSON.parse(readFileSync(path, 'utf8')) as { data: unknown[] }
  ).data.map((dto) => parseCatalogCard(dto));
}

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

function fakeRepository(overrides: Partial<CardRepository> = {}): {
  repository: CardRepository;
  searchCalls: SearchQuery[];
} {
  const searchCalls: SearchQuery[] = [];
  const repository: CardRepository = {
    getStoredVersion: async () => null,
    replaceAll: async () => {},
    countCards: async () => 1,
    search: async (query) => {
      searchCalls.push(query);
      return { total: 0, cards: [] };
    },
    findById: async () => null,
    findByName: async () => null,
    listAll: async () => [],
    ...overrides,
  };
  return { repository, searchCalls };
}

describe('FindInteractions', () => {
  it('resolves the source card by id', async () => {
    const card = makeCard({ id: 1, name: 'A Feint Plan', type: 'Trap Card' });
    const { repository } = fakeRepository({ findById: async () => card });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 1 });

    expect(result.card).toEqual(card);
  });

  it('resolves the source card by name', async () => {
    const card = makeCard({ id: 1, name: 'A Feint Plan', type: 'Trap Card' });
    const { repository } = fakeRepository({ findByName: async () => card });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ name: 'A Feint Plan' });

    expect(result.card).toEqual(card);
  });

  it('throws CardNotFoundError when no card matches the given id', async () => {
    const { repository } = fakeRepository({ findById: async () => null });
    const useCase = new FindInteractions({ repository });

    await expect(useCase.execute({ id: 999999999 })).rejects.toBeInstanceOf(
      CardNotFoundError,
    );
  });

  it('throws CatalogEmptyError before resolving the source, when the catalog is empty', async () => {
    const { repository, searchCalls } = fakeRepository({
      countCards: async () => 0,
    });
    const useCase = new FindInteractions({ repository });

    await expect(useCase.execute({ id: 1 })).rejects.toBeInstanceOf(
      CatalogEmptyError,
    );
    expect(searchCalls).toHaveLength(0);
  });

  it('rejects a limit outside 1..200', async () => {
    const { repository } = fakeRepository({});
    const useCase = new FindInteractions({ repository });

    await expect(useCase.execute({ id: 1, limit: 0 })).rejects.toThrow(/limit/);
    await expect(useCase.execute({ id: 1, limit: 201 })).rejects.toThrow(
      /limit/,
    );
  });

  it('returns every group even when the source has no archetype and no matching properties', async () => {
    const card = makeCard({ id: 1, name: 'A Feint Plan', type: 'Trap Card' });
    const { repository } = fakeRepository({ findById: async () => card });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 1 });

    expect(result.groups.map((g) => g.group)).toEqual([
      'mentioned_by_name',
      'mentioned_by_archetype',
      'enabled_by_properties',
      'it_searches',
      'it_summons',
      'it_sets',
      'it_requires',
    ]);
    const archetypeGroup = result.groups.find(
      (g) => g.group === 'mentioned_by_archetype',
    );
    expect(archetypeGroup).toEqual({
      group: 'mentioned_by_archetype',
      queries: [],
      total: 0,
      hits: [],
      effects: [],
      unresolved: [],
      truncated: false,
    });
  });

  it('yields an empty enabled_by_properties group for a Spell/Trap source', async () => {
    const card = makeCard({
      id: 46052429,
      name: 'Advanced Ritual Art',
      type: 'Spell Card',
      frameType: 'spell',
      race: 'Ritual',
      attribute: null,
    });
    const { repository } = fakeRepository({ findById: async () => card });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 46052429 });

    const propertiesGroup = result.groups.find(
      (g) => g.group === 'enabled_by_properties',
    );
    expect(propertiesGroup).toEqual({
      group: 'enabled_by_properties',
      queries: [],
      total: 0,
      hits: [],
      effects: [],
      unresolved: [],
      truncated: false,
    });
  });

  it('marks a group truncated when a candidate query returns the full 500-candidate pool', async () => {
    const card = makeCard({ id: 89631139, name: 'Blue-Eyes White Dragon' });
    const fiveHundredCards = Array.from({ length: 500 }, (_, i) =>
      makeCard({ id: 1000 + i, name: `Filler ${i}` }),
    );
    const { repository } = fakeRepository({
      findById: async () => card,
      search: async () => ({ total: 500, cards: fiveHundredCards }),
    });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 89631139 });

    const nameGroup = result.groups.find(
      (g) => g.group === 'mentioned_by_name',
    );
    expect(nameGroup?.truncated).toBe(true);
  });

  it('leaves a group truncated: false when a candidate query returns fewer than the 500-candidate pool', async () => {
    const card = makeCard({ id: 89631139, name: 'Blue-Eyes White Dragon' });
    const fourNinetyNineCards = Array.from({ length: 499 }, (_, i) =>
      makeCard({ id: 1000 + i, name: `Filler ${i}` }),
    );
    const { repository } = fakeRepository({
      findById: async () => card,
      search: async () => ({ total: 499, cards: fourNinetyNineCards }),
    });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 89631139 });

    const nameGroup = result.groups.find(
      (g) => g.group === 'mentioned_by_name',
    );
    expect(nameGroup?.truncated).toBe(false);
  });

  it('marks an it_* group truncated when its outgoing-effect search returns the full 500-candidate pool', async () => {
    const source = makeCard({
      id: 1,
      name: 'Some Source',
      description: 'You can Special Summon 1 DARK monster from your GY.',
    });
    const fiveHundredCards = Array.from({ length: 500 }, (_, i) =>
      makeCard({ id: 1000 + i, name: `Filler ${i}`, attribute: 'DARK' }),
    );
    const { repository } = fakeRepository({
      findById: async () => source,
      search: async () => ({ total: 500, cards: fiveHundredCards }),
    });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 1 });

    const itSummons = result.groups.find((g) => g.group === 'it_summons');
    expect(itSummons?.truncated).toBe(true);
  });

  it('returns every it_* group even when the source has no outgoing effects', async () => {
    const card = makeCard({ id: 1, name: 'A Feint Plan', type: 'Trap Card' });
    const { repository } = fakeRepository({ findById: async () => card });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 1 });

    for (const groupName of [
      'it_searches',
      'it_summons',
      'it_sets',
      'it_requires',
    ] as const) {
      const group = result.groups.find((g) => g.group === groupName);
      expect(group).toEqual({
        group: groupName,
        queries: [],
        total: 0,
        hits: [],
        effects: [],
        unresolved: [],
        truncated: false,
      });
    }
  });

  it('finds Dark Magician of Destruction under enabled_by_properties for Diabellstar, with evidence', async () => {
    const diabellstar = makeCard({
      id: 72270339,
      name: 'Diabellstar the Black Witch',
      race: 'Spellcaster',
      attribute: 'DARK',
      level: 7,
      archetype: 'Diabellstar',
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
        '"Dark Magician" + 1 LIGHT or DARK monster\r\nMust be either Fusion Summoned, or Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
    });
    const unrelatedCard = makeCard({
      id: 1,
      name: 'Unrelated Card',
      description: 'Nothing to see here.',
    });
    const { repository } = fakeRepository({
      findById: async () => diabellstar,
      search: async (query) => {
        // Both the "DARK Spellcaster" and "or higher" candidate queries
        // (among others) would surface Dark Magician of Destruction from
        // the real catalog; a fake repository ignores `query.text` and
        // always offers the same small candidate pool, since evidence
        // filtering (not the fake) is what this test exercises.
        void query;
        return {
          total: 2,
          cards: [darkMagicianOfDestruction, unrelatedCard],
        };
      },
    });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 72270339 });

    const propertiesGroup = result.groups.find(
      (g) => g.group === 'enabled_by_properties',
    );
    expect(propertiesGroup?.hits).toEqual([
      {
        card: darkMagicianOfDestruction,
        evidence: {
          sentence:
            'Must be either Fusion Summoned, or Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
          matchedProperties: ['DARK', 'Spellcaster', 'Level 6 or higher'],
        },
      },
    ]);
  });

  it('dedupes a candidate hit by multiple queries in the same group, keeping the best evidence', async () => {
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
      race: 'Spellcaster',
      description:
        'Must be either Fusion Summoned, or Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
    });
    let searchCallCount = 0;
    const { repository } = fakeRepository({
      findById: async () => diabellstar,
      search: async () => {
        searchCallCount += 1;
        return { total: 1, cards: [darkMagicianOfDestruction] };
      },
    });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 72270339 });

    const propertiesGroup = result.groups.find(
      (g) => g.group === 'enabled_by_properties',
    );
    // Every property query returned the same candidate; it must be counted
    // exactly once in the group's hits, not once per query.
    expect(propertiesGroup?.hits).toHaveLength(1);
    expect(propertiesGroup?.total).toBe(1);
    expect(searchCallCount).toBeGreaterThan(1);
  });

  it('sorts hits by matchedProperties.length desc, then name asc, and reports total before slicing to limit', async () => {
    const source = makeCard({
      id: 1,
      name: 'Source Card',
      race: 'Spellcaster',
      attribute: 'DARK',
      level: 7,
      typeline: ['Spellcaster', 'Effect'],
    });
    const weakHit = makeCard({
      id: 2,
      name: 'Zeta Weak Hit',
      description: 'This mentions a DARK monster in passing.',
    });
    const strongHit = makeCard({
      id: 3,
      name: 'Alpha Strong Hit',
      description: 'Banish 1 Level 6 or higher DARK Spellcaster monster.',
    });
    const { repository } = fakeRepository({
      findById: async () => source,
      search: async () => ({ total: 2, cards: [weakHit, strongHit] }),
    });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 1, limit: 1 });

    const propertiesGroup = result.groups.find(
      (g) => g.group === 'enabled_by_properties',
    );
    expect(propertiesGroup?.total).toBe(2);
    expect(propertiesGroup?.hits).toHaveLength(1);
    expect(propertiesGroup?.hits[0]?.card.name).toBe('Alpha Strong Hit');
  });

  it('forwards structured filters to every derived query', async () => {
    const card = makeCard({
      id: 89631139,
      name: 'Blue-Eyes White Dragon',
      archetype: 'Blue-Eyes',
    });
    const { repository, searchCalls } = fakeRepository({
      findById: async () => card,
    });
    const useCase = new FindInteractions({ repository });

    await useCase.execute({
      id: 89631139,
      filters: { frameType: ['normal'] },
    });

    expect(searchCalls.length).toBeGreaterThan(0);
    for (const call of searchCalls) {
      expect(call.frameType).toEqual(['normal']);
      expect(call.limit).toBe(500);
      expect(call.offset).toBe(0);
    }
  });

  it('never lets the source card be a hit for itself', async () => {
    const card = makeCard({
      id: 1,
      name: 'Self Referential Dragon',
      race: 'Dragon',
      attribute: 'DARK',
      description:
        'Once per turn, if this card is destroyed: activate this effect.',
    });
    const { repository } = fakeRepository({
      findById: async () => card,
      search: async () => ({ total: 1, cards: [card] }),
    });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 1 });

    for (const group of result.groups) {
      expect(group.hits).toHaveLength(0);
    }
  });

  it('builds the FTS text for a multi-word phrase as a safe quoted phrase, stripping embedded double quotes', async () => {
    const card = makeCard({
      id: 89631139,
      name: 'Blue-Eyes White Dragon',
      archetype: 'Blue-Eyes',
    });
    const { repository, searchCalls } = fakeRepository({
      findById: async () => card,
    });
    const useCase = new FindInteractions({ repository });

    await useCase.execute({ id: 89631139 });

    const nameQueryCall = searchCalls[0];
    expect(nameQueryCall?.text).toBe('"Blue-Eyes White Dragon"');
  });

  it('resolves a name-spec it_searches effect via findByName, with the effect sentence as evidence', async () => {
    const source = makeCard({
      id: 59400890,
      name: 'Dark Magician of Destruction',
      description:
        'If this card is Special Summoned: You can add 1 "Dark Magician" from your Deck to your hand.',
    });
    const darkMagician = makeCard({ id: 46986414, name: 'Dark Magician' });
    const { repository } = fakeRepository({
      findById: async () => source,
      findByName: async (name) =>
        name === 'Dark Magician' ? darkMagician : null,
    });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 59400890 });

    const itSearches = result.groups.find((g) => g.group === 'it_searches');
    expect(itSearches?.hits).toEqual([
      {
        card: darkMagician,
        evidence: {
          sentence:
            'If this card is Special Summoned: You can add 1 "Dark Magician" from your Deck to your hand.',
          matchedProperties: ['Dark Magician'],
        },
      },
    ]);
  });

  it('resolves an archetype spec via search and drops a candidate whose kind does not match (matchesSpec)', async () => {
    const source = makeCard({
      id: 72270339,
      name: 'Diabellstar the Black Witch',
      description:
        'You can Set 1 "Sinful Spoils" Spell/Trap directly from your Deck.',
    });
    const sinfulSpoilsSpell = makeCard({
      id: 1,
      name: 'Deception of the Sinful Spoils',
      type: 'Spell Card',
      archetype: 'Sinful Spoils',
    });
    const sinfulSpoilsMonster = makeCard({
      id: 2,
      name: 'Some Sinful Spoils Monster',
      type: 'Effect Monster',
      attribute: 'DARK',
      archetype: 'Sinful Spoils',
    });
    const searchCalls: SearchQuery[] = [];
    const { repository } = fakeRepository({
      findById: async () => source,
      search: async (query) => {
        searchCalls.push(query);
        return { total: 2, cards: [sinfulSpoilsSpell, sinfulSpoilsMonster] };
      },
    });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 72270339 });

    const itSets = result.groups.find((g) => g.group === 'it_sets');
    expect(itSets?.hits).toEqual([
      {
        card: sinfulSpoilsSpell,
        evidence: {
          sentence:
            'You can Set 1 "Sinful Spoils" Spell/Trap directly from your Deck.',
          matchedProperties: ['Sinful Spoils', 'spell/trap'],
        },
      },
    ]);
    const setSearchCall = searchCalls.find(
      (call) => call.archetype !== undefined,
    );
    expect(setSearchCall?.archetype).toBe('Sinful Spoils');
  });

  it('reports a genuinely bare-kind spec (no trailing mentions clause) as unresolved instead of a hit', async () => {
    const card = makeCard({
      id: 1,
      name: 'Test Bare Kind No Mentions',
      description: 'You can add 1 Spell/Trap from your Deck to your hand.',
    });
    const { repository } = fakeRepository({ findById: async () => card });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 1 });

    const itSearches = result.groups.find((g) => g.group === 'it_searches');
    expect(itSearches?.unresolved).toEqual(['Spell/Trap']);
    expect(itSearches?.hits).toEqual([]);
  });

  it('resolves both fragments of a compound "1 X or 1 Y" search effect — the quoted name via findByName, and the "mentions it" back-reference via search + matchesSpec (Dark Magician of Destruction)', async () => {
    const source = makeCard({
      id: 59400890,
      name: 'Dark Magician of Destruction',
      description:
        'If this card is Special Summoned: You can add 1 "Dark Magician" or 1 card that mentions it from your Deck to your hand.',
    });
    const darkMagician = makeCard({ id: 46986414, name: 'Dark Magician' });
    const mentionsCard = makeCard({
      id: 1,
      name: "Magician's Rod",
      description: 'lists the card "Dark Magician" in its text.',
    });
    const nonMentionsCard = makeCard({ id: 2, name: 'Unrelated Card' });
    const { repository } = fakeRepository({
      findById: async () => source,
      findByName: async (name) =>
        name === 'Dark Magician' ? darkMagician : null,
      search: async () => ({
        total: 2,
        cards: [mentionsCard, nonMentionsCard],
      }),
    });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 59400890 });

    const itSearches = result.groups.find((g) => g.group === 'it_searches');
    expect(itSearches?.effects).toHaveLength(2);
    expect(itSearches?.unresolved).toEqual([]);
    expect(itSearches?.hits.map((h) => h.card.name).sort()).toEqual([
      'Dark Magician',
      "Magician's Rod",
    ]);
  });

  it("resolves Magician's Rod real search effect via its mentions field (its bare Spell/Trap kind alone would otherwise be unresolved)", async () => {
    const magiciansRod = makeCard({
      id: 7084129,
      name: "Magician's Rod",
      description:
        'When this card is Normal Summoned: You can add 1 Spell/Trap from your Deck to your hand, that specifically lists the card "Dark Magician" in its text.',
    });
    const matchingSpellCard = makeCard({
      id: 1,
      name: 'Dark Magical Curtain',
      type: 'Spell Card',
      description:
        'you can add 1 Spell/Trap that mentions "Dark Magician" from your Deck to your hand.',
    });
    const nonMatchingSpellCard = makeCard({
      id: 2,
      name: 'Some Spell',
      type: 'Spell Card',
    });
    const { repository } = fakeRepository({
      findById: async () => magiciansRod,
      search: async () => ({
        total: 2,
        cards: [matchingSpellCard, nonMatchingSpellCard],
      }),
    });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 7084129 });

    const itSearches = result.groups.find((g) => g.group === 'it_searches');
    expect(itSearches?.unresolved).toEqual([]);
    expect(itSearches?.total).toBe(1);
    expect(itSearches?.hits).toEqual([
      {
        card: matchingSpellCard,
        evidence: {
          sentence: magiciansRod.description,
          matchedProperties: ['spell/trap', 'mentions "Dark Magician"'],
        },
      },
    ]);
  });

  it('never lets the source card be a hit for itself in an it_* group', async () => {
    const source = makeCard({
      id: 1,
      name: 'Self Referential Dragon',
      race: 'Dragon',
      attribute: 'DARK',
      description:
        'You can Special Summon 1 DARK monster from your GY, except "Self Referential Dragon".',
    });
    const { repository } = fakeRepository({
      findById: async () => source,
      search: async () => ({ total: 1, cards: [source] }),
    });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 1 });

    const itSummons = result.groups.find((g) => g.group === 'it_summons');
    expect(itSummons?.hits).toEqual([]);
  });

  it('forwards structured filters to it_* group searches', async () => {
    const source = makeCard({
      id: 1,
      name: 'Some Source',
      description: 'You can Special Summon 1 DARK monster from your GY.',
    });
    const { repository, searchCalls } = fakeRepository({
      findById: async () => source,
    });
    const useCase = new FindInteractions({ repository });

    await useCase.execute({ id: 1, filters: { format: 'TCG' } });

    const summonSearchCall = searchCalls.find(
      (call) => call.attribute !== undefined,
    );
    expect(summonSearchCall?.format).toBe('TCG');
  });

  it('finds Diabellstar under it_requires for Dark Magician of Destruction, via its in-text material clause', async () => {
    const dmod = makeCard({
      id: 59400890,
      name: 'Dark Magician of Destruction',
      description:
        'Must be either Fusion Summoned, or Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
    });
    const diabellstar = makeCard({
      id: 72270339,
      name: 'Diabellstar the Black Witch',
      race: 'Spellcaster',
      attribute: 'DARK',
      level: 7,
    });
    const unrelatedCard = makeCard({ id: 1, name: 'Unrelated Card' });
    const { repository } = fakeRepository({
      findById: async () => dmod,
      search: async () => ({
        total: 2,
        cards: [diabellstar, unrelatedCard],
      }),
    });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 59400890 });

    const itRequires = result.groups.find((g) => g.group === 'it_requires');
    expect(itRequires?.hits).toEqual([
      {
        card: diabellstar,
        evidence: {
          sentence:
            'Must be either Fusion Summoned, or Special Summoned (from your Extra Deck) during the turn a Spell Card or effect is activated, by banishing 1 Level 6 or higher DARK Spellcaster monster you control as material.',
          matchedProperties: ['DARK', 'Spellcaster', 'Level 6 or higher'],
        },
      },
    ]);
  });

  it('reports a generic material requirement (kind alone) as unresolved instead of a hit', async () => {
    const card = makeCard({
      id: 37458564,
      name: 'Cyberse Contract Witch',
      typeline: ['Cyberse', 'Link', 'Effect'],
      description: '2 monsters with the same Type',
    });
    const { repository } = fakeRepository({ findById: async () => card });
    const useCase = new FindInteractions({ repository });

    const result = await useCase.execute({ id: 37458564 });

    const itRequires = result.groups.find((g) => g.group === 'it_requires');
    expect(itRequires?.unresolved).toEqual(['monsters with the same Type']);
    expect(itRequires?.hits).toEqual([]);
  });

  describe('FTS safety of the derived query text against a real FTS5 table', () => {
    // The card name is untrusted, catalog-sourced text; a name containing
    // FTS-special characters (an embedded double quote, a bare asterisk, a
    // colon) must never make it into an `fts5: syntax error`, the same
    // guarantee `buildFtsMatch` itself already gives for arbitrary input
    // (see `fts-match.test.ts`'s "crash safety" suite) — this proves it
    // holds end to end for the text `FindInteractions` actually builds.
    let db: Database.Database;

    afterEach(() => {
      db?.close();
    });

    it('does not raise an fts5 syntax error for a card name with embedded quotes and special characters', async () => {
      const adversarialName = 'Ma"licious* Dragon: The "Chosen" One';
      const card = makeCard({ id: 1, name: adversarialName });
      const { repository, searchCalls } = fakeRepository({
        findById: async () => card,
      });
      const useCase = new FindInteractions({ repository });

      await useCase.execute({ id: 1 });

      const nameQueryText = searchCalls[0]?.text;
      expect(nameQueryText).toBeDefined();

      db = new Database(':memory:');
      db.exec(
        "create virtual table t using fts5(body, tokenize='porter unicode61 remove_diacritics 2');",
      );
      db.prepare('insert into t (rowid, body) values (1, ?)').run(
        adversarialName,
      );

      const expression = buildFtsMatch(nameQueryText as string);
      expect(() => {
        db.prepare('select rowid from t where t match ?').all(expression);
      }).not.toThrow();
    });
  });

  describe('zone precision of the it_* groups', () => {
    const fixtureCards = [
      ...loadFixtureCards('extra-deck-summon-sample.json'),
      ...loadFixtureCards('synchro-material-sample.json'),
    ];
    const byName = (name: string): Card => {
      const card = fixtureCards.find((c) => c.name === name);
      if (!card) {
        throw new Error(`Fixture card not found: ${name}`);
      }
      return card;
    };

    it('never reports an Extra Deck monster as a hit of a Deck search (Familiar-Possessed - Dharc must not search Ecclesia and the Dark Dragon)', async () => {
      const dharc = byName('Familiar-Possessed - Dharc');
      const ecclesia = byName('Ecclesia and the Dark Dragon');
      const { repository } = fakeRepository({
        findById: async () => dharc,
        search: async () => ({ total: 1, cards: [ecclesia] }),
      });
      const useCase = new FindInteractions({ repository });

      const result = await useCase.execute({ id: dharc.id });

      const itSearches = result.groups.find((g) => g.group === 'it_searches');
      expect(itSearches?.hits).toEqual([]);
    });
  });
});
