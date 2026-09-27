import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { buildProgram } from './program.js';

const require = createRequire(import.meta.url);
const packageJson = require('../../../package.json') as { version: string };

describe('buildProgram', () => {
  it('exposes the CLI name', () => {
    const program = buildProgram({ version: packageJson.version });

    expect(program.name()).toBe('yugi-cli');
  });

  it('prints the package.json version with --version', () => {
    const program = buildProgram({ version: packageJson.version });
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
