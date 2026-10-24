import { describe, expect, it } from 'vitest';
import type { Card } from '../../domain/card.js';
import {
  type CardEdge,
  EDGE_EXTRACTOR_VERSION,
} from '../../domain/card-edges.js';
import { CatalogVersion } from '../../domain/catalog-version.js';
import type { CardGraphStore, GraphStatus } from '../ports/card-graph-store.js';
import type { CardRepository } from '../ports/card-repository.js';
import { BuildCardGraph, type ProgressEvent } from './build-card-graph.js';
import { CatalogEmptyError } from './search-cards.js';

function makeCard(
  overrides: Partial<Card> & { id: number; name: string },
): Card {
  return {
    type: 'Normal Monster',
    frameType: 'normal',
    humanReadableType: 'Normal Monster',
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

function fakeRepository(
  cards: Card[],
  catalogVersion: CatalogVersion | null,
): CardRepository {
  return {
    getStoredVersion: async () => catalogVersion,
    replaceAll: async () => {},
    countCards: async () => cards.length,
    search: async () => {
      throw new Error('not used in these tests');
    },
    findById: async () => {
      throw new Error('not used in these tests');
    },
    findByName: async () => {
      throw new Error('not used in these tests');
    },
    listAll: async () => cards,
  };
}

function fakeGraphStore(initialStatus: GraphStatus | null): {
  graphStore: CardGraphStore;
  replaceAllCalls: {
    edges: CardEdge[];
    status: Omit<GraphStatus, 'edgeCount'>;
  }[];
} {
  let status = initialStatus;
  const replaceAllCalls: {
    edges: CardEdge[];
    status: Omit<GraphStatus, 'edgeCount'>;
  }[] = [];

  const graphStore: CardGraphStore = {
    getStatus: async () => status,
    replaceAll: async (edges, newStatus) => {
      replaceAllCalls.push({ edges, status: newStatus });
      status = { ...newStatus, edgeCount: edges.length };
    },
    outgoing: async () => [],
    incoming: async () => [],
  };

  return { graphStore, replaceAllCalls };
}

const searcher = makeCard({
  id: 1,
  name: 'Card Searcher',
  description: 'You can add 1 "Card Target" from your Deck to your hand.',
});
const target = makeCard({ id: 2, name: 'Card Target' });

describe('BuildCardGraph', () => {
  it('throws CatalogEmptyError without touching the graph store when the catalog is empty', async () => {
    const repository = fakeRepository([], null);
    const { graphStore, replaceAllCalls } = fakeGraphStore(null);
    const useCase = new BuildCardGraph({ repository, graphStore });

    await expect(useCase.execute({})).rejects.toBeInstanceOf(CatalogEmptyError);
    expect(replaceAllCalls).toHaveLength(0);
  });

  it('reuses the same CatalogEmptyError class as SearchCards, not a separate one', async () => {
    const repository = fakeRepository([], null);
    const { graphStore } = fakeGraphStore(null);
    const useCase = new BuildCardGraph({ repository, graphStore });

    try {
      await useCase.execute({});
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(CatalogEmptyError);
    }
  });

  it('skips when the catalog version, extractor version, and edge count all match the stored status', async () => {
    const catalogVersion = new CatalogVersion('147.20', '2026-09-27 00:00:00');
    const repository = fakeRepository([searcher, target], catalogVersion);
    const catalogVersionKey = JSON.stringify({
      version: catalogVersion.version,
      updatedAt: catalogVersion.updatedAt,
    });
    const { graphStore, replaceAllCalls } = fakeGraphStore({
      catalogVersion: catalogVersionKey,
      extractorVersion: EDGE_EXTRACTOR_VERSION,
      edgeCount: 1,
    });
    const useCase = new BuildCardGraph({ repository, graphStore });

    const result = await useCase.execute({});

    expect(result.built).toBe(false);
    expect(replaceAllCalls).toHaveLength(0);
  });

  it('does not skip when the catalog version differs', async () => {
    const catalogVersion = new CatalogVersion('147.20', '2026-09-27 00:00:00');
    const repository = fakeRepository([searcher, target], catalogVersion);
    const { graphStore, replaceAllCalls } = fakeGraphStore({
      catalogVersion: JSON.stringify({
        version: '147.19',
        updatedAt: '2026-09-26 00:00:00',
      }),
      extractorVersion: EDGE_EXTRACTOR_VERSION,
      edgeCount: 1,
    });
    const useCase = new BuildCardGraph({ repository, graphStore });

    const result = await useCase.execute({});

    expect(result.built).toBe(true);
    expect(replaceAllCalls).toHaveLength(1);
  });

  it('does not skip when the extractor version differs', async () => {
    const catalogVersion = new CatalogVersion('147.20', '2026-09-27 00:00:00');
    const repository = fakeRepository([searcher, target], catalogVersion);
    const { graphStore, replaceAllCalls } = fakeGraphStore({
      catalogVersion: JSON.stringify({
        version: catalogVersion.version,
        updatedAt: catalogVersion.updatedAt,
      }),
      extractorVersion: 0,
      edgeCount: 1,
    });
    const useCase = new BuildCardGraph({ repository, graphStore });

    const result = await useCase.execute({});

    expect(result.built).toBe(true);
    expect(replaceAllCalls).toHaveLength(1);
  });

  it('does not skip when the stored edge count is 0', async () => {
    const catalogVersion = new CatalogVersion('147.20', '2026-09-27 00:00:00');
    const repository = fakeRepository([searcher, target], catalogVersion);
    const { graphStore, replaceAllCalls } = fakeGraphStore({
      catalogVersion: JSON.stringify({
        version: catalogVersion.version,
        updatedAt: catalogVersion.updatedAt,
      }),
      extractorVersion: EDGE_EXTRACTOR_VERSION,
      edgeCount: 0,
    });
    const useCase = new BuildCardGraph({ repository, graphStore });

    const result = await useCase.execute({});

    expect(result.built).toBe(true);
    expect(replaceAllCalls).toHaveLength(1);
  });

  it('re-extracts with force even when everything matches', async () => {
    const catalogVersion = new CatalogVersion('147.20', '2026-09-27 00:00:00');
    const repository = fakeRepository([searcher, target], catalogVersion);
    const { graphStore, replaceAllCalls } = fakeGraphStore({
      catalogVersion: JSON.stringify({
        version: catalogVersion.version,
        updatedAt: catalogVersion.updatedAt,
      }),
      extractorVersion: EDGE_EXTRACTOR_VERSION,
      edgeCount: 1,
    });
    const useCase = new BuildCardGraph({ repository, graphStore });

    const result = await useCase.execute({ force: true });

    expect(result.built).toBe(true);
    expect(replaceAllCalls).toHaveLength(1);
  });

  it('extracts edges from listAll() and replaces the graph store, returning the coverage report', async () => {
    const catalogVersion = new CatalogVersion('147.20', '2026-09-27 00:00:00');
    const repository = fakeRepository([searcher, target], catalogVersion);
    const { graphStore, replaceAllCalls } = fakeGraphStore(null);
    const useCase = new BuildCardGraph({ repository, graphStore });

    const result = await useCase.execute({});

    expect(result.built).toBe(true);
    expect(replaceAllCalls).toHaveLength(1);
    expect(replaceAllCalls[0]?.edges).toEqual([
      {
        srcId: searcher.id,
        dstId: target.id,
        kind: 'searches',
        confidence: 1,
        evidence: 'You can add 1 "Card Target" from your Deck to your hand.',
      },
      {
        // The searcher's own text also exactly quotes the target's name, so
        // extractEdges' independent name-quote mentions source (source (c))
        // also fires, in the opposite direction (quoted name -> quoting card).
        srcId: target.id,
        dstId: searcher.id,
        kind: 'mentions',
        confidence: 0.3,
        evidence: 'You can add 1 "Card Target" from your Deck to your hand.',
      },
    ]);
    expect(replaceAllCalls[0]?.status.extractorVersion).toBe(
      EDGE_EXTRACTOR_VERSION,
    );
    expect(result.report?.edgesByKind.searches).toBe(1);
    expect(result.report?.cardCount).toBe(2);
    expect(result.status.edgeCount).toBe(2);
  });

  it('reports loading, extracting, and storing progress events in order', async () => {
    const catalogVersion = new CatalogVersion('147.20', '2026-09-27 00:00:00');
    const repository = fakeRepository([searcher, target], catalogVersion);
    const { graphStore } = fakeGraphStore(null);
    const useCase = new BuildCardGraph({ repository, graphStore });
    const events: ProgressEvent[] = [];

    await useCase.execute({ onProgress: (event) => events.push(event) });

    expect(events).toEqual([
      { stage: 'loading' },
      { stage: 'extracting' },
      { stage: 'storing' },
    ]);
  });

  it('returns elapsedMs in the result', async () => {
    const catalogVersion = new CatalogVersion('147.20', '2026-09-27 00:00:00');
    const repository = fakeRepository([searcher, target], catalogVersion);
    const { graphStore } = fakeGraphStore(null);
    const useCase = new BuildCardGraph({ repository, graphStore });

    const result = await useCase.execute({});

    expect(result.elapsedMs).toEqual(expect.any(Number));
  });
});
