#!/usr/bin/env node
import { createRequire } from 'node:module';
import { buildProgram } from './adapters/cli/program.js';

const require = createRequire(import.meta.url);
const packageJson = require('../package.json') as { version: string };

const program = buildProgram({ version: packageJson.version });

await program.parseAsync(process.argv);
