import { readFileSync } from 'node:fs';
import type { Command } from 'commander';
import type { DeckSource } from '../../../application/ports/deck-source.js';
import type {
  AnalyzeDeck,
  AnalyzeDeckInput,
  AnalyzeDeckResult,
} from '../../../application/use-cases/analyze-deck.js';
import { parseDeckText, parseYdk } from '../../../domain/deck.js';
import type { DeckRole } from '../../../domain/deck-roles.js';
import type { DeckFormat } from '../../../domain/deck-stats.js';

export interface DeckCommandDeps {
  analyzeDeck: AnalyzeDeck;
  deckSource: DeckSource;
  readFile?: (path: string) => string;
}

interface DeckCommandOptions {
  json?: boolean;
  format?: string;
  includeSide?: boolean;
  tag?: string[];
}

const URL_INPUT = /^https?:\/\//;
const MAX_LISTED = 6;

function writeOut(program: Command, text: string): void {
  program.configureOutput().writeOut?.(text);
}

function parseTags(program: Command, raw: string[]): Record<string, DeckRole> {
  const tags: Record<string, DeckRole> = {};
  for (const entry of raw) {
    const at = entry.lastIndexOf('=');
    if (at <= 0 || at === entry.length - 1) {
      program.error(
        `invalid --tag "${entry}": expected <card>=<role> (e.g. "Ash Blossom & Joyous Spring=hand_trap")`,
        { exitCode: 1 },
      );
    }
    // The role is validated by the use case, which rejects unknown roles.
    tags[entry.slice(0, at).trim()] = entry.slice(at + 1).trim() as DeckRole;
  }
  return tags;
}

function capped(names: string[]): string {
  if (names.length <= MAX_LISTED) return names.join(', ');
  return `${names.slice(0, MAX_LISTED).join(', ')}, +${names.length - MAX_LISTED} more`;
}

function counts(record: Record<string, number>, numericKeys = false): string {
  const entries = Object.entries(record);
  if (numericKeys) entries.sort((a, b) => Number(a[0]) - Number(b[0]));
  return entries
    .map(([key, n]) => (numericKeys ? `${key} x${n}` : `${key} ${n}`))
    .join(', ');
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function formatDeckResult(result: AnalyzeDeckResult): string {
  const { stats, roles, probabilities, graph } = result;
  const { counts: sections, main, extra, violations } = stats;
  const lines: string[] = [
    `Deck: ${result.deck.name ?? '(unnamed)'}  format: ${result.format}  main ${sections.main.copies} (${sections.main.unique} unique)  extra ${sections.extra.copies}  side ${sections.side.copies}`,
    `Legality: ${violations.length} ${violations.length === 1 ? 'violation' : 'violations'}`,
  ];
  for (const v of violations) {
    lines.push(`  ${v.kind.padEnd(20)} ${v.message}`);
  }
  lines.push(
    `Main deck: monsters ${main.monsters}, spells ${main.spells}, traps ${main.traps}`,
    `  Levels: ${counts(main.byLevel, true)}`,
    `  Attributes: ${counts(main.byAttribute)}`,
    `  Races: ${counts(main.byRace)}`,
    `  Archetypes: ${counts(main.byArchetype)}`,
    `Extra deck: ${counts(extra.byFrame)}`,
    `Roles: ${counts(roles.counts)}`,
  );
  for (const a of roles.assignments) {
    const note = a.source === 'tag' ? ' (tagged)' : '';
    const evidence = a.evidence === null ? '' : `: "${oneLine(a.evidence)}"`;
    lines.push(
      `  ${a.role.padEnd(11)} x${a.copies} ${a.card.name}${note}${evidence}`,
    );
  }
  for (const h of probabilities.hands) {
    lines.push(
      `Opening hand (${h.handSize} cards): starter ${percent(h.atLeastOneStarter)}, hand trap ${percent(h.atLeastOneHandTrap)}, brick ${percent(h.atLeastOneBrick)}, starter & no brick ${percent(h.starterAndNoBrick)}`,
    );
  }
  lines.push(`Interactions: ${graph.edges.length} edges`);
  for (const card of graph.cards) {
    if (card.outgoing.length === 0) continue;
    lines.push(`  ${card.name}`);
    for (const e of card.outgoing) {
      lines.push(
        `    ${e.kind} -> ${e.to.name} (${e.confidence}): "${oneLine(e.evidence)}"`,
      );
    }
  }
  lines.push('Extra Deck materials:');
  for (const option of graph.materialOptions) {
    const level = option.level === null ? '' : `, Level ${option.level}`;
    const fragments = option.fragments
      .map(
        (f) =>
          `${f.text} [${f.candidates.length === 0 ? 'none' : capped(f.candidates.map((c) => c.name))}]`,
      )
      .join(' + ');
    lines.push(
      `  ${option.target.name} (${option.summonKind}${level}): ${fragments}`,
      `    example: ${option.example === null ? 'none' : option.example.map((c) => c.name).join(' + ')}`,
    );
  }
  return `${lines.join('\n')}\n`;
}

export function registerDeckCommand(
  program: Command,
  deps: DeckCommandDeps,
): void {
  const readFile = deps.readFile ?? ((path) => readFileSync(path, 'utf8'));

  program
    .command('deck <input>')
    .description(
      'Analyze a deck from a ygoprodeck.com deck URL, a .ydk file, or a plain-text list',
    )
    .option('--json', 'print the result as JSON')
    .option('--format <name>', 'banlist/legality format: tcg (default) or ocg')
    .option('--include-side', 'include the Side Deck in the interaction graph')
    .option(
      '--tag <card=role>',
      'override a card role (starter, extender, hand_trap, non_engine, brick); repeatable',
      (value: string, previous: string[] = []) => [...previous, value],
    )
    .action(async (input: string, options: DeckCommandOptions) => {
      try {
        const tags = parseTags(program, options.tag ?? []);
        const deck = URL_INPUT.test(input)
          ? await deps.deckSource.fetchDeck(input)
          : input.toLowerCase().endsWith('.ydk')
            ? parseYdk(readFile(input))
            : parseDeckText(readFile(input));
        const analyzeInput: AnalyzeDeckInput = {
          deck,
          ...(options.format !== undefined
            ? { format: options.format as DeckFormat }
            : {}),
          ...(options.includeSide ? { includeSide: true } : {}),
          ...(Object.keys(tags).length > 0 ? { tags } : {}),
        };
        const result = await deps.analyzeDeck.execute(analyzeInput);

        writeOut(
          program,
          options.json
            ? `${JSON.stringify(result)}\n`
            : formatDeckResult(result),
        );
      } catch (error) {
        if (error instanceof Error && 'exitCode' in error) throw error;
        const message = error instanceof Error ? error.message : String(error);
        program.error(message, { exitCode: 1 });
      }
    });
}
