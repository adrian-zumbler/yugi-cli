import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { CardCatalogSource } from '../../../application/ports/card-catalog-source.js';
import { GetCatalogStatus } from '../../../application/use-cases/get-catalog-status.js';
import { CatalogVersion } from '../../../domain/catalog-version.js';
import { buildProgram } from '../program.js';

const require = createRequire(import.meta.url);
const packageJson = require('../../../../package.json') as { version: string };

function buildTestProgram(source: CardCatalogSource) {
  const getCatalogStatus = new GetCatalogStatus({ source });
  const program = buildProgram({
    version: packageJson.version,
    getCatalogStatus,
  });
  let stdout = '';
  let stderr = '';
  program.exitOverride();
  program.configureOutput({
    writeOut: (str) => {
      stdout += str;
    },
    writeErr: (str) => {
      stderr += str;
    },
  });

  return { program, getStdout: () => stdout, getStderr: () => stderr };
}

describe('status command', () => {
  it('prints the remote catalog version as text', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { program, getStdout } = buildTestProgram({
      fetchVersion: async () => remote,
    });

    await program.parseAsync(['status'], { from: 'user' });

    expect(getStdout()).toContain('remote: 147.17 (2026-09-26 04:02:10)');
  });

  it('prints the result as JSON with --json', async () => {
    const remote = new CatalogVersion('147.17', '2026-09-26 04:02:10');
    const { program, getStdout } = buildTestProgram({
      fetchVersion: async () => remote,
    });

    await program.parseAsync(['status', '--json'], { from: 'user' });

    expect(JSON.parse(getStdout())).toEqual({
      remote: { version: '147.17', updatedAt: '2026-09-26 04:02:10' },
    });
  });

  it('reports an error on stderr and exits with a non-zero code', async () => {
    const { program, getStderr } = buildTestProgram({
      fetchVersion: async () => {
        throw new Error('boom');
      },
    });

    await expect(
      program.parseAsync(['status'], { from: 'user' }),
    ).rejects.toThrow();
    expect(getStderr()).toContain('boom');
  });
});
