import type { Card } from '../../domain/card.js';
import { CatalogSourceError } from './catalog-source-error.js';

interface RawMiscInfo {
  formats?: unknown;
  konami_id?: unknown;
  tcg_date?: unknown;
  ocg_date?: unknown;
  has_effect?: unknown;
  md_rarity?: unknown;
  staple?: unknown;
}

interface RawBanlistInfo {
  ban_tcg?: unknown;
  ban_ocg?: unknown;
  ban_goat?: unknown;
}

interface RawCardImage {
  id?: unknown;
  image_url?: unknown;
}

interface RawCard {
  id?: unknown;
  name?: unknown;
  type?: unknown;
  frameType?: unknown;
  humanReadableCardType?: unknown;
  desc?: unknown;
  race?: unknown;
  ygoprodeck_url?: unknown;
  archetype?: unknown;
  attribute?: unknown;
  level?: unknown;
  atk?: unknown;
  def?: unknown;
  linkval?: unknown;
  linkmarkers?: unknown;
  scale?: unknown;
  pend_desc?: unknown;
  monster_desc?: unknown;
  typeline?: unknown;
  banlist_info?: RawBanlistInfo;
  misc_info?: RawMiscInfo[];
  card_images?: RawCardImage[];
}

function describeCard(dto: RawCard, index: number | undefined): string {
  if (typeof dto.id === 'number') {
    return `card ${dto.id}`;
  }
  return index === undefined
    ? 'card at unknown index'
    : `card at index ${index}`;
}

function requireNumber(
  dto: RawCard,
  field: keyof RawCard,
  index: number | undefined,
): number {
  const value = dto[field];
  if (typeof value !== 'number') {
    throw new CatalogSourceError(
      `${describeCard(dto, index)} is missing required numeric field "${field}"`,
    );
  }
  return value;
}

function requireString(
  dto: RawCard,
  field: keyof RawCard,
  index: number | undefined,
): string {
  const value = dto[field];
  if (typeof value !== 'string') {
    throw new CatalogSourceError(
      `${describeCard(dto, index)} is missing required string field "${field}"`,
    );
  }
  return value;
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [];
}

function alternateIds(
  images: RawCardImage[] | undefined,
  primaryId: number,
): number[] {
  const ids: number[] = [];
  for (const image of images ?? []) {
    if (
      typeof image.id === 'number' &&
      image.id !== primaryId &&
      !ids.includes(image.id)
    ) {
      ids.push(image.id);
    }
  }
  return ids;
}

/**
 * Maps a raw YGOPRODeck `cardinfo.php` entry into a typed {@link Card}.
 * Unknown fields (`card_sets`, `card_prices`, view/vote counters, beta
 * fields) are ignored. Throws {@link CatalogSourceError} naming the card id
 * (or its index in the source array, when the id itself is missing or
 * invalid) when a required field is missing or has the wrong type.
 */
export function parseCatalogCard(dto: unknown, index?: number): Card {
  if (typeof dto !== 'object' || dto === null) {
    throw new CatalogSourceError(
      index === undefined
        ? 'Expected a card object but received a non-object value'
        : `Expected a card object at index ${index} but received a non-object value`,
    );
  }

  const raw = dto as RawCard;

  const id = requireNumber(raw, 'id', index);
  const name = requireString(raw, 'name', index);
  const type = requireString(raw, 'type', index);
  const frameType = requireString(raw, 'frameType', index);
  const humanReadableType = requireString(raw, 'humanReadableCardType', index);
  const description = requireString(raw, 'desc', index);
  const race = requireString(raw, 'race', index);
  const ygoprodeckUrl = requireString(raw, 'ygoprodeck_url', index);

  const misc = raw.misc_info?.[0];
  const banlist = raw.banlist_info;
  const image = raw.card_images?.[0];

  return {
    id,
    name,
    type,
    frameType,
    humanReadableType,
    description,
    race,
    archetype: optionalString(raw.archetype),
    attribute: optionalString(raw.attribute),
    level: optionalNumber(raw.level),
    atk: optionalNumber(raw.atk),
    def: optionalNumber(raw.def),
    linkValue: optionalNumber(raw.linkval),
    linkMarkers: stringArray(raw.linkmarkers),
    pendulumScale: optionalNumber(raw.scale),
    pendulumDescription: optionalString(raw.pend_desc),
    monsterDescription: optionalString(raw.monster_desc),
    typeline: stringArray(raw.typeline),
    formats: stringArray(misc?.formats),
    banlist: {
      tcg: optionalString(banlist?.ban_tcg),
      ocg: optionalString(banlist?.ban_ocg),
      goat: optionalString(banlist?.ban_goat),
    },
    konamiId: optionalNumber(misc?.konami_id),
    tcgDate: optionalString(misc?.tcg_date),
    ocgDate: optionalString(misc?.ocg_date),
    hasEffect: misc?.has_effect === 1,
    mdRarity: optionalString(misc?.md_rarity),
    staple: misc?.staple === 1,
    imageUrl: optionalString(image?.image_url),
    ygoprodeckUrl,
    alternateIds: alternateIds(raw.card_images, id),
  };
}
