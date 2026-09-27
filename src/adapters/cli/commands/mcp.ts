import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { Command } from 'commander';

/**
 * Registers `mcp`, which runs the MCP server over stdio for AI agents.
 * `createMcpServer`/`createTransport` are injected (never imported directly
 * here) so this CLI adapter never imports the MCP adapter, and so tests can
 * connect to a fake transport instead of real stdio. They are async because
 * the container only loads the MCP SDK and adapter (via dynamic `import()`)
 * inside them, on first use, so every other command stays fast. Stdout must
 * stay protocol-only, so nothing is written here in either mode; the action
 * resolves only once the transport reports it has closed, letting `run()`
 * close the container after the client disconnects instead of hanging or
 * calling `process.exit`.
 */
export function registerMcpCommand(
  program: Command,
  createMcpServer: () => Promise<McpServer>,
  createTransport: () => Promise<Transport>,
): void {
  program
    .command('mcp')
    .description('Run the MCP server over stdio for AI agents')
    .action(async () => {
      const server = await createMcpServer();
      const transport = await createTransport();
      await server.connect(transport);
      await new Promise<void>((resolve) => {
        transport.onclose = resolve;
      });
    });
}
