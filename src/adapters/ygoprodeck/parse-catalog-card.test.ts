import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCatalogCard } from './parse-catalog-card.js';
import { CatalogSourceError } from './ygoprodeck-catalog-source.js';

interface FixtureCard {
  id: number;
  name: string;
  [key: string]: unknown;
}

const fixturePath = fileURLToPath(
  new URL('./fixtures/catalog-sample.json', import.meta.url),
);
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as {
  data: FixtureCard[];
};

function fixtureCard(id: number): FixtureCard {
  const card = fixture.data.find((entry) => entry.id === id);
  if (!card) {
    throw new Error(`fixture card ${id} not found`);
  }
  return card;
}

describe('parseCatalogCard', () => {
  it('collects alternate-art ids from card_images, excluding the primary id', () => {
    const card = parseCatalogCard(fixtureCard(89631139));

    expect(card.id).toBe(89631139);
    expect(card.alternateIds).toEqual([
      89631140, 89631141, 89631142, 89631143, 89631144, 89631145, 89631146,
    ]);
  });

  it('returns an empty alternateIds list for a single-image card', () => {
    expect(parseCatalogCard(fixtureCard(4731783)).alternateIds).toEqual([]);
  });

  it('maps a Link monster, including link fields and null def/level', () => {
    const dto = fixtureCard(4731783);

    const card = parseCatalogCard(dto);

    expect(card.id).toBe(4731783);
    expect(card.name).toBe('A Bao A Qu, the Lightless Shadow');
    expect(card.type).toBe('Link Monster');
    expect(card.frameType).toBe('link');
    expect(card.def).toBeNull();
    expect(card.level).toBeNull();
    expect(card.linkValue).toBe(4);
    expect(card.linkMarkers).toEqual([
      'Left',
      'Right',
      'Bottom-Left',
      'Bottom-Right',
    ]);
    expect(card.pendulumScale).toBeNull();
    expect(card.pendulumDescription).toBeNull();
    expect(card.monsterDescription).toBeNull();
    expect(card.archetype).toBeNull();
    expect(card.typeline).toEqual(['Fiend', 'Link', 'Effect']);
  });

  it('maps a Pendulum Effect monster, including scale and both descriptions', () => {
    const dto = fixtureCard(15308295);

    const card = parseCatalogCard(dto);

    expect(card.name).toBe('Abyss Actor - Comic Relief');
    expect(card.type).toBe('Pendulum Effect Monster');
    expect(card.frameType).toBe('effect_pendulum');
    expect(card.archetype).toBe('Abyss Actor');
    expect(card.pendulumScale).toBe(8);
    expect(card.pendulumDescription).toContain(
      'switch control of both monsters',
    );
    expect(card.monsterDescription).toContain('no battle damage from attacks');
    expect(card.linkValue).toBeNull();
    expect(card.linkMarkers).toEqual([]);
  });

  it('maps a Normal monster, defaulting link and pendulum fields to null/empty', () => {
    const dto = fixtureCard(89631139);

    const card = parseCatalogCard(dto);

    expect(card.name).toBe('Blue-Eyes White Dragon');
    expect(card.type).toBe('Normal Monster');
    expect(card.frameType).toBe('normal');
    expect(card.archetype).toBe('Blue-Eyes');
    expect(card.attribute).toBe('LIGHT');
    expect(card.level).toBe(8);
    expect(card.atk).toBe(3000);
    expect(card.def).toBe(2500);
    expect(card.linkValue).toBeNull();
    expect(card.linkMarkers).toEqual([]);
    expect(card.pendulumScale).toBeNull();
    expect(card.banlist).toEqual({ tcg: null, ocg: null, goat: null });
    expect(card.hasEffect).toBe(false);
    expect(card.staple).toBe(false);
  });

  it('maps an Effect monster with an archetype and a two-format banlist status', () => {
    const dto = fixtureCard(62320425);

    const card = parseCatalogCard(dto);

    expect(card.name).toBe('Agido the Ancient Sentinel');
    expect(card.type).toBe('Effect Monster');
    expect(card.archetype).toBe('Exchange of the Spirit');
    expect(card.banlist).toEqual({
      tcg: 'Forbidden',
      ocg: 'Forbidden',
      goat: null,
    });
    expect(card.hasEffect).toBe(true);
    expect(card.mdRarity).toBe('Super Rare');
    expect(card.konamiId).toBe(17606);
    expect(card.tcgDate).toBe('2022-11-03');
    expect(card.ocgDate).toBe('2022-05-21');
    expect(card.formats).toEqual(['TCG', 'OCG', 'Master Duel']);
  });

  it('maps a Ritual Spell card, with race carrying the spell subtype', () => {
    const dto = fixtureCard(51124303);

    const card = parseCatalogCard(dto);

    expect(card.name).toBe('Nekroz Kaleidoscope');
    expect(card.type).toBe('Spell Card');
    expect(card.humanReadableType).toBe('Ritual Spell');
    expect(card.race).toBe('Ritual');
    expect(card.archetype).toBe('Nekroz');
    expect(card.attribute).toBeNull();
    expect(card.level).toBeNull();
  });

  it('maps a Trap card', () => {
    const dto = fixtureCard(68170903);

    const card = parseCatalogCard(dto);

    expect(card.name).toBe('A Feint Plan');
    expect(card.type).toBe('Trap Card');
    expect(card.humanReadableType).toBe('Normal Trap');
    expect(card.race).toBe('Normal');
    expect(card.archetype).toBeNull();
  });

  it('maps a Skill card, with race carrying the skill character', () => {
    const dto = fixtureCard(300302022);

    const card = parseCatalogCard(dto);

    expect(card.name).toBe('Ancient Fusion');
    expect(card.type).toBe('Skill Card');
    expect(card.frameType).toBe('skill');
    expect(card.race).toBe('Dr. Vellian C');
    expect(card.archetype).toBe('Fusion');
    expect(card.tcgDate).toBe('2022-03-17');
    expect(card.ocgDate).toBeNull();
  });

  it('maps a Token', () => {
    const dto = fixtureCard(44052075);

    const card = parseCatalogCard(dto);

    expect(card.name).toBe('Ancient Gear Token');
    expect(card.type).toBe('Token');
    expect(card.frameType).toBe('token');
    expect(card.race).toBe('Machine');
    expect(card.archetype).toBe('Ancient Gear');
  });

  it('ignores unknown fields such as card_sets and card_prices', () => {
    const dto = fixtureCard(89631139);
    expect(dto.card_sets).toBeDefined();
    expect(dto.card_prices).toBeDefined();

    const card = parseCatalogCard(dto);

    expect(card).not.toHaveProperty('card_sets');
    expect(card).not.toHaveProperty('card_prices');
    expect(card.imageUrl).toBe(
      'https://images.ygoprodeck.com/images/cards/89631139.jpg',
    );
  });

  it('throws CatalogSourceError naming the card id when a required field is missing', () => {
    const dto = { ...fixtureCard(89631139) };
    delete dto.race;

    expect(() => parseCatalogCard(dto)).toThrow(CatalogSourceError);
    expect(() => parseCatalogCard(dto)).toThrow(/89631139/);
  });

  it('throws CatalogSourceError naming the index when the id itself is missing', () => {
    const dto: Record<string, unknown> = { ...fixtureCard(89631139) };
    delete dto.id;

    expect(() => parseCatalogCard(dto, 3)).toThrow(CatalogSourceError);
    expect(() => parseCatalogCard(dto, 3)).toThrow(/index 3/);
  });
});
