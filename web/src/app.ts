import { type CatalogStatus, getStatus, postDeck } from './api.js';
import { detectInput, parseTags } from './input.js';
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

export { detectInput } from './input.js';

const STORAGE_KEY = 'yugi-cli:last-input';

function el<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`missing #${id}`);
  return found as T;
}

const form = el<HTMLFormElement>('deck-form');
const deckText = el<HTMLTextAreaElement>('deck-text');
const deckUrl = el<HTMLInputElement>('deck-url');
const formatSelect = el<HTMLSelectElement>('deck-format');
const includeSide = el<HTMLInputElement>('deck-side');
const tagsText = el<HTMLTextAreaElement>('deck-tags');
const submit = el<HTMLButtonElement>('analyze');
const output = el<HTMLElement>('results');
const catalog = el<HTMLElement>('catalog');

function saveInput(): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        text: deckText.value,
        url: deckUrl.value,
        format: formatSelect.value,
        side: includeSide.checked,
        tags: tagsText.value,
      }),
    );
  } catch {
    // storage unavailable: nothing to persist
  }
}

function restoreInput(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return;
    const saved: unknown = JSON.parse(raw);
    if (typeof saved !== 'object' || saved === null) return;
    const s = saved as Record<string, unknown>;
    if (typeof s.text === 'string') deckText.value = s.text;
    if (typeof s.url === 'string') deckUrl.value = s.url;
    if (s.format === 'tcg' || s.format === 'ocg') formatSelect.value = s.format;
    if (typeof s.side === 'boolean') includeSide.checked = s.side;
    if (typeof s.tags === 'string') tagsText.value = s.tags;
  } catch {
    // ignore unreadable storage
  }
}

function showCatalog(status: CatalogStatus): void {
  const local = status.local;
  catalog.textContent = local
    ? `catalog ${local.version.version} · ${local.cardCount} cards`
    : 'catalog not synced: run `yugi-cli sync`';
}

async function analyze(): Promise<void> {
  saveInput();
  output.setAttribute('aria-busy', 'true');
  submit.disabled = true;
  submit.textContent = 'Analyzing…';
  try {
    const input = detectInput(deckText.value, deckUrl.value);
    if (!input.url && deckText.value.trim() === '') {
      throw new Error('paste a deck list or enter a ygoprodeck.com deck URL');
    }
    const tags = parseTags(tagsText.value);
    const result = await postDeck({
      ...input,
      format: formatSelect.value === 'ocg' ? 'ocg' : 'tcg',
      includeSide: includeSide.checked,
      ...(Object.keys(tags).length > 0 ? { tags } : {}),
    });
    output.innerHTML = [
      renderSummary(result),
      renderLegality(result.stats.violations),
      renderStats(result.stats),
      renderRoles(result.roles),
      renderOdds(result.probabilities),
      renderInteractions(result),
      renderMaterials(result.graph.materialOptions),
    ].join('');
  } catch (error) {
    output.innerHTML = renderError(
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    output.removeAttribute('aria-busy');
    submit.disabled = false;
    submit.textContent = 'Analyze';
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  void analyze();
});

restoreInput();
getStatus().then(showCatalog, (error: unknown) => {
  catalog.innerHTML = escapeHtml(
    error instanceof Error ? error.message : 'catalog status unavailable',
  );
});
