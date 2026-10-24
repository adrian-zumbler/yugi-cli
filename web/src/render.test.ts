import { describe, expect, it } from 'vitest';
import type { ApiCard, DeckAnalysis } from './api.js';
import {
  escapeHtml,
  renderError,
  renderInteractions,
  renderLegality,
  renderMaterials,
  renderOdds,
  renderRoles,
  renderStats,
  renderSummary,
} from './render.js';

function card(id: number, name: string, imageUrl: string | null): ApiCard {
  return {
    id,
    name,
    imageUrl,
    ygoprodeckUrl: `https://ygoprodeck.com/card/${id}`,
  };
}

const lucina = card(1, 'Elfnote <Lucina>', 'https://img.test/1.jpg');
const junoldo = card(2, 'Elfnote "Junoldo"', null);

function analysis(): DeckAnalysis {
  const edge = {
    from: { id: 1, name: lucina.name },
    to: { id: 2, name: junoldo.name },
    kind: 'searches' as const,
    evidence: 'add 1 "Elfnote" monster <b>from your Deck</b>',
    confidence: 0.9,
  };
  return {
    deck: {
      name: 'Ars <Magna>',
      main: [
        { card: lucina, copies: 3 },
        { card: junoldo, copies: 2 },
      ],
      extra: [],
      side: [],
    },
    format: 'tcg',
    includeSide: false,
    stats: {
      counts: {
        main: { copies: 5, unique: 2 },
        extra: { copies: 0, unique: 0 },
        side: { copies: 0, unique: 0 },
      },
      main: {
        monsters: 5,
        spells: 0,
        traps: 0,
        byLevel: { '4': 5 },
        byAttribute: { LIGHT: 5 },
        byRace: { Spellcaster: 5 },
        byArchetype: { Elfnote: 5 },
      },
      extra: { byFrame: { fusion: 0, synchro: 0, xyz: 0, link: 0 } },
      violations: [
        {
          kind: 'forbidden',
          section: 'main',
          cardId: 1,
          cardName: lucina.name,
          message: 'Elfnote <Lucina> is Forbidden in TCG',
        },
      ],
    },
    graph: {
      cards: [
        {
          id: 1,
          name: lucina.name,
          section: 'main',
          copies: 3,
          outgoing: [edge],
          incoming: [],
        },
        {
          id: 2,
          name: junoldo.name,
          section: 'main',
          copies: 2,
          outgoing: [],
          incoming: [edge],
        },
      ],
      edges: [edge],
      materialOptions: [
        {
          target: { id: 9, name: 'June Pride' },
          summonKind: 'Synchro',
          level: 10,
          line: '1 Tuner + 1+ non-Tuner monsters',
          fragments: [
            {
              text: '1 Tuner',
              min: 1,
              max: 1,
              nonTuner: false,
              candidates: Array.from({ length: 10 }, (_, i) => ({
                id: 100 + i,
                name: `Tuner ${i}`,
              })),
            },
            {
              text: '1+ non-Tuner monsters',
              min: 1,
              max: null,
              nonTuner: true,
              candidates: [],
            },
          ],
          example: null,
        },
        {
          target: { id: 10, name: 'Number 90' },
          summonKind: 'Xyz',
          level: null,
          line: '2 Level 8 monsters',
          fragments: [
            {
              text: '2 Level 8 monsters',
              min: 2,
              max: 2,
              nonTuner: false,
              candidates: [{ id: 5, name: 'Ars Magna' }],
            },
          ],
          example: [
            { id: 5, name: 'Ars Magna' },
            { id: 6, name: 'Ars Magna II' },
          ],
        },
      ],
      report: { structuredSpecs: 2, broadSpecsSkipped: 0, unresolvedSpecs: 1 },
    },
    roles: {
      assignments: [
        {
          card: { id: 1, name: lucina.name },
          copies: 3,
          role: 'starter',
          source: 'heuristic',
          evidence: 'add "Elfnote" <script>alert(1)</script>',
        },
        {
          card: { id: 2, name: junoldo.name },
          copies: 2,
          role: 'brick',
          source: 'tag',
          evidence: null,
        },
      ],
      counts: {
        starter: 3,
        extender: 0,
        hand_trap: 0,
        non_engine: 0,
        brick: 2,
      },
    },
    probabilities: {
      deckSize: 5,
      starters: 3,
      handTraps: 0,
      bricks: 2,
      hands: [
        {
          handSize: 5,
          atLeastOneStarter: 0.93751,
          atLeastOneHandTrap: 0,
          atLeastOneBrick: 1,
          starterAndNoBrick: 0.5,
        },
      ],
    },
  };
}

describe('escapeHtml', () => {
  it('escapes the five HTML-significant characters', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
    );
  });
});

describe('renderSummary', () => {
  it('shows the escaped deck name, format and section sizes', () => {
    const html = renderSummary(analysis());
    expect(html).toContain('Ars &lt;Magna&gt;');
    expect(html).not.toContain('Ars <Magna>');
    expect(html).toContain('TCG');
    expect(html).toContain('main 5');
  });

  it('falls back to (unnamed)', () => {
    const a = analysis();
    a.deck.name = null;
    expect(renderSummary(a)).toContain('(unnamed)');
  });
});

describe('renderLegality', () => {
  it('lists violations escaped', () => {
    const html = renderLegality(analysis().stats.violations);
    expect(html).toContain('1 violation');
    expect(html).toContain('Elfnote &lt;Lucina&gt; is Forbidden in TCG');
  });

  it('states when the deck is legal', () => {
    expect(renderLegality([])).toContain('0 violations');
  });
});

describe('renderStats', () => {
  it('prints type counts and breakdowns', () => {
    const html = renderStats(analysis().stats);
    expect(html).toContain('Monsters');
    expect(html).toContain('LIGHT');
    expect(html).toContain('Elfnote');
  });
});

describe('renderRoles', () => {
  it('escapes evidence and marks tagged roles', () => {
    const html = renderRoles(analysis().roles);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('tagged');
    expect(html).toContain('hand_trap');
  });
});

describe('renderOdds', () => {
  it('formats percentages with one decimal', () => {
    const html = renderOdds(analysis().probabilities);
    expect(html).toContain('93.8%');
    expect(html).toContain('100.0%');
    expect(html).toContain('5 cards');
  });
});

describe('renderInteractions', () => {
  it('renders thumbnail, link, copies and edges for cards with outgoing edges', () => {
    const html = renderInteractions(analysis());
    expect(html).toContain('<img src="https://img.test/1.jpg"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('href="https://ygoprodeck.com/card/1"');
    expect(html).toContain('x3');
    expect(html).toContain('searches');
    expect(html).toContain('Elfnote &quot;Junoldo&quot;');
    expect(html).toContain('(0.9)');
    expect(html).toContain('&lt;b&gt;from your Deck&lt;/b&gt;');
  });

  it('omits cards with no outgoing edges', () => {
    const html = renderInteractions(analysis());
    expect(html).not.toContain('card/2"');
  });
});

describe('renderMaterials', () => {
  it('caps candidates at 8 and reports the rest', () => {
    const html = renderMaterials(analysis().graph.materialOptions);
    expect(html).toContain('Tuner 7');
    expect(html).not.toContain('Tuner 8');
    expect(html).toContain('+2 more');
  });

  it('shows the example or that no full set exists', () => {
    const html = renderMaterials(analysis().graph.materialOptions);
    expect(html).toContain('no full set in this deck');
    expect(html).toContain('Ars Magna + Ars Magna II');
  });

  it('marks fragments without candidates', () => {
    expect(renderMaterials(analysis().graph.materialOptions)).toContain(
      'no candidates',
    );
  });
});

describe('renderError', () => {
  it('escapes the message', () => {
    const html = renderError('bad <input>');
    expect(html).toContain('bad &lt;input&gt;');
    expect(html).toContain('role="alert"');
  });
});
