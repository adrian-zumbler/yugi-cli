import { CommanderError } from 'commander';
import { buildProgram } from '../adapters/cli/program.js';
import {
  buildContainer,
  type Container,
  type ContainerOverrides,
} from './container.js';

export interface RunIO {
  stdout: { write(text: string): unknown };
  stderr: { write(text: string): unknown };
}

export async function run(
  argv: string[],
  env: NodeJS.ProcessEnv,
  io: RunIO,
  overrides: ContainerOverrides = {},
): Promise<number> {
  let container: Container | undefined;

  try {
    container = buildContainer(env, overrides);
    const program = buildProgram(container);
    program.exitOverride();
    program.configureOutput({
      writeOut: (text) => {
        io.stdout.write(text);
      },
      writeErr: (text) => {
        io.stderr.write(text);
      },
    });

    await program.parseAsync(argv);

    return 0;
  } catch (error) {
    if (error instanceof CommanderError) {
      return error.exitCode;
    }

    const message = error instanceof Error ? error.message : String(error);
    io.stderr.write(`yugi-cli: ${message}\n`);
    return 1;
  } finally {
    container?.close();
  }
}
