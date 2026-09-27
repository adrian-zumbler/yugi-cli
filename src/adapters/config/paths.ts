import { homedir } from 'node:os';
import { join } from 'node:path';

export interface EnvLike {
  YUGI_CLI_HOME?: string;
}

export function resolveHomeDir(env: EnvLike): string {
  return env.YUGI_CLI_HOME ?? join(homedir(), '.yugi-cli');
}

export function resolveDatabasePath(env: EnvLike): string {
  return join(resolveHomeDir(env), 'cards.db');
}

export function resolveModelsDir(env: EnvLike): string {
  return join(resolveHomeDir(env), 'models');
}
