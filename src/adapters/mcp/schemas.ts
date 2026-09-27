import { z } from 'zod';
import type { Card } from '../../domain/card.js';

/**
 * Zod raw shape (a plain `{ key: ZodType }` object, per the MCP SDK's
 * `ZodRawShapeCompat`) mirroring {@link Card} field-for-field. Exported as a
 * shape (not a `z.object(...)`) so it can be used directly as a tool's
 * `outputSchema` (`get_card`) or nested inside another schema
 * (`search_cards`, `ask_question`).
 */
export const cardShape = {
  id: z.number().int(),
  name: z.string(),
  type: z.string(),
  frameType: z.string(),
  humanReadableType: z.string(),
  description: z.string(),
  race: z.string(),
  archetype: z.string().nullable(),
  attribute: z.string().nullable(),
  level: z.number().int().nullable(),
  atk: z.number().int().nullable(),
  def: z.number().int().nullable(),
  linkValue: z.number().int().nullable(),
  linkMarkers: z.array(z.string()),
  pendulumScale: z.number().int().nullable(),
  pendulumDescription: z.string().nullable(),
  monsterDescription: z.string().nullable(),
  typeline: z.array(z.string()),
  formats: z.array(z.string()),
  banlist: z.object({
    tcg: z.string().nullable(),
    ocg: z.string().nullable(),
    goat: z.string().nullable(),
  }),
  konamiId: z.number().int().nullable(),
  tcgDate: z.string().nullable(),
  ocgDate: z.string().nullable(),
  hasEffect: z.boolean(),
  mdRarity: z.string().nullable(),
  staple: z.boolean(),
  imageUrl: z.string().nullable(),
  ygoprodeckUrl: z.string(),
};

/**
 * `z.ZodType<Card>` annotation: a compile-time check that `cardShape` stays
 * structurally identical to the real `Card` interface, so this schema is
 * derived from and asserted against the domain type instead of the other
 * way around (a change to `Card` that isn't mirrored here fails to compile).
 */
export const cardSchema: z.ZodType<Card> = z.object(cardShape);

export const catalogVersionSchema = z.object({
  version: z.string(),
  updatedAt: z.string(),
});

export const vectorIndexStatusSchema = z.object({
  modelId: z.string(),
  dimensions: z.number().int(),
  count: z.number().int(),
  catalogVersion: catalogVersionSchema,
});

/** Shared inclusive numeric range shape (`NumericRange`): either bound may be omitted. */
export const numericRangeShape = {
  min: z.number().int().optional(),
  max: z.number().int().optional(),
};

/**
 * The structured filter fields shared by `search_cards` and `ask_question`,
 * matching `SearchQuery`'s filter fields one-for-one so a tool's parsed
 * arguments (minus its own text/limit/offset fields) can be spread directly
 * into a `Partial<SearchQuery>`.
 */
export const searchFiltersShape = {
  type: z.array(z.string()).optional(),
  frameType: z.array(z.string()).optional(),
  race: z.array(z.string()).optional(),
  attribute: z.array(z.string()).optional(),
  archetype: z.string().optional(),
  format: z.string().optional(),
  banTcg: z.string().optional(),
  banOcg: z.string().optional(),
  level: z.object(numericRangeShape).optional(),
  atk: z.object(numericRangeShape).optional(),
  def: z.object(numericRangeShape).optional(),
  linkValue: z.object(numericRangeShape).optional(),
  pendulumScale: z.object(numericRangeShape).optional(),
  hasEffect: z.boolean().optional(),
};

export const catalogStatusOutputShape = {
  remote: catalogVersionSchema,
  local: z
    .object({
      version: catalogVersionSchema,
      cardCount: z.number().int(),
    })
    .nullable(),
  state: z.enum(['not-synced', 'up-to-date', 'outdated']),
  vectors: vectorIndexStatusSchema.nullable(),
};

export const searchCardsInputShape = {
  text: z.string().optional(),
  name: z.string().optional(),
  ...searchFiltersShape,
  limit: z.number().int().min(1).max(200).optional(),
  offset: z.number().int().min(0).optional(),
};

export const searchCardsOutputShape = {
  total: z.number().int(),
  cards: z.array(cardSchema),
  offset: z.number().int(),
  count: z.number().int(),
};

export const getCardInputShape = {
  id: z.number().int().optional(),
  name: z.string().optional(),
};

export const catalogSyncInputShape = {
  force: z.boolean().optional(),
};

export const catalogSyncOutputShape = {
  status: z.enum(['synced', 'skipped']),
  version: catalogVersionSchema,
  cardCount: z.number().int(),
  durationMs: z.number(),
  indexStale: z.boolean(),
};

export const catalogIndexInputShape = {
  force: z.boolean().optional(),
};

export const catalogIndexOutputShape = {
  status: z.enum(['indexed', 'skipped']),
  modelId: z.string(),
  dimensions: z.number().int(),
  cardCount: z.number().int(),
  durationMs: z.number(),
};

export const askQuestionInputShape = {
  question: z.string(),
  limit: z.number().int().min(1).max(50).optional(),
  ...searchFiltersShape,
};

export const askQuestionOutputShape = {
  question: z.string(),
  modelId: z.string(),
  cards: z.array(
    z.object({
      card: cardSchema,
      score: z.number(),
      vectorRank: z.number().int().nullable(),
      textRank: z.number().int().nullable(),
    }),
  ),
};
