import { containsRecordText } from "@hum/session";

export function filterOptions<T>(
  rows: readonly T[],
  query: string,
  text: (row: T) => string,
): readonly T[] {
  const terms = query.trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return rows;
  return rows.filter((row) => {
    const label = text(row);
    return terms.every((term) => containsRecordText(label, term));
  });
}
