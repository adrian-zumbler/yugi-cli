import type { Command } from 'commander';
import type {
  BuildCardGraph,
  ProgressStage,
} from '../../../application/use-cases/build-card-graph.js';

interface GraphCommandOptions {
  force?: boolean;
  json?: boolean;
}

function writeOut(program: Command, text: string): void {
  program.configureOutput().writeOut?.(text);
}

function writeErr(program: Command, text: string): void {
  program.configureOutput().writeErr?.(text);
}

function formatDuration(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(1)}s`;
}

function percentage(count: number, total: number): string {
  if (total === 0) {
    return '0';
  }
  return ((count / total) * 100).toFixed(1);
}

/**
 * `GraphStatus.catalogVersion` is the same JSON-encoded string
 * `BuildCardGraph` compares statuses against (see
 * `application/use-cases/build-card-graph.ts`'s `encodeCatalogVersion`);
 * this pulls out just the human-readable version for display.
 */
function catalogVersionLabel(encodedCatalogVersion: string): string {
  const parsed = JSON.parse(encodedCatalogVersion) as { version: string };
  return parsed.version;
}

const PROGRESS_MESSAGE: Record<ProgressStage, string> = {
  loading: 'Loading cards...',
  extracting: 'Extracting edges...',
  storing: 'Storing graph...',
};

export function registerGraphCommand(
  program: Command,
  buildCardGraph: BuildCardGraph,
): void {
  program
    .command('graph')
    .description(
      'Extract the card interaction graph (searches/summons/sets/sends/material/mentions) into SQLite',
    )
    .option('--force', 'rebuild even if the graph is already up to date')
    .option('--json', 'print the result as JSON')
    .action(async (options: GraphCommandOptions) => {
      try {
        const result = await buildCardGraph.execute({
          force: options.force,
          onProgress: options.json
            ? undefined
            : (event) => {
                writeErr(program, `${PROGRESS_MESSAGE[event.stage]}\n`);
              },
        });

        if (options.json) {
          writeOut(program, `${JSON.stringify(result)}\n`);
          return;
        }

        if (!result.built) {
          writeOut(
            program,
            `Graph up to date: catalog ${catalogVersionLabel(result.status.catalogVersion)}, ${result.status.edgeCount} edges (extractor v${result.status.extractorVersion})\n`,
          );
          return;
        }

        const report = result.report;
        if (!report) {
          return;
        }

        writeOut(
          program,
          `Built graph: ${report.cardCount} cards, ${result.status.edgeCount} edges in ${formatDuration(result.elapsedMs)}\n`,
        );
        writeOut(
          program,
          `edges: searches ${report.edgesByKind.searches} · summons ${report.edgesByKind.summons} · sets ${report.edgesByKind.sets} · sends ${report.edgesByKind.sends} · material_for ${report.edgesByKind.material_for} · enables ${report.edgesByKind.enables} · mentions ${report.edgesByKind.mentions}\n`,
        );
        writeOut(
          program,
          `coverage: ${report.cardsWithOutgoing} cards (${percentage(report.cardsWithOutgoing, report.cardCount)}%) with outgoing edges, ${report.cardsWithIncoming} (${percentage(report.cardsWithIncoming, report.cardCount)}%) with incoming\n`,
        );
        writeOut(
          program,
          `skipped: ${report.broadSpecsSkipped} broad specs (> 500 matches), ${report.unresolvedSpecs} unresolved specs\n`,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        program.error(message, { exitCode: 1 });
      }
    });
}
