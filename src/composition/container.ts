import type { Server } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  resolveDatabasePath,
  resolveModelsDir,
} from '../adapters/config/paths.js';
import { buildPassage } from '../adapters/embeddings/passage.js';
import { TransformersEmbedder } from '../adapters/embeddings/transformers-embedder.js';
import { createDatabaseHandle } from '../adapters/sqlite/database.js';
import { SqliteCardGraphStore } from '../adapters/sqlite/sqlite-card-graph-store.js';
import { SqliteCardRepository } from '../adapters/sqlite/sqlite-card-repository.js';
import { SqliteCardVectorStore } from '../adapters/sqlite/sqlite-card-vector-store.js';
import { YgoprodeckCatalogSource } from '../adapters/ygoprodeck/ygoprodeck-catalog-source.js';
import { YgoprodeckDeckSource } from '../adapters/ygoprodeck/ygoprodeck-deck-source.js';
import type { DeckSource } from '../application/ports/deck-source.js';
import type { Embedder } from '../application/ports/embedder.js';
import { AnalyzeDeck } from '../application/use-cases/analyze-deck.js';
import { AskQuestion } from '../application/use-cases/ask-question.js';
import { BuildCardGraph } from '../application/use-cases/build-card-graph.js';
import { FindInteractions } from '../application/use-cases/find-interactions.js';
import { FindPaths } from '../application/use-cases/find-paths.js';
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
  findInteractions: FindInteractions;
  buildCardGraph: BuildCardGraph;
  findPaths: FindPaths;
  analyzeDeck: AnalyzeDeck;
  deckSource: DeckSource;
  createMcpServer(): Promise<McpServer>;
  createTransport(): Promise<Transport>;
  createWebServer(): Promise<Server>;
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
  const graphStore = new SqliteCardGraphStore(handle);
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
  const findInteractions = new FindInteractions({ repository });
  const buildCardGraph = new BuildCardGraph({ repository, graphStore });
  const findPaths = new FindPaths({ repository, graphStore });
  const analyzeDeck = new AnalyzeDeck({ repository });
  const deckSource = new YgoprodeckDeckSource({ fetch: overrides.fetch });

  return {
    version: packageJson.version,
    getCatalogStatus,
    syncCatalog,
    searchCards,
    getCard,
    indexCatalog,
    askQuestion,
    findInteractions,
    buildCardGraph,
    findPaths,
    analyzeDeck,
    deckSource,
    // The MCP SDK (`McpServer`, `StdioServerTransport`) and this project's own
    // MCP adapter are loaded only here, via dynamic `import()`, on the first
    // call — never at module load — so every command other than `mcp` (e.g.
    // `--version`, `search`) never pays their ~70ms load cost. Same pattern as
    // `TransformersEmbedder`'s dynamic `@huggingface/transformers` import.
    createMcpServer: async () => {
      const { buildMcpServer } = await import('../adapters/mcp/server.js');
      return buildMcpServer({
        version: packageJson.version,
        getCatalogStatus,
        searchCards,
        getCard,
        syncCatalog,
        indexCatalog,
        askQuestion,
        findInteractions,
        buildCardGraph,
        findPaths,
        analyzeDeck,
        deckSource,
      });
    },
    createTransport: async () => {
      const { StdioServerTransport } = await import(
        '@modelcontextprotocol/sdk/server/stdio.js'
      );
      const transport = new StdioServerTransport();
      // `StdioServerTransport` only listens for stdin `'data'`/`'error'`, never
      // `'end'`, so it never calls its own `close()` (and so never fires
      // `onclose`) when the client simply closes stdin (EOF) instead of
      // sending an explicit disconnect. Left unhandled, the `mcp` command's
      // `await new Promise((resolve) => { transport.onclose = resolve; })`
      // never resolves and the process exits via Node's "unsettled top-level
      // await" diagnostic (a non-zero exit code) once the event loop drains,
      // instead of a clean `run()` return. Closing the transport ourselves on
      // stdin `'end'` makes it call its own cleanup and invoke `onclose`.
      process.stdin.on('end', () => {
        transport.close().catch(() => {});
      });
      return transport;
    },
    // `node:http` and the web adapter load only on the first `serve` call.
    // Static roots cover both layouts, resolved from this module's own URL:
    //   - from source (tsx, `src/composition/container.ts`): `../../web` is
    //     `<repo>/web`, the portal sources/assets;
    //   - from the build (`dist/composition/container.js`): `../../web` is
    //     again `<repo>/web`, and `../web` is `<repo>/dist/web`, the compiled
    //     portal scripts.
    // A root that does not exist is simply skipped by the web adapter.
    createWebServer: async () => {
      const { buildWebServer } = await import('../adapters/web/server.js');
      return buildWebServer({
        version: packageJson.version,
        analyzeDeck,
        deckSource,
        getCatalogStatus,
        staticRoots: [
          fileURLToPath(new URL('../../web', import.meta.url)),
          fileURLToPath(new URL('../web', import.meta.url)),
        ],
      });
    },
    close: () => handle.close(),
  };
}
