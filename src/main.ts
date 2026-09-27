#!/usr/bin/env node
import { run } from './composition/run.js';

process.exitCode = await run(process.argv, process.env, {
  stdout: process.stdout,
  stderr: process.stderr,
});
