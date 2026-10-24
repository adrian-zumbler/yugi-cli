import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { AskQuestion } from '../../application/use-cases/ask-question.js';
import { BuildCardGraph } from '../../application/use-cases/build-card-graph.js';
import { FindPaths } from '../../application/use-cases/find-paths.js';
import { GetCard } from '../../application/use-cases/get-card.js';
import { GetCatalogStatus } from '../../application/use-cases/get-catalog-status.js';
import { IndexCatalog } from '../../application/use-cases/index-catalog.js';
import { SearchCards } from '../../application/use-cases/search-cards.js';
import { SyncCatalog } from '../../application/use-cases/sync-catalog.js';
import { CatalogVersion } from '../../domain/catalog-version.js';
import { buildProgram } from './program.js';

const require = createRequire(import.meta.url);
const packageJson = require('../../../package.json') as { version: string };

function testDeps() {
  const source = {
    fetchVersion: async () => new CatalogVersion('0.0.0', '1970-01-01'),
    fetchCatalog: async () => [],
  };
  const repository = {
    getStoredVersion: async () => null,
    replaceAll: async () => {},
    countCards: async () => 0,
    search: async () => {
      throw new Error('not used in these tests');
    },
    findById: async () => {
      throw new Error('not used in these tests');
    },
    findByName: async () => {
      throw new Error('not used in these tests');
    },
    listAll: async () => {
      throw new Error('not used in these tests');
    },
  };

  const vectorStore = {
    status: async () => null,
    replaceAll: async () => {},
    search: async () => [],
  };
  const embedder = {
    modelId: 'test-model',
    dimensions: 4,
    embed: async () => {
      throw new Error('not used in these tests');
    },
  };
  const graphStore = {
    getStatus: async () => null,
    replaceAll: async () => {},
    outgoing: async () => [],
    incoming: async () => [],
  };

  return {
    version: packageJson.version,
    getCatalogStatus: new GetCatalogStatus({ source, repository, vectorStore }),
    syncCatalog: new SyncCatalog({ source, repository, vectorStore }),
    searchCards: new SearchCards({ repository }),
    getCard: new GetCard({ repository }),
    indexCatalog: new IndexCatalog({
      repository,
      vectorStore,
      embedder,
      buildPassage: (card) => card.name,
    }),
    askQuestion: new AskQuestion({ repository, vectorStore, embedder }),
    findInteractions: {
      execute: async () => {
        throw new Error('not used in these tests');
      },
    } as never,
    buildCardGraph: new BuildCardGraph({ repository, graphStore }),
    findPaths: new FindPaths({ repository, graphStore }),
    analyzeDeck: undefined as never,
    deckSource: undefined as never,
    createMcpServer: (() => {
      throw new Error('not used in these tests');
    }) as never,
    createTransport: (() => {
      throw new Error('not used in these tests');
    }) as never,
    createWebServer: (() => {
      throw new Error('not used in these tests');
    }) as never,
  };
}

describe('buildProgram', () => {
  it('exposes the CLI name', () => {
    const program = buildProgram(testDeps());

    expect(program.name()).toBe('yugi-cli');
  });

  it('prints the package.json version with --version', () => {
    const program = buildProgram(testDeps());
    let output = '';
    program.exitOverride();
    program.configureOutput({
      writeOut: (str) => {
        output += str;
      },
    });

    expect(() => program.parse(['--version'], { from: 'user' })).toThrow();
    expect(output.trim()).toBe(packageJson.version);
  });
});
