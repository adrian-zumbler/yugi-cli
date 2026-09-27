import { chmodSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { run } from './run.js';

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
