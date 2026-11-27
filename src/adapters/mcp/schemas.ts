import { z } from 'zod';
import type { AnalyzeDeckResult } from '../../application/use-cases/analyze-deck.js';
import type { BuildCardGraphResult } from '../../application/use-cases/build-card-graph.js';
import type {
  FindInteractionsResult,
  InteractionGroupResult,
  InteractionHit,
} from '../../application/use-cases/find-interactions.js';
import type { FindPathsResult } from '../../application/use-cases/find-paths.js';
import type { Card } from '../../domain/card.js';
import { EDGE_KINDS } from '../../domain/card-edges.js';
import { DECK_ROLES } from '../../domain/deck-roles.js';
import { DECK_FORMATS } from '../../domain/deck-stats.js';
import type { InteractionEvidence } from '../../domain/interaction-evidence.js';
import type {
  InteractionGroup,
  InteractionQuery,
} from '../../domain/interaction-queries.js';
import type {
  CardZone,
  OutgoingAction,
  OutgoingEffect,
  TargetSpec,
} from '../../domain/outgoing-effects.js';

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
  alternateIds: z.array(z.number().int()),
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
  genericMaterial: z.boolean().optional(),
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

/** Mirrors `InteractionGroup` (`interaction-queries.ts`) field-for-field. */
export const interactionGroupSchema: z.ZodType<InteractionGroup> = z.enum([
  'mentioned_by_name',
  'mentioned_by_archetype',
  'enabled_by_properties',
  'it_searches',
  'it_summons',
  'it_sets',
  'it_requires',
]);

/** Mirrors `InteractionQuery` (`interaction-queries.ts`) field-for-field. */
export const interactionQueryShape = {
  group: interactionGroupSchema,
  label: z.string(),
  phrases: z.array(z.string()),
};

export const interactionQuerySchema: z.ZodType<InteractionQuery> = z.object(
  interactionQueryShape,
);

/** Mirrors `InteractionEvidence` (`interaction-evidence.ts`) field-for-field. */
export const interactionEvidenceShape = {
  sentence: z.string(),
  matchedProperties: z.array(z.string()),
};

export const interactionEvidenceSchema: z.ZodType<InteractionEvidence> =
  z.object(interactionEvidenceShape);

/** Mirrors `CardZone` (`outgoing-effects.ts`) field-for-field. */
export const cardZoneSchema: z.ZodType<CardZone> = z.enum([
  'hand',
  'Deck',
  'GY',
  'Extra Deck',
  'banished',
  'field',
]);

/** Mirrors `OutgoingAction` (`outgoing-effects.ts`) field-for-field. */
export const outgoingActionSchema: z.ZodType<OutgoingAction> = z.enum([
  'search',
  'summon',
  'set',
  'send',
  'material',
  'condition',
]);

/**
 * Mirrors `TargetSpec` (`outgoing-effects.ts`) field-for-field; every field
 * beyond `raw` is optional (never nullable), same as the TS type. The
 * `z.ZodType<TargetSpec>` annotation on `targetSpecSchema` below is the
 * compile-time drift check: a `TargetSpec` field renamed or removed without
 * updating this shape fails to compile.
 */
export const targetSpecShape = {
  raw: z.string(),
  name: z.string().optional(),
  archetype: z.string().optional(),
  kind: z.enum(['monster', 'spell', 'trap', 'spell/trap', 'card']).optional(),
  attribute: z.array(z.string()).optional(),
  race: z.array(z.string()).optional(),
  level: z.object(numericRangeShape).optional(),
  frames: z.array(z.string()).optional(),
  mentions: z.string().optional(),
};

export const targetSpecSchema: z.ZodType<TargetSpec> =
  z.object(targetSpecShape);

/**
 * Mirrors `OutgoingEffect` (`outgoing-effects.ts`) field-for-field. The
 * `z.ZodType<OutgoingEffect>` annotation on `outgoingEffectSchema` below is
 * the compile-time drift check, same pattern as `cardSchema`/`targetSpecSchema`.
 */
export const outgoingEffectShape = {
  action: outgoingActionSchema,
  from: z.array(cardZoneSchema),
  spec: targetSpecSchema,
  sentence: z.string(),
};

export const outgoingEffectSchema: z.ZodType<OutgoingEffect> =
  z.object(outgoingEffectShape);

/** Mirrors `InteractionHit` (`find-interactions.ts`) field-for-field. */
export const interactionHitShape = {
  card: cardSchema,
  evidence: interactionEvidenceSchema,
};

export const interactionHitSchema: z.ZodType<InteractionHit> =
  z.object(interactionHitShape);

/** Mirrors `InteractionGroupResult` (`find-interactions.ts`) field-for-field. */
export const interactionGroupResultShape = {
  group: interactionGroupSchema,
  queries: z.array(z.object(interactionQueryShape)),
  total: z.number().int(),
  hits: z.array(interactionHitSchema),
  effects: z.array(outgoingEffectSchema),
  unresolved: z.array(z.string()),
  truncated: z.boolean(),
};

export const interactionGroupResultSchema: z.ZodType<InteractionGroupResult> =
  z.object(interactionGroupResultShape);

export const cardInteractionsInputShape = {
  id: z.number().int().optional(),
  name: z.string().optional(),
  limit: z.number().int().min(1).max(200).optional(),
  ...searchFiltersShape,
};

/**
 * Mirrors `FindInteractionsResult` (`find-interactions.ts`) field-for-field.
 * The `z.ZodType<FindInteractionsResult>` annotation on
 * `findInteractionsResultSchema` is the compile-time drift check, same
 * pattern as `cardSchema`.
 */
export const findInteractionsResultShape = {
  card: cardSchema,
  groups: z.array(interactionGroupResultSchema),
};

export const findInteractionsResultSchema: z.ZodType<FindInteractionsResult> =
  z.object(findInteractionsResultShape);

export const catalogGraphInputShape = {
  force: z.boolean().optional(),
};

/**
 * Mirrors `BuildCardGraphResult` (`build-card-graph.ts`) field-for-field.
 * `built: false` (an up-to-date skip) carries no `report`. The
 * `z.ZodType<BuildCardGraphResult>` annotation on `catalogGraphResultSchema`
 * is the compile-time drift check, same pattern as `cardSchema`.
 */
export const catalogGraphOutputShape = {
  built: z.boolean(),
  status: z.object({
    catalogVersion: z.string(),
    extractorVersion: z.number().int(),
    edgeCount: z.number().int(),
  }),
  report: z
    .object({
      cardCount: z.number().int(),
      cardsWithOutgoing: z.number().int(),
      cardsWithIncoming: z.number().int(),
      edgesByKind: z.object(
        Object.fromEntries(
          EDGE_KINDS.map((kind) => [kind, z.number().int()]),
        ) as Record<(typeof EDGE_KINDS)[number], z.ZodNumber>,
      ),
      structuredSpecs: z.number().int(),
      broadSpecsSkipped: z.number().int(),
      unresolvedSpecs: z.number().int(),
    })
    .optional(),
  elapsedMs: z.number(),
};

export const catalogGraphResultSchema: z.ZodType<BuildCardGraphResult> =
  z.object(catalogGraphOutputShape);

export const cardPathsInputShape = {
  fromId: z.number().int().optional(),
  fromName: z.string().optional(),
  toId: z.number().int().optional(),
  toName: z.string().optional(),
  maxSteps: z.number().int().min(1).max(6).optional(),
  minConfidence: z.number().min(0).max(1).optional(),
  limit: z.number().int().min(1).max(50).optional(),
  format: z.string().optional(),
  via: z
    .array(
      z.object({
        id: z.number().int().optional(),
        name: z.string().optional(),
      }),
    )
    .max(5)
    .optional(),
};

const pathCardRefSchema = z.object({ id: z.number().int(), name: z.string() });

const pathStepSchema = z.object({
  from: pathCardRefSchema,
  to: pathCardRefSchema,
  kind: z.enum([...EDGE_KINDS, 'generic']),
  confidence: z.number(),
  evidence: z.string(),
  materials: z.array(pathCardRefSchema).optional(),
});

/**
 * Mirrors `FindPathsResult` (`find-paths.ts`) field-for-field. The
 * `z.ZodType<FindPathsResult>` annotation on `findPathsResultSchema` is the
 * compile-time drift check, same pattern as `cardSchema`.
 */
export const findPathsResultShape = {
  from: cardSchema,
  to: cardSchema,
  paths: z.array(
    z.object({ score: z.number(), steps: z.array(pathStepSchema) }),
  ),
  explored: z.number().int(),
  truncated: z.boolean(),
};

export const findPathsResultSchema: z.ZodType<FindPathsResult> =
  z.object(findPathsResultShape);

const deckEntryShape = z.object({
  id: z.number().int().optional(),
  name: z.string().optional(),
  copies: z.number().int().min(1).optional(),
});

export const deckAnalyzeInputShape = {
  url: z.string().optional(),
  ydk: z.string().optional(),
  list: z.string().optional(),
  deck: z
    .object({
      name: z.string().nullable().optional(),
      main: z.array(deckEntryShape),
      extra: z.array(deckEntryShape).optional(),
      side: z.array(deckEntryShape).optional(),
    })
    .optional(),
  format: z.enum(DECK_FORMATS).optional(),
  includeSide: z.boolean().optional(),
  tags: z.record(z.string(), z.enum(DECK_ROLES)).optional(),
};

const deckCardShape = z.object({
  card: cardSchema,
  copies: z.number().int(),
});

const resolvedDeckShape = z.object({
  name: z.string().nullable(),
  main: z.array(deckCardShape),
  extra: z.array(deckCardShape),
  side: z.array(deckCardShape),
});

const sectionCountsShape = z.object({
  copies: z.number().int(),
  unique: z.number().int(),
});

const countRecord = z.record(z.string(), z.number());

const deckStatsShape = z.object({
  counts: z.object({
    main: sectionCountsShape,
    extra: sectionCountsShape,
    side: sectionCountsShape,
  }),
  main: z.object({
    monsters: z.number().int(),
    spells: z.number().int(),
    traps: z.number().int(),
    byMonsterKind: countRecord,
    byLevel: countRecord,
    byAttribute: countRecord,
    byRace: countRecord,
    bySpellTrapRace: countRecord,
    byArchetype: countRecord,
  }),
  extra: z.object({
    byFrame: z.object({
      fusion: z.number().int(),
      synchro: z.number().int(),
      xyz: z.number().int(),
      link: z.number().int(),
    }),
    byLevel: countRecord,
  }),
  violations: z.array(
    z.object({
      kind: z.enum([
        'copies_over_limit',
        'forbidden',
        'not_legal_in_format',
        'section_size',
        'wrong_section',
      ]),
      section: z.enum(['main', 'extra', 'side']).nullable(),
      cardId: z.number().int().nullable(),
      cardName: z.string().nullable(),
      message: z.string(),
    }),
  ),
});

const deckCardRefShape = z.object({ id: z.number().int(), name: z.string() });

const deckEdgeShape = z.object({
  from: deckCardRefShape,
  to: deckCardRefShape,
  kind: z.enum(EDGE_KINDS),
  evidence: z.string(),
  confidence: z.number(),
});

const materialOptionShape = z.object({
  target: deckCardRefShape,
  summonKind: z.enum(['fusion', 'synchro', 'xyz', 'link']),
  level: z.number().int().nullable(),
  line: z.string(),
  fragments: z.array(
    z.object({
      text: z.string(),
      min: z.number().int(),
      max: z.number().int().nullable(),
      nonTuner: z.boolean(),
      candidates: z.array(deckCardRefShape),
    }),
  ),
  example: z.array(deckCardRefShape).nullable(),
});

const deckGraphShape = z.object({
  cards: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      section: z.enum(['main', 'extra', 'side']),
      copies: z.number().int(),
      outgoing: z.array(deckEdgeShape),
      incoming: z.array(deckEdgeShape),
    }),
  ),
  edges: z.array(deckEdgeShape),
  materialOptions: z.array(materialOptionShape),
  report: z.object({
    structuredSpecs: z.number().int(),
    broadSpecsSkipped: z.number().int(),
    unresolvedSpecs: z.number().int(),
  }),
});

const deckRolesShape = z.object({
  assignments: z.array(
    z.object({
      card: deckCardRefShape,
      copies: z.number().int(),
      role: z.enum(DECK_ROLES),
      source: z.enum(['heuristic', 'tag']),
      evidence: z.string().nullable(),
    }),
  ),
  counts: z.object(
    Object.fromEntries(
      DECK_ROLES.map((role) => [role, z.number().int()]),
    ) as Record<(typeof DECK_ROLES)[number], z.ZodNumber>,
  ),
});

const deckProbabilitiesShape = z.object({
  deckSize: z.number().int(),
  starters: z.number().int(),
  handTraps: z.number().int(),
  bricks: z.number().int(),
  hands: z.array(
    z.object({
      handSize: z.number().int(),
      atLeastOneStarter: z.number(),
      atLeastOneHandTrap: z.number(),
      atLeastOneBrick: z.number(),
      starterAndNoBrick: z.number(),
    }),
  ),
});

/**
 * Mirrors `AnalyzeDeckResult` (`analyze-deck.ts`) field-for-field. The
 * `z.ZodType<AnalyzeDeckResult>` annotation on `deckAnalyzeResultSchema` is
 * the compile-time drift check, same pattern as `cardSchema`.
 */
export const deckAnalyzeResultShape = {
  deck: resolvedDeckShape,
  format: z.enum(DECK_FORMATS),
  includeSide: z.boolean(),
  stats: deckStatsShape,
  graph: deckGraphShape,
  roles: deckRolesShape,
  probabilities: deckProbabilitiesShape,
};

export const deckAnalyzeResultSchema: z.ZodType<AnalyzeDeckResult> = z.object(
  deckAnalyzeResultShape,
);
