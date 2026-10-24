import { EventEmitter } from 'node:events';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { buildProgram } from '../program.js';

function unusedExecute() {
  return {
    execute: async () => {
      throw new Error('not used in these tests');
    },
  } as never;
}

class FakeServer extends EventEmitter {
  listenArgs: unknown[] = [];
  closeCalls = 0;
  listen(port: number, host: string, cb: () => void): this {
    this.listenArgs = [port, host];
    cb();
    return this;
  }
  close(cb?: () => void): this {
    this.closeCalls += 1;
    this.emit('close');
    cb?.();
    return this;
  }
}

function buildTestProgram(server: FakeServer) {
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
    createMcpServer: (() => {
      throw new Error('not used in these tests');
    }) as never,
    createTransport: (() => {
      throw new Error('not used in these tests');
    }) as never,
    createWebServer: async () => server as unknown as Server,
  });
  let stdout = '';
  program.exitOverride();
  program.configureOutput({
    writeOut: (str) => {
      stdout += str;
    },
    writeErr: () => {},
  });
  return { program, getStdout: () => stdout };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('serve command', () => {
  afterEach(() => {
    process.removeAllListeners('SIGINT');
    process.removeAllListeners('SIGTERM');
  });

  it('listens on the default host and port, prints one line and resolves only when the server closes', async () => {
    const server = new FakeServer();
    const { program, getStdout } = buildTestProgram(server);
    let resolved = false;
    const done = program.parseAsync(['serve'], { from: 'user' }).then(() => {
      resolved = true;
    });
    await tick();

    expect(server.listenArgs).toEqual([4312, '127.0.0.1']);
    expect(getStdout()).toBe('yugi-cli portal: http://127.0.0.1:4312\n');
    expect(resolved).toBe(false);

    server.emit('close');
    await done;
    expect(resolved).toBe(true);
  });

  it('honors --port and --host', async () => {
    const server = new FakeServer();
    const { program, getStdout } = buildTestProgram(server);
    const done = program.parseAsync(
      ['serve', '--port', '4399', '--host', '0.0.0.0'],
      { from: 'user' },
    );
    await tick();

    expect(server.listenArgs).toEqual([4399, '0.0.0.0']);
    expect(getStdout()).toBe('yugi-cli portal: http://0.0.0.0:4399\n');
    server.emit('close');
    await done;
  });

  it.each(['abc', '-1', '70000', '1.5'])(
    'rejects invalid port %s',
    async (port) => {
      const server = new FakeServer();
      const { program } = buildTestProgram(server);
      await expect(
        program.parseAsync(['serve', '--port', port], { from: 'user' }),
      ).rejects.toThrow('invalid port');
      expect(server.listenArgs).toEqual([]);
    },
  );

  it('closes the server on SIGINT and removes its signal listeners afterwards', async () => {
    const server = new FakeServer();
    const { program } = buildTestProgram(server);
    const before = process.listenerCount('SIGINT');
    const done = program.parseAsync(['serve'], { from: 'user' });
    await tick();

    expect(process.listenerCount('SIGINT')).toBe(before + 1);
    process.emit('SIGINT');
    await done;

    expect(server.closeCalls).toBe(1);
    expect(process.listenerCount('SIGINT')).toBe(before);
  });
});
