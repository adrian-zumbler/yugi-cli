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
import type { Embedder } from '../application/ports/embedder.js';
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

/**
 * A deterministic `Embedder` for `question`/`index` integration tests: each
 * text's vector is a normalized, per-character-code histogram (`derived
 * from character codes, normalized`, as the feature contract requires). No
 * real semantic meaning, but texts sharing more characters land closer
 * together, which is enough to prove the hybrid-retrieval pipeline is wired
 * correctly end to end without loading a real model.
 */
function fakeEmbedder(dimensions = 16): Embedder {
  return {
    modelId: 'fake-test-model',
    dimensions,
    embed: async (texts) =>
      texts.map((text) => {
        const vector = new Float32Array(dimensions);
        for (const char of text.toLowerCase()) {
          const code = char.charCodeAt(0);
          const bucket = code % dimensions;
          vector[bucket] = (vector[bucket] ?? 0) + code;
        }
        let sumSquares = 0;
        for (const value of vector) {
          sumSquares += value * value;
        }
        const norm = Math.sqrt(sumSquares) || 1;
        for (let i = 0; i < vector.length; i++) {
          vector[i] = (vector[i] ?? 0) / norm;
        }
        return vector;
      }),
  };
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

  it('answers a question end to end (sync, index, question) with an injected fake embedder', async () => {
    const home = tempHome();
    const embedder = fakeEmbedder();

    const syncExitCode = await run(
      ['node', 'yugi-cli', 'sync', '--json'],
      { YUGI_CLI_HOME: home },
      fakeIo(),
      { fetch: fakeCatalogFetch() },
    );
    expect(syncExitCode).toBe(0);

    const indexIo = fakeIo();
    const indexExitCode = await run(
      ['node', 'yugi-cli', 'index', '--json'],
      { YUGI_CLI_HOME: home },
      indexIo,
      { embedder },
    );
    expect(indexExitCode).toBe(0);
    const indexResult = JSON.parse(indexIo.getStdout());
    expect(indexResult).toEqual({
      status: 'indexed',
      modelId: 'fake-test-model',
      dimensions: 16,
      cardCount: catalogFixture.data.length,
      durationMs: expect.any(Number),
    });

    const questionIo = fakeIo();
    const questionExitCode = await run(
      ['node', 'yugi-cli', 'question', 'Nekroz Kaleidoscope', '--json'],
      { YUGI_CLI_HOME: home },
      questionIo,
      { embedder },
    );
    expect(questionExitCode).toBe(0);
    const questionResult = JSON.parse(questionIo.getStdout());
    expect(questionResult.modelId).toBe('fake-test-model');
    expect(questionResult.question).toBe('Nekroz Kaleidoscope');
    expect(questionResult.cards.length).toBeGreaterThan(0);
    // Asking with the card's own exact name is both its closest vector
    // neighbor (identical character histogram) and its top text match.
    expect(questionResult.cards[0].card.name).toBe('Nekroz Kaleidoscope');
    expect(questionResult.cards[0].vectorRank).toBe(1);
    expect(questionResult.cards[0].textRank).toBe(1);
  });

  it('combines a structured filter with question retrieval end to end', async () => {
    const home = tempHome();
    const embedder = fakeEmbedder();

    await run(
      ['node', 'yugi-cli', 'sync', '--json'],
      { YUGI_CLI_HOME: home },
      fakeIo(),
      { fetch: fakeCatalogFetch() },
    );
    await run(
      ['node', 'yugi-cli', 'index', '--json'],
      { YUGI_CLI_HOME: home },
      fakeIo(),
      { embedder },
    );

    const io = fakeIo();
    const exitCode = await run(
      [
        'node',
        'yugi-cli',
        'question',
        'Nekroz Kaleidoscope',
        '--type',
        'Trap Card',
        '--json',
      ],
      { YUGI_CLI_HOME: home },
      io,
      { embedder },
    );

    expect(exitCode).toBe(0);
    const result = JSON.parse(io.getStdout());
    // The fixture has exactly one Trap Card (A Feint Plan). Nekroz
    // Kaleidoscope itself is a Spell Card, so the filter excludes it, but
    // the Trap Card still surfaces (k=200 covers the whole 8-card fixture,
    // so every card is a fusion candidate regardless of relevance).
    expect(result.cards).toHaveLength(1);
    expect(result.cards[0].card.name).toBe('A Feint Plan');
    expect(result.cards[0].card.type).toBe('Trap Card');
  });

  it('returns 1 with the sync hint for question when the catalog is empty', async () => {
    const home = tempHome();
    const io = fakeIo();

    const exitCode = await run(
      ['node', 'yugi-cli', 'question', 'test'],
      { YUGI_CLI_HOME: home },
      io,
    );

    expect(exitCode).toBe(1);
    expect(io.getStdout()).toBe('');
    expect(io.getStderr()).toContain('Catalog is empty');
  });

  it('returns 1 with a vector-index hint for question when no index has been built', async () => {
    const home = tempHome();
    await run(
      ['node', 'yugi-cli', 'sync', '--json'],
      { YUGI_CLI_HOME: home },
      fakeIo(),
      { fetch: fakeCatalogFetch() },
    );

    const io = fakeIo();
    const exitCode = await run(
      ['node', 'yugi-cli', 'question', 'test'],
      { YUGI_CLI_HOME: home },
      io,
    );

    expect(exitCode).toBe(1);
    expect(io.getStdout()).toBe('');
    expect(io.getStderr()).toContain('No vector index');
  });

  it('analyzes a ygoprodeck deck URL end to end against the synced deck cards', async () => {
    const home = tempHome();
    const deckCards = readFileSync(
      fileURLToPath(
        new URL(
          '../adapters/ygoprodeck/fixtures/deck-739740-cards.json',
          import.meta.url,
        ),
      ),
      'utf8',
    );
    const deckPage = readFileSync(
      fileURLToPath(
        new URL(
          '../adapters/ygoprodeck/fixtures/deck-page-739740.html',
          import.meta.url,
        ),
      ),
      'utf8',
    );
    const deckFetch = (async (input: string | URL | Request) => {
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
        return new Response(deckCards, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('https://ygoprodeck.com/deck/')) {
        return new Response(deckPage, {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    }) as typeof fetch;
    const env = { YUGI_CLI_HOME: home };
    await run(['node', 'yugi-cli', 'sync', '--json'], env, fakeIo(), {
      fetch: deckFetch,
    });

    const io = fakeIo();
    const exitCode = await run(
      [
        'node',
        'yugi-cli',
        'deck',
        'https://ygoprodeck.com/deck/ars-magna-elfnote-739740',
        '--json',
      ],
      env,
      io,
      { fetch: deckFetch },
    );

    expect(exitCode).toBe(0);
    expect(io.getStderr()).toBe('');
    const result = JSON.parse(io.getStdout());
    expect(result.deck.main).toHaveLength(24);
    expect(result.deck.extra).toHaveLength(15);
  });
});
