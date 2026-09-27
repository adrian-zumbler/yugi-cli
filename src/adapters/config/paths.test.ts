import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  resolveDatabasePath,
  resolveHomeDir,
  resolveModelsDir,
} from './paths.js';

describe('resolveHomeDir', () => {
  it('defaults to ~/.yugi-cli when YUGI_CLI_HOME is not set', () => {
    expect(resolveHomeDir({})).toBe(join(homedir(), '.yugi-cli'));
  });
});

describe('resolveDatabasePath', () => {
  it('appends cards.db to the resolved home directory', () => {
    expect(resolveDatabasePath({ YUGI_CLI_HOME: '/tmp/custom-home' })).toBe(
      join('/tmp/custom-home', 'cards.db'),
    );
  });
});

describe('resolveModelsDir', () => {
  it('appends models to the resolved home directory', () => {
    expect(resolveModelsDir({ YUGI_CLI_HOME: '/tmp/custom-home' })).toBe(
      join('/tmp/custom-home', 'models'),
    );
  });
});
