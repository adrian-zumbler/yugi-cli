// Pure HTML-string renderers. Every dynamic string goes through `escapeHtml`.
import type {
  ApiCard,
  DeckAnalysis,
  DeckEdge,
  DeckProbabilities,
  DeckRoles,
  DeckStats,
  DeckViolation,
  MaterialOption,
} from './api.js';

const MAX_CANDIDATES = 8;
const THUMB_WIDTH = 72;

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const e = escapeHtml;

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function section(title: string, body: string): string {
  return `<section class="panel"><h2 class="label">${e(title)}</h2>${body}</section>`;
}

function counts(record: Record<string, number>, numericKeys = false): string {
  const entries = Object.entries(record);
  if (numericKeys) entries.sort((a, b) => Number(a[0]) - Number(b[0]));
  if (entries.length === 0) return '<span class="dim">none</span>';
  return entries
    .map(([key, n]) => `<span class="chip">${e(key)} <b>${n}</b></span>`)
    .join(' ');
}

export function renderSummary(result: DeckAnalysis): string {
  const { main, extra, side } = result.stats.counts;
  return section(
    'Deck',
    `<p class="title">${e(result.deck.name ?? '(unnamed)')}</p>
<p class="mono">format ${e(result.format.toUpperCase())} · main ${main.copies} (${main.unique} unique) · extra ${extra.copies} · side ${side.copies}</p>`,
  );
}

export function renderLegality(violations: DeckViolation[]): string {
  const heading = `${violations.length} ${violations.length === 1 ? 'violation' : 'violations'}`;
  const items = violations
    .map(
      (v) =>
        `<li><span class="mono dim">${e(v.kind)}</span> ${e(v.message)}</li>`,
    )
    .join('');
  return section(
    'Legality',
    `<p class="mono">${e(heading)}</p>${items === '' ? '' : `<ul class="list">${items}</ul>`}`,
  );
}

export function renderStats(stats: DeckStats): string {
  const { main, extra } = stats;
  return section(
    'Statistics',
    `<p class="mono">Monsters ${main.monsters} · Spells ${main.spells} · Traps ${main.traps}</p>
<dl class="kv">
<dt>Levels</dt><dd>${counts(main.byLevel, true)}</dd>
<dt>Attributes</dt><dd>${counts(main.byAttribute)}</dd>
<dt>Races</dt><dd>${counts(main.byRace)}</dd>
<dt>Archetypes</dt><dd>${counts(main.byArchetype)}</dd>
<dt>Extra deck</dt><dd>${counts(extra.byFrame)}</dd>
</dl>`,
  );
}

export function renderRoles(roles: DeckRoles): string {
  const rows = roles.assignments
    .map((a) => {
      const tagged =
        a.source === 'tag' ? ' <span class="chip">tagged</span>' : '';
      const evidence =
        a.evidence === null
          ? ''
          : `<div class="evidence">${e(oneLine(a.evidence))}</div>`;
      return `<li><span class="mono role">${e(a.role)}</span> <span class="mono dim">x${a.copies}</span> ${e(a.card.name)}${tagged}${evidence}</li>`;
    })
    .join('');
  return section(
    'Roles',
    `<p>${counts(roles.counts)}</p><ul class="list">${rows}</ul>`,
  );
}

export function renderOdds(probabilities: DeckProbabilities): string {
  const rows = probabilities.hands
    .map(
      (h) =>
        `<tr><th scope="row">${h.handSize} cards</th><td>${percent(h.atLeastOneStarter)}</td><td>${percent(h.atLeastOneHandTrap)}</td><td>${percent(h.atLeastOneBrick)}</td><td>${percent(h.starterAndNoBrick)}</td></tr>`,
    )
    .join('');
  return section(
    'Opening hand odds',
    `<p class="mono dim">deck ${probabilities.deckSize} · starters ${probabilities.starters} · hand traps ${probabilities.handTraps} · bricks ${probabilities.bricks}</p>
<div class="scroll"><table class="mono"><thead><tr><th></th><th>starter</th><th>hand trap</th><th>brick</th><th>starter &amp; no brick</th></tr></thead><tbody>${rows}</tbody></table></div>`,
  );
}

function thumbnail(card: ApiCard | undefined, name: string): string {
  if (!card || card.imageUrl === null) {
    return `<span class="thumb thumb-empty" aria-hidden="true"></span>`;
  }
  return `<img src="${e(card.imageUrl)}" class="thumb" loading="lazy" width="${THUMB_WIDTH}" alt="${e(name)}">`;
}

function edgeRow(edge: DeckEdge): string {
  return `<li><span class="mono kind">${e(edge.kind)}</span> → ${e(edge.to.name)} <span class="mono dim">(${edge.confidence})</span><div class="evidence">${e(oneLine(edge.evidence))}</div></li>`;
}

export function renderInteractions(result: DeckAnalysis): string {
  const cards = new Map<number, ApiCard>();
  for (const list of [result.deck.main, result.deck.extra, result.deck.side]) {
    for (const entry of list) cards.set(entry.card.id, entry.card);
  }
  const blocks = result.graph.cards
    .filter((c) => c.outgoing.length > 0)
    .map((c) => {
      const card = cards.get(c.id);
      const name = card
        ? `<a href="${e(card.ygoprodeckUrl)}" target="_blank" rel="noopener noreferrer">${e(c.name)}</a>`
        : e(c.name);
      return `<article class="card">${thumbnail(card, c.name)}<div class="card-body"><h3>${name} <span class="mono dim">x${c.copies}</span></h3><ul class="list">${c.outgoing.map(edgeRow).join('')}</ul></div></article>`;
    })
    .join('');
  return section(
    'Interactions',
    `<p class="mono dim">${result.graph.edges.length} edges</p>${blocks}`,
  );
}

function candidateList(names: string[]): string {
  if (names.length === 0) return '<span class="dim">no candidates</span>';
  const shown = names.slice(0, MAX_CANDIDATES).map(e).join(', ');
  const rest = names.length - MAX_CANDIDATES;
  return rest > 0 ? `${shown}, +${rest} more` : shown;
}

export function renderMaterials(options: MaterialOption[]): string {
  const blocks = options
    .map((o) => {
      const level = o.level === null ? '' : `, Level ${o.level}`;
      const fragments = o.fragments
        .map(
          (f) =>
            `<li><span class="mono">${e(f.text)}</span>: ${candidateList(f.candidates.map((c) => c.name))}</li>`,
        )
        .join('');
      const example =
        o.example === null
          ? 'no full set in this deck'
          : o.example.map((c) => e(c.name)).join(' + ');
      return `<article class="material"><h3>${e(o.target.name)} <span class="mono dim">(${e(o.summonKind)}${level})</span></h3><ul class="list">${fragments}</ul><p class="mono dim">example: ${example}</p></article>`;
    })
    .join('');
  return section(
    'Extra Deck materials',
    blocks === '' ? '<p class="dim">none</p>' : blocks,
  );
}

export function renderError(message: string): string {
  return `<div class="error" role="alert">${e(message)}</div>`;
}
