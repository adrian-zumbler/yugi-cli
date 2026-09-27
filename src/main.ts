#!/usr/bin/env node
import { buildProgram } from './adapters/cli/program.js';
import { buildContainer } from './composition/container.js';

const container = buildContainer();
const program = buildProgram(container);

await program.parseAsync(process.argv);
