import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { describe, expect, it } from 'vitest';
import { buildProgram } from '../program.js';

function unusedExecute() {
  return {
    execute: async () => {
      throw new Error('not used in these tests');
    },
  } as never;
}

function buildTestProgram(
  createMcpServer: () => Promise<McpServer>,
  createTransport: () => Promise<Transport>,
) {
  const program = buildProgram({
    version: '0.1.0',
    getCatalogStatus: unusedExecute(),
    syncCatalog: unusedExecute(),
    searchCards: unusedExecute(),
    getCard: unusedExecute(),
    indexCatalog: unusedExecute(),
    askQuestion: unusedExecute(),
    findInteractions: unusedExecute(),
    buildCardGraph: unusedExecute(),
    findPaths: unusedExecute(),
    analyzeDeck: unusedExecute(),
    deckSource: undefined as never,
    createMcpServer,
    createTransport,
    createWebServer: (() => {
      throw new Error('not used in these tests');
    }) as never,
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

function fakeTransport(): Transport & { onclose?: () => void } {
  return {
    start: async () => {},
    send: async () => {},
    close: async () => {},
  } as unknown as Transport;
}

describe('mcp command', () => {
  it('is listed in --help', async () => {
    const { program, getStdout } = buildTestProgram(
      async () => {
        throw new Error('not used in this test');
      },
      async () => {
        throw new Error('not used in this test');
      },
    );

    await expect(
      program.parseAsync(['--help'], { from: 'user' }),
    ).rejects.toThrow();

    expect(getStdout()).toContain('mcp');
  });

  it('connects the server to the transport and resolves only once the transport closes, writing nothing to stdout', async () => {
    const transport = fakeTransport();
    let connectedWith: unknown;
    const server = {
      connect: async (t: unknown) => {
        connectedWith = t;
      },
    } as unknown as McpServer;
    const { program, getStdout } = buildTestProgram(
      async () => server,
      async () => transport,
    );

    let resolved = false;
    const parsePromise = program
      .parseAsync(['mcp'], { from: 'user' })
      .then(() => {
        resolved = true;
      });

    await new Promise((resolve) => setImmediate(resolve));

    expect(connectedWith).toBe(transport);
    expect(resolved).toBe(false);
    expect(getStdout()).toBe('');

    transport.onclose?.();
    await parsePromise;

    expect(resolved).toBe(true);
    expect(getStdout()).toBe('');
  });
});
