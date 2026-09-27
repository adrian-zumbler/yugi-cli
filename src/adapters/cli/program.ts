import { Command } from 'commander';

export interface BuildProgramDeps {
  version: string;
}

export function buildProgram(deps: BuildProgramDeps): Command {
  const program = new Command();

  program.name('yugi-cli');
  program.version(deps.version);

  return program;
}
