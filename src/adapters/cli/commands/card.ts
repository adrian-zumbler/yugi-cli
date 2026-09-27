import type { Command } from 'commander';
import type { GetCard } from '../../../application/use-cases/get-card.js';
import type { Card } from '../../../domain/card.js';

interface CardCommandOptions {
  json?: boolean;
}

const NUMERIC_IDENTIFIER = /^\d+$/;

function writeOut(program: Command, text: string): void {
  program.configureOutput().writeOut?.(text);
}

function formatCardText(card: Card): string {
  const lines: string[] = [];

  lines.push(`${card.name} (${card.id})`);

  const headline = [card.race];
  if (card.attribute !== null) {
    headline.push(card.attribute);
  }
  lines.push(`${card.type} (${card.frameType}) · ${headline.join(' · ')}`);

  const sizing: string[] = [];
  if (card.level !== null) {
    sizing.push(`Level ${card.level}`);
  }
  if (card.linkValue !== null) {
    sizing.push(`LINK-${card.linkValue}`);
  }
  if (card.pendulumScale !== null) {
    sizing.push(`Scale ${card.pendulumScale}`);
  }
  if (sizing.length > 0) {
    lines.push(sizing.join(' · '));
  }

  if (card.atk !== null) {
    lines.push(
      card.def !== null
        ? `ATK ${card.atk} / DEF ${card.def}`
        : `ATK ${card.atk}`,
    );
  }

  if (card.archetype !== null) {
    lines.push(`Archetype: ${card.archetype}`);
  }

  if (card.formats.length > 0) {
    lines.push(`Formats: ${card.formats.join(', ')}`);
  }

  const banlistParts: string[] = [];
  if (card.banlist.tcg !== null) {
    banlistParts.push(`TCG ${card.banlist.tcg}`);
  }
  if (card.banlist.ocg !== null) {
    banlistParts.push(`OCG ${card.banlist.ocg}`);
  }
  if (card.banlist.goat !== null) {
    banlistParts.push(`GOAT ${card.banlist.goat}`);
  }
  if (banlistParts.length > 0) {
    lines.push(`Banlist: ${banlistParts.join(', ')}`);
  }

  const dateParts: string[] = [];
  if (card.tcgDate !== null) {
    dateParts.push(`TCG ${card.tcgDate}`);
  }
  if (card.ocgDate !== null) {
    dateParts.push(`OCG ${card.ocgDate}`);
  }
  if (dateParts.length > 0) {
    lines.push(`Released: ${dateParts.join(', ')}`);
  }

  if (card.mdRarity !== null) {
    lines.push(`Rarity: ${card.mdRarity}`);
  }

  if (card.imageUrl !== null) {
    lines.push(`Image: ${card.imageUrl}`);
  }

  lines.push('');
  lines.push(card.description);
  lines.push('');

  return lines.join('\n');
}

export function registerCardCommand(program: Command, getCard: GetCard): void {
  program
    .command('card <identifier>')
    .description('Show one card in full, by numeric id or exact name')
    .option('--json', 'print the result as JSON')
    .action(async (identifier: string, options: CardCommandOptions) => {
      try {
        const card = await getCard.execute(
          NUMERIC_IDENTIFIER.test(identifier)
            ? { id: Number(identifier) }
            : { name: identifier },
        );

        if (options.json) {
          writeOut(program, `${JSON.stringify(card)}\n`);
          return;
        }

        writeOut(program, formatCardText(card));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        program.error(message, { exitCode: 1 });
      }
    });
}
