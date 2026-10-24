/**
 * A single Yu-Gi-Oh! card as mirrored from the YGOPRODeck catalog.
 *
 * Fields map to the YGOPRODeck `cardinfo.php` response shape (see
 * `src/adapters/ygoprodeck/parse-catalog-card.ts`), narrowed to the
 * attributes deck analysis needs. `card_sets`, `card_prices`, view/vote
 * counters, and beta-name fields are intentionally not persisted.
 */
export interface Card {
  id: number;
  name: string;
  type: string; // API `type`, e.g. "Effect Monster"
  frameType: string; // API `frameType`, e.g. "effect"
  humanReadableType: string; // API `humanReadableCardType`
  description: string; // API `desc`
  race: string;
  archetype: string | null;
  attribute: string | null;
  level: number | null;
  atk: number | null;
  def: number | null;
  linkValue: number | null; // API `linkval`
  linkMarkers: string[]; // API `linkmarkers`, [] when absent
  pendulumScale: number | null; // API `scale`
  pendulumDescription: string | null; // API `pend_desc`
  monsterDescription: string | null; // API `monster_desc`
  typeline: string[]; // [] when absent
  formats: string[]; // misc_info[0].formats, [] when absent
  banlist: { tcg: string | null; ocg: string | null; goat: string | null };
  konamiId: number | null;
  tcgDate: string | null; // YYYY-MM-DD
  ocgDate: string | null;
  hasEffect: boolean; // misc_info[0].has_effect === 1
  mdRarity: string | null;
  staple: boolean; // misc_info[0].staple === 1 (absent -> false)
  imageUrl: string | null; // card_images[0].image_url
  ygoprodeckUrl: string;
  alternateIds: number[]; // card_images[].id excluding `id`, [] when none
}

/**
 * Known monster attributes observed in the YGOPRODeck catalog. Documents
 * expected values; the parser does not enforce membership since the API may
 * introduce new attributes.
 */
export const CARD_ATTRIBUTES = [
  'DARK',
  'EARTH',
  'LIGHT',
  'WATER',
  'WIND',
  'FIRE',
  'DIVINE',
] as const;

/**
 * Known banlist statuses (`banlist_info.ban_tcg` / `ban_ocg` / `ban_goat`).
 */
export const BAN_STATUSES = ['Forbidden', 'Limited', 'Semi-Limited'] as const;

/**
 * Known play formats (`misc_info[0].formats`).
 */
export const CARD_FORMATS = [
  'TCG',
  'OCG',
  'Master Duel',
  'Duel Links',
  'Speed Duel',
  'Common Charity',
  'Edison',
  'GOAT',
  'OCG GOAT',
] as const;
