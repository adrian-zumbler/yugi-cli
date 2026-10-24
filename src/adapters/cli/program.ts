import type { Server } from 'node:http';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { Command } from 'commander';
import type { DeckSource } from '../../application/ports/deck-source.js';
import type { AnalyzeDeck } from '../../application/use-cases/analyze-deck.js';
import type { AskQuestion } from '../../application/use-cases/ask-question.js';
import type { BuildCardGraph } from '../../application/use-cases/build-card-graph.js';
import type { FindInteractions } from '../../application/use-cases/find-interactions.js';
import type { FindPaths } from '../../application/use-cases/find-paths.js';
import type { GetCard } from '../../application/use-cases/get-card.js';
import type { GetCatalogStatus } from '../../application/use-cases/get-catalog-status.js';
import type { IndexCatalog } from '../../application/use-cases/index-catalog.js';
import type { SearchCards } from '../../application/use-cases/search-cards.js';
import type { SyncCatalog } from '../../application/use-cases/sync-catalog.js';
import { registerCardCommand } from './commands/card.js';
import { registerDeckCommand } from './commands/deck.js';
import { registerGraphCommand } from './commands/graph.js';
import { registerIndexCommand } from './commands/index.js';
import { registerInteractionsCommand } from './commands/interactions.js';
import { registerMcpCommand } from './commands/mcp.js';
import { registerPathCommand } from './commands/path.js';
import { registerQuestionCommand } from './commands/question.js';
import { registerSearchCommand } from './commands/search.js';
import { registerServeCommand } from './commands/serve.js';
import { registerStatusCommand } from './commands/status.js';
import { registerSyncCommand } from './commands/sync.js';

export interface BuildProgramDeps {
  version: string;
  getCatalogStatus: GetCatalogStatus;
  syncCatalog: SyncCatalog;
  searchCards: SearchCards;
  getCard: GetCard;
  indexCatalog: IndexCatalog;
  askQuestion: AskQuestion;
  findInteractions: FindInteractions;
  buildCardGraph: BuildCardGraph;
  findPaths: FindPaths;
  analyzeDeck: AnalyzeDeck;
  deckSource: DeckSource;
  /** Reads deck files; defaults to `node:fs`, injectable for tests. */
  readFile?: (path: string) => string;
  /**
   * Builds the MCP server; injected so this CLI adapter never imports the MCP
   * adapter directly, and async because the container only loads the MCP SDK
   * and adapter on first use (dynamic `import()`), so every other command
   * stays fast.
   */
  createMcpServer: () => Promise<McpServer>;
  /** Builds the transport the `mcp` command connects to; real stdio (loaded on first use) in production, a fake in tests. */
  createTransport: () => Promise<Transport>;
  /**
   * Builds the HTTP server behind `serve`; injected so this CLI adapter never
   * imports the web adapter, and async so `node:http` and the adapter load
   * only when `serve` runs.
   */
  createWebServer: () => Promise<Server>;
}

export function buildProgram(deps: BuildProgramDeps): Command {
  const program = new Command();

  program.name('yugi-cli');
  program.version(deps.version);

  registerStatusCommand(program, deps.getCatalogStatus);
  registerSyncCommand(program, deps.syncCatalog);
  registerSearchCommand(program, deps.searchCards);
  registerCardCommand(program, deps.getCard);
  registerIndexCommand(program, deps.indexCatalog);
  registerQuestionCommand(program, deps.askQuestion);
  registerInteractionsCommand(program, deps.findInteractions);
  registerGraphCommand(program, deps.buildCardGraph);
  registerPathCommand(program, deps.findPaths);
  registerDeckCommand(program, {
    analyzeDeck: deps.analyzeDeck,
    deckSource: deps.deckSource,
    ...(deps.readFile !== undefined ? { readFile: deps.readFile } : {}),
  });
  registerMcpCommand(program, deps.createMcpServer, deps.createTransport);
  registerServeCommand(program, deps.createWebServer);

  return program;
}
