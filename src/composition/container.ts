import { createRequire } from 'node:module';
import {
  resolveDatabasePath,
  resolveModelsDir,
} from '../adapters/config/paths.js';
import { buildPassage } from '../adapters/embeddings/passage.js';
import { TransformersEmbedder } from '../adapters/embeddings/transformers-embedder.js';
import { createDatabaseHandle } from '../adapters/sqlite/database.js';
import { SqliteCardRepository } from '../adapters/sqlite/sqlite-card-repository.js';
import { SqliteCardVectorStore } from '../adapters/sqlite/sqlite-card-vector-store.js';
import { YgoprodeckCatalogSource } from '../adapters/ygoprodeck/ygoprodeck-catalog-source.js';
import type { Embedder } from '../application/ports/embedder.js';
import { AskQuestion } from '../application/use-cases/ask-question.js';
import { GetCard } from '../application/use-cases/get-card.js';
import { GetCatalogStatus } from '../application/use-cases/get-catalog-status.js';
import { IndexCatalog } from '../application/use-cases/index-catalog.js';
import { SearchCards } from '../application/use-cases/search-cards.js';
import { SyncCatalog } from '../application/use-cases/sync-catalog.js';

const require = createRequire(import.meta.url);
const packageJson = require('../../package.json') as { version: string };

export interface ContainerOverrides {
  fetch?: typeof fetch;
  embedder?: Embedder;
}

export interface Container {
  version: string;
  getCatalogStatus: GetCatalogStatus;
  syncCatalog: SyncCatalog;
  searchCards: SearchCards;
  getCard: GetCard;
  indexCatalog: IndexCatalog;
  askQuestion: AskQuestion;
  close(): void;
}

export function buildContainer(
  env: NodeJS.ProcessEnv,
  overrides: ContainerOverrides = {},
): Container {
  const source = new YgoprodeckCatalogSource({ fetch: overrides.fetch });
  const databasePath = resolveDatabasePath(env);
  const handle = createDatabaseHandle(databasePath);
  const repository = new SqliteCardRepository(handle);
  const vectorStore = new SqliteCardVectorStore(handle);
  const embedder =
    overrides.embedder ??
    new TransformersEmbedder({ cacheDir: resolveModelsDir(env) });
  const getCatalogStatus = new GetCatalogStatus({
    source,
    repository,
    vectorStore,
  });
  const syncCatalog = new SyncCatalog({ source, repository, vectorStore });
  const searchCards = new SearchCards({ repository });
  const getCard = new GetCard({ repository });
  const indexCatalog = new IndexCatalog({
    repository,
    vectorStore,
    embedder,
    buildPassage,
  });
  const askQuestion = new AskQuestion({ repository, vectorStore, embedder });

  return {
    version: packageJson.version,
    getCatalogStatus,
    syncCatalog,
    searchCards,
    getCard,
    indexCatalog,
    askQuestion,
    close: () => handle.close(),
  };
}
