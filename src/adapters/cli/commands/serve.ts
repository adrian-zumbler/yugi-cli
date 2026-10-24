import type { Server } from 'node:http';
import type { Command } from 'commander';

const DEFAULT_PORT = 4312;
const DEFAULT_HOST = '127.0.0.1';

interface ServeCommandOptions {
  port: string;
  host: string;
}

function writeOut(program: Command, text: string): void {
  program.configureOutput().writeOut?.(text);
}

function parsePort(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const port = Number(value);
  return port >= 0 && port <= 65535 ? port : null;
}

/**
 * Registers `serve`, which runs the local deck-analysis portal. `createWebServer`
 * is injected (never imported here) so this CLI adapter never imports the web
 * adapter, and so tests can supply a fake server. The action resolves only once
 * the server closes (on SIGINT/SIGTERM or otherwise), so `run()` closes the
 * container afterwards instead of calling `process.exit`.
 */
export function registerServeCommand(
  program: Command,
  createWebServer: () => Promise<Server>,
): void {
  program
    .command('serve')
    .description(
      'Run the local deck-analysis portal (HTTP, localhost only by default)',
    )
    .option('--port <n>', 'port to listen on', String(DEFAULT_PORT))
    .option('--host <host>', 'host to bind', DEFAULT_HOST)
    .action(async (options: ServeCommandOptions) => {
      const port = parsePort(options.port);
      if (port === null) {
        program.error(`invalid port: ${options.port}`, { exitCode: 1 });
        return;
      }
      const server = await createWebServer();
      await new Promise<void>((resolve, reject) => {
        const shutdown = () => {
          server.close();
        };
        const cleanup = () => {
          process.off('SIGINT', shutdown);
          process.off('SIGTERM', shutdown);
        };
        process.on('SIGINT', shutdown);
        process.on('SIGTERM', shutdown);
        server.once('error', (error) => {
          cleanup();
          reject(error);
        });
        server.once('close', () => {
          cleanup();
          resolve();
        });
        server.listen(port, options.host, () => {
          writeOut(
            program,
            `yugi-cli portal: http://${options.host}:${port}\n`,
          );
        });
      }).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        program.error(message, { exitCode: 1 });
      });
    });
}
