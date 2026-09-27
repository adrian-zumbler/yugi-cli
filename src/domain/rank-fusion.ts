const DEFAULT_K = 60;

export interface FusedEntry {
  id: number;
  score: number;
  /** 1-based rank of `id` within each input list, in the same order; `null` when absent from that list. */
  ranks: (number | null)[];
}

/**
 * Reciprocal rank fusion: combines several ranked id lists into one, scoring
 * `id` by `Σ 1 / (k + rank)` over the lists it appears in (rank starting at
 * 1). Sorted by score descending, ties broken by id ascending. Within a
 * single input list, a repeated id keeps only its first (best) rank.
 */
export function fuseRanks(
  lists: number[][],
  k: number = DEFAULT_K,
): FusedEntry[] {
  const rankById = new Map<number, (number | null)[]>();

  lists.forEach((list, listIndex) => {
    list.forEach((id, index) => {
      const rank = index + 1;
      let ranks = rankById.get(id);
      if (!ranks) {
        ranks = new Array(lists.length).fill(null);
        rankById.set(id, ranks);
      }
      if (ranks[listIndex] === null) {
        ranks[listIndex] = rank;
      }
    });
  });

  const entries: FusedEntry[] = Array.from(rankById.entries()).map(
    ([id, ranks]) => ({
      id,
      ranks,
      score: ranks.reduce(
        (sum: number, rank) => sum + (rank === null ? 0 : 1 / (k + rank)),
        0,
      ),
    }),
  );

  entries.sort((a, b) => b.score - a.score || a.id - b.id);

  return entries;
}
