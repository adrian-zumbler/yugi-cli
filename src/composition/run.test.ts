import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { run } from './run.js';

const catalogFixturePath = fileURLToPath(
  new URL(
    '../adapters/ygoprodeck/fixtures/catalog-sample.json',
    import.meta.url,
  ),
);
const catalogFixture = JSON.parse(readFileSync(catalogFixturePath, 'utf8')) as {
  data: unknown[];
};

function fakeCatalogFetch(): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('checkDBVer.php')) {
      return new Response(
        JSON.stringify([
          { database_version: '147.17', last_update: '2026-09-26 04:02:10' },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.includes('cardinfo.php')) {
      return new Response(JSON.stringify(catalogFixture), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    throw new Error(`unexpected fetch: ${url}`);
  }) as typeof fetch;
}

function fakeIo() {
  let stdout = '';
  let stderr = '';

  return {
    stdout: {
      write: (text: string) => {
        stdout += text;
        return true;
      },
    },
    stderr: {
      write: (text: string) => {
        stderr += text;
        return true;
      },
    },
    getStdout: () => stdout,
    getStderr: () => stderr,
  };
}

describe('run', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function tempHome(): string {
    const dir = mkdtempSync(join(tmpdir(), 'yugi-cli-'));
    dirs.push(dir);
    return dir;
  }

  it('returns 0 and prints the version for --version, creating no database', async () => {
    const home = tempHome();
    const io = fakeIo();

    const exitCode = await run(
      ['node', 'yugi-cli', '--version'],
      { YUGI_CLI_HOME: home },
      io,
    );

    expect(exitCode).toBe(0);
    expect(io.getStdout().trim()).toMatch(/^\d+\.\d+\.\d+$/);
    expect(existsSync(join(home, 'cards.db'))).toBe(false);
  });

  it('returns 0 for --help, creating no database', async () => {
    const home = tempHome();
    const io = fakeIo();

    const exitCode = await run(
      ['node', 'yugi-cli', '--help'],
      { YUGI_CLI_HOME: home },
      io,
    );

    expect(exitCode).toBe(0);
    expect(existsSync(join(home, 'cards.db'))).toBe(false);
  });

  it('returns 0 for status --json, printing valid JSON and creating the database', async () => {
    const home = tempHome();
    const io = fakeIo();
    const fakeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify([
          { database_version: '1.0', last_update: '2026-01-01 00:00:00' },
        ]),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      );

    const exitCode = await run(
      ['node', 'yugi-cli', 'status', '--json'],
      { YUGI_CLI_HOME: home },
      io,
      {
        fetch: fakeFetch,
      },
    );

    expect(exitCode).toBe(0);
    expect(() => JSON.parse(io.getStdout())).not.toThrow();
    expect(existsSync(join(home, 'cards.db'))).toBe(true);
  });

  it('returns 0 for sync --json, storing the fixture catalog in a fresh home', async () => {
    const home = tempHome();
    const io = fakeIo();

    const exitCode = await run(
      ['node', 'yugi-cli', 'sync', '--json'],
      { YUGI_CLI_HOME: home },
      io,
      { fetch: fakeCatalogFetch() },
    );

    expect(exitCode).toBe(0);
    expect(io.getStderr()).toBe('');
    const result = JSON.parse(io.getStdout());
    expect(result).toEqual({
      status: 'synced',
      version: { version: '147.17', updatedAt: '2026-09-26 04:02:10' },
      cardCount: catalogFixture.data.length,
      durationMs: expect.any(Number),
      indexStale: false,
    });
    expect(existsSync(join(home, 'cards.db'))).toBe(true);
  });

  it('searches the synced fixture catalog end to end', async () => {
    const home = tempHome();

    const syncExitCode = await run(
      ['node', 'yugi-cli', 'sync', '--json'],
      { YUGI_CLI_HOME: home },
      fakeIo(),
      { fetch: fakeCatalogFetch() },
    );
    expect(syncExitCode).toBe(0);

    const textIo = fakeIo();
    const textExitCode = await run(
      ['node', 'yugi-cli', 'search', 'ritual', '--json'],
      { YUGI_CLI_HOME: home },
      textIo,
    );
    expect(textExitCode).toBe(0);
    const textResult = JSON.parse(textIo.getStdout());
    expect(textResult.cards).toHaveLength(1);
    expect(textResult.cards[0].name).toBe('Nekroz Kaleidoscope');

    const typeIo = fakeIo();
    const typeExitCode = await run(
      ['node', 'yugi-cli', 'search', '--type', 'Link Monster', '--json'],
      { YUGI_CLI_HOME: home },
      typeIo,
    );
    expect(typeExitCode).toBe(0);
    const typeResult = JSON.parse(typeIo.getStdout());
    expect(typeResult.cards).toHaveLength(1);
    expect(typeResult.cards[0].name).toBe('A Bao A Qu, the Lightless Shadow');
  });

  it('searches for a multi-word phrase, where word order matters', async () => {
    const home = tempHome();

    const syncExitCode = await run(
      ['node', 'yugi-cli', 'sync', '--json'],
      { YUGI_CLI_HOME: home },
      fakeIo(),
      { fetch: fakeCatalogFetch() },
    );
    expect(syncExitCode).toBe(0);

    const matchingIo = fakeIo();
    const matchingExitCode = await run(
      ['node', 'yugi-cli', 'search', 'Ritual Summon', '--json'],
      { YUGI_CLI_HOME: home },
      matchingIo,
    );
    expect(matchingExitCode).toBe(0);
    const matchingResult = JSON.parse(matchingIo.getStdout());
    expect(matchingResult.cards).toHaveLength(1);
    expect(matchingResult.cards[0].name).toBe('Nekroz Kaleidoscope');

    const reversedIo = fakeIo();
    const reversedExitCode = await run(
      ['node', 'yugi-cli', 'search', 'Summon Ritual', '--json'],
      { YUGI_CLI_HOME: home },
      reversedIo,
    );
    expect(reversedExitCode).toBe(0);
    const reversedResult = JSON.parse(reversedIo.getStdout());
    expect(reversedResult.cards).toEqual([]);
  });

  it('returns 1 with a single clean stderr line when the database directory cannot be created', async () => {
    if (process.getuid?.() === 0) {
      return;
    }

    const parent = tempHome();
    chmodSync(parent, 0o500);
    const io = fakeIo();
    const fakeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify([
          { database_version: '1.0', last_update: '2026-01-01 00:00:00' },
        ]),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      );

    const exitCode = await run(
      ['node', 'yugi-cli', 'status'],
      { YUGI_CLI_HOME: join(parent, 'home') },
      io,
      {
        fetch: fakeFetch,
      },
    );

    chmodSync(parent, 0o700);

    expect(exitCode).toBe(1);
    expect(io.getStdout()).toBe('');
    const stderrLines = io.getStderr().split('\n').filter(Boolean);
    expect(stderrLines).toHaveLength(1);
    expect(io.getStderr()).not.toContain('    at ');
  });

  it('returns a non-zero exit code without a stack trace for an unknown command', async () => {
    const home = tempHome();
    const io = fakeIo();

    const exitCode = await run(
      ['node', 'yugi-cli', 'not-a-real-command'],
      { YUGI_CLI_HOME: home },
      io,
    );

    expect(exitCode).not.toBe(0);
    expect(io.getStderr()).not.toContain('    at ');
  });
});
