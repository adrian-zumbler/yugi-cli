import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { GetCard } from '../../application/use-cases/get-card.js';
import { GetCatalogStatus } from '../../application/use-cases/get-catalog-status.js';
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
  };

  return {
    version: packageJson.version,
    getCatalogStatus: new GetCatalogStatus({ source, repository }),
    syncCatalog: new SyncCatalog({ source, repository }),
    searchCards: new SearchCards({ repository }),
    getCard: new GetCard({ repository }),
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
