import { describe, expect, it } from 'vitest';
import type { Card } from '../../domain/card.js';
import { CatalogVersion } from '../../domain/catalog-version.js';
import type { CardCatalogSource } from '../ports/card-catalog-source.js';
import type { CardRepository } from '../ports/card-repository.js';
import { SyncCatalog } from './sync-catalog.js';

function makeCard(id: number): Card {
  return {
    id,
    name: `Card ${id}`,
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
  };
}

interface FakeSourceOptions {
  version: CatalogVersion;
  cards?: Card[];
}

function fakeSource(options: FakeSourceOptions): CardCatalogSource {
  return {
    fetchVersion: async () => options.version,
    fetchCatalog: async () => options.cards ?? [],
  };
}

interface FakeRepositoryOptions {
  storedVersion: CatalogVersion | null;
  storedCardCount?: number;
}

function fakeRepository(options: FakeRepositoryOptions): {
  repository: CardRepository;
  replaceAllCalls: { cards: Card[]; version: CatalogVersion }[];
} {
  const replaceAllCalls: { cards: Card[]; version: CatalogVersion }[] = [];
  let cardCount = options.storedCardCount ?? 0;

  const repository: CardRepository = {
    getStoredVersion: async () => options.storedVersion,
    replaceAll: async (cards, version) => {
      replaceAllCalls.push({ cards, version });
      cardCount = cards.length;
    },
    countCards: async () => cardCount,
    search: async () => {
      throw new Error('not used in these tests');
    },
    findById: async () => {
      throw new Error('not used in these tests');
    },
    findByName: async () => {
      throw new Error('not used in these tests');
    },
  };

  return { repository, replaceAllCalls };
}

describe('SyncCatalog', () => {
  it('is skipped when the stored version already matches the remote version', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { repository } = fakeRepository({
      storedVersion: version,
      storedCardCount: 14586,
    });
    const useCase = new SyncCatalog({
      source: fakeSource({ version }),
      repository,
    });

    const result = await useCase.execute({});

    expect(result.status).toBe('skipped');
    expect(result.version).toEqual(version);
    expect(result.cardCount).toBe(14586);
  });

  it('syncs when the catalog has never been stored locally', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = [makeCard(1), makeCard(2), makeCard(3)];
    const { repository, replaceAllCalls } = fakeRepository({
      storedVersion: null,
    });
    const useCase = new SyncCatalog({
      source: fakeSource({ version, cards }),
      repository,
    });

    const result = await useCase.execute({});

    expect(result.status).toBe('synced');
    expect(result.version).toEqual(version);
    expect(result.cardCount).toBe(3);
    expect(replaceAllCalls).toEqual([{ cards, version }]);
  });

  it('syncs when the stored version differs from the remote version', async () => {
    const oldVersion = new CatalogVersion('147.16', '2026-09-25 00:00:00');
    const newVersion = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = [makeCard(1)];
    const { repository } = fakeRepository({ storedVersion: oldVersion });
    const useCase = new SyncCatalog({
      source: fakeSource({ version: newVersion, cards }),
      repository,
    });

    const result = await useCase.execute({});

    expect(result.status).toBe('synced');
    expect(result.version).toEqual(newVersion);
  });

  it('re-downloads with force even when versions already match', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const cards = [makeCard(1), makeCard(2)];
    const { repository, replaceAllCalls } = fakeRepository({
      storedVersion: version,
      storedCardCount: 14586,
    });
    const useCase = new SyncCatalog({
      source: fakeSource({ version, cards }),
      repository,
    });

    const result = await useCase.execute({ force: true });

    expect(result.status).toBe('synced');
    expect(result.cardCount).toBe(2);
    expect(replaceAllCalls).toEqual([{ cards, version }]);
  });

  it('reports progress stages in order: checking, downloading, storing', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { repository } = fakeRepository({ storedVersion: null });
    const useCase = new SyncCatalog({
      source: fakeSource({ version, cards: [makeCard(1)] }),
      repository,
    });
    const stages: string[] = [];

    await useCase.execute({ onProgress: (stage) => stages.push(stage) });

    expect(stages).toEqual(['checking', 'downloading', 'storing']);
  });

  it('passes the resolved remote version to onProgress from downloading onward', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { repository } = fakeRepository({ storedVersion: null });
    const useCase = new SyncCatalog({
      source: fakeSource({ version, cards: [makeCard(1)] }),
      repository,
    });
    const seenVersions: (CatalogVersion | undefined)[] = [];

    await useCase.execute({
      onProgress: (_stage, stageVersion) => seenVersions.push(stageVersion),
    });

    expect(seenVersions).toEqual([undefined, version, version]);
  });

  it('reports only the checking stage when skipped', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { repository } = fakeRepository({ storedVersion: version });
    const useCase = new SyncCatalog({
      source: fakeSource({ version }),
      repository,
    });
    const stages: string[] = [];

    await useCase.execute({ onProgress: (stage) => stages.push(stage) });

    expect(stages).toEqual(['checking']);
  });

  it('measures durationMs using the injected clock', async () => {
    const version = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { repository } = fakeRepository({ storedVersion: version });
    const times = [1000, 1250];
    const useCase = new SyncCatalog({
      source: fakeSource({ version }),
      repository,
      now: () => times.shift() ?? 0,
    });

    const result = await useCase.execute({});

    expect(result.durationMs).toBe(250);
  });
});
