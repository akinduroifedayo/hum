/**
 * A long list shown a page at a time: the first `shown` items, and how many
 * the next `Show N more` adds, at most `step` (0 when all show).
 */
export function showMore<T>(
  items: readonly T[],
  shown: number,
  step = 10,
): { visible: T[]; more: number } {
  const visible = items.slice(0, Math.max(0, shown));
  return {
    visible,
    more: Math.min(step, items.length - visible.length),
  };
}
