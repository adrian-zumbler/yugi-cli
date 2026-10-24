import type { CardRepository } from '../../application/ports/card-repository.js';
import type { Card } from '../../domain/card.js';
import { CatalogVersion } from '../../domain/catalog-version.js';
import {
  isGenericMaterial,
  parseMaterialRequirement,
} from '../../domain/material-requirements.js';
import type { SearchQuery, SearchResult } from '../../domain/search-query.js';
import type { DatabaseHandle } from './database.js';
import { buildFtsMatch } from './fts-match.js';
import { buildSearchSql } from './search-sql.js';

interface MetaRow {
  value: string;
}

interface CountRow {
  count: number;
}

export interface CardRow {
  id: number;
  name: string;
  type: string;
  frame_type: string;
  human_readable_type: string;
  description: string;
  race: string;
  archetype: string | null;
  attribute: string | null;
  level: number | null;
  atk: number | null;
  def: number | null;
  link_value: number | null;
  link_markers: string;
  pendulum_scale: number | null;
  pendulum_description: string | null;
  monster_description: string | null;
  typeline: string;
  formats: string;
  ban_tcg: string | null;
  ban_ocg: string | null;
  ban_goat: string | null;
  konami_id: number | null;
  tcg_date: string | null;
  ocg_date: string | null;
  has_effect: number;
  md_rarity: string | null;
  staple: number;
  image_url: string | null;
  ygoprodeck_url: string;
  // Absent while migrations v2-v5 read rows, before v6 adds the column.
  alternate_ids?: string;
}

export class SqliteCardRepository implements CardRepository {
  constructor(private readonly handle: DatabaseHandle) {}

  async getStoredVersion(): Promise<CatalogVersion | null> {
    const db = this.handle.open();
    const versionRow = db
      .prepare('select value from meta where key = ?')
      .get('catalog_version') as MetaRow | undefined;
    const updatedAtRow = db
      .prepare('select value from meta where key = ?')
      .get('catalog_updated_at') as MetaRow | undefined;

    if (!versionRow || !updatedAtRow) {
      return null;
    }

    return new CatalogVersion(versionRow.value, updatedAtRow.value);
  }

  async countCards(): Promise<number> {
    const db = this.handle.open();
    const row = db
      .prepare('select count(*) as count from cards')
      .get() as CountRow;

    return row.count;
  }

  async replaceAll(cards: Card[], version: CatalogVersion): Promise<void> {
    const db = this.handle.open();

    const insertCard = db.prepare(`
      insert into cards (
        id, name, type, frame_type, human_readable_type, description, race,
        archetype, attribute, level, atk, def, link_value, link_markers,
        pendulum_scale, pendulum_description, monster_description, typeline,
        formats, ban_tcg, ban_ocg, ban_goat, konami_id, tcg_date, ocg_date,
        has_effect, md_rarity, staple, image_url, ygoprodeck_url,
        generic_material, alternate_ids
      ) values (
        @id, @name, @type, @frame_type, @human_readable_type, @description,
        @race, @archetype, @attribute, @level, @atk, @def, @link_value,
        @link_markers, @pendulum_scale, @pendulum_description,
        @monster_description, @typeline, @formats, @ban_tcg, @ban_ocg,
        @ban_goat, @konami_id, @tcg_date, @ocg_date, @has_effect, @md_rarity,
        @staple, @image_url, @ygoprodeck_url, @generic_material,
        @alternate_ids
      )
    `);
    const insertAlternate = db.prepare(
      'insert or ignore into card_alternate_ids (alternate_id, card_id) values (?, ?)',
    );
    const upsertMeta = db.prepare(
      'insert into meta (key, value) values (@key, @value) on conflict (key) do update set value = @value',
    );

    const replace = db.transaction((cardsToStore: Card[]) => {
      db.prepare('delete from card_alternate_ids').run();
      db.prepare('delete from cards').run();

      for (const card of cardsToStore) {
        insertCard.run(toCardRowParams(card));
      }
      // Primary ids win: an alternate id that is also some card's own id is
      // never indexed (findById tries the exact id first anyway).
      const primaryIds = new Set(cardsToStore.map((card) => card.id));
      for (const card of cardsToStore) {
        for (const alternateId of card.alternateIds) {
          if (!primaryIds.has(alternateId)) {
            insertAlternate.run(alternateId, card.id);
          }
        }
      }

      upsertMeta.run({ key: 'catalog_version', value: version.version });
      upsertMeta.run({
        key: 'catalog_updated_at',
        value: version.updatedAt,
      });

      // Refresh the external-content FTS index to match the cards just
      // written. `replaceAll` is the only writer to `cards`, so rebuilding
      // here keeps `cards_fts` consistent without triggers.
      db.prepare("insert into cards_fts(cards_fts) values ('rebuild')").run();
    });

    replace(cards);
  }

  async search(query: SearchQuery): Promise<SearchResult> {
    const db = this.handle.open();
    const operator = query.textMode === 'any' ? 'or' : 'and';
    const matchExpression =
      query.name !== undefined
        ? buildFtsMatch(query.name, { column: 'name', operator })
        : query.text !== undefined
          ? buildFtsMatch(query.text, { operator })
          : null;

    const { count, page } = buildSearchSql(query, matchExpression);
    const countRow = db.prepare(count.sql).get(...count.params) as CountRow;
    const rows = db.prepare(page.sql).all(...page.params) as CardRow[];

    return {
      total: countRow.count,
      cards: rows.map(cardRowToCard),
    };
  }

  async findById(id: number): Promise<Card | null> {
    const db = this.handle.open();
    const row = db.prepare('select * from cards where id = ?').get(id) as
      | CardRow
      | undefined;

    if (row) {
      return cardRowToCard(row);
    }

    const viaAlternate = db
      .prepare(
        `select cards.* from card_alternate_ids
         join cards on cards.id = card_alternate_ids.card_id
         where card_alternate_ids.alternate_id = ?`,
      )
      .get(id) as CardRow | undefined;

    return viaAlternate ? cardRowToCard(viaAlternate) : null;
  }

  async findByName(name: string): Promise<Card | null> {
    const db = this.handle.open();
    const row = db
      .prepare('select * from cards where name = ? collate nocase')
      .get(name) as CardRow | undefined;

    return row ? cardRowToCard(row) : null;
  }

  async listAll(): Promise<Card[]> {
    const db = this.handle.open();
    const rows = db
      .prepare('select * from cards order by id')
      .all() as CardRow[];

    return rows.map(cardRowToCard);
  }
}

function toCardRowParams(card: Card): Record<string, unknown> {
  return {
    id: card.id,
    name: card.name,
    type: card.type,
    frame_type: card.frameType,
    human_readable_type: card.humanReadableType,
    description: card.description,
    race: card.race,
    archetype: card.archetype,
    attribute: card.attribute,
    level: card.level,
    atk: card.atk,
    def: card.def,
    link_value: card.linkValue,
    link_markers: JSON.stringify(card.linkMarkers),
    pendulum_scale: card.pendulumScale,
    pendulum_description: card.pendulumDescription,
    monster_description: card.monsterDescription,
    typeline: JSON.stringify(card.typeline),
    formats: JSON.stringify(card.formats),
    ban_tcg: card.banlist.tcg,
    ban_ocg: card.banlist.ocg,
    ban_goat: card.banlist.goat,
    konami_id: card.konamiId,
    tcg_date: card.tcgDate,
    ocg_date: card.ocgDate,
    has_effect: card.hasEffect ? 1 : 0,
    md_rarity: card.mdRarity,
    staple: card.staple ? 1 : 0,
    image_url: card.imageUrl,
    ygoprodeck_url: card.ygoprodeckUrl,
    generic_material: hasGenericMaterial(card) ? 1 : 0,
    alternate_ids: JSON.stringify(card.alternateIds),
  };
}

/** Derived index column: true when the card's material line is purely generic. */
export function hasGenericMaterial(card: Card): boolean {
  const requirement = parseMaterialRequirement(card);
  return requirement !== null && isGenericMaterial(requirement);
}

export function cardRowToCard(row: CardRow): Card {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    frameType: row.frame_type,
    humanReadableType: row.human_readable_type,
    description: row.description,
    race: row.race,
    archetype: row.archetype,
    attribute: row.attribute,
    level: row.level,
    atk: row.atk,
    def: row.def,
    linkValue: row.link_value,
    linkMarkers: JSON.parse(row.link_markers) as string[],
    pendulumScale: row.pendulum_scale,
    pendulumDescription: row.pendulum_description,
    monsterDescription: row.monster_description,
    typeline: JSON.parse(row.typeline) as string[],
    formats: JSON.parse(row.formats) as string[],
    banlist: {
      tcg: row.ban_tcg,
      ocg: row.ban_ocg,
      goat: row.ban_goat,
    },
    konamiId: row.konami_id,
    tcgDate: row.tcg_date,
    ocgDate: row.ocg_date,
    hasEffect: row.has_effect === 1,
    mdRarity: row.md_rarity,
    staple: row.staple === 1,
    imageUrl: row.image_url,
    ygoprodeckUrl: row.ygoprodeck_url,
    alternateIds: JSON.parse(row.alternate_ids ?? '[]') as number[],
  };
}
