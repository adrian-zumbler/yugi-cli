import type { Card } from '../../domain/card.js';

/**
 * Builds the passage text embedded for one card:
 * `<name>. <humanReadableType>. <race>[ <attribute>][. Archetype: <archetype>]. <description>`.
 *
 * Name, type, and archetype carry meaning the description often omits, so
 * they are embedded alongside it rather than relying on the description
 * alone.
 */
export function buildPassage(card: Card): string {
  const segments: string[] = [card.name, card.humanReadableType];

  segments.push(
    card.attribute !== null ? `${card.race} ${card.attribute}` : card.race,
  );

  if (card.archetype !== null) {
    segments.push(`Archetype: ${card.archetype}`);
  }

  segments.push(card.description);

  return segments.join('. ');
}
