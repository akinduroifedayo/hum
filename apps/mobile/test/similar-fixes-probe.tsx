import { useSimilarFixes } from "../src/work-orders/SimilarFixes";
import type { similarReader } from "../src/work-orders/similar-fixes.ts";

type Options = Parameters<typeof useSimilarFixes>[0];

/** The row and its list, drawn together as a work order draws them. */
export function SimilarFixes({
  reader,
  data,
  ...options
}: Options & { reader: ReturnType<typeof similarReader> }) {
  const completions = () => new Map();
  const { row, list } = useSimilarFixes({
    ...options,
    data: { ...data, similar: { completions, ...data.similar, reader } },
  });
  return (
    <>
      {row}
      {list}
    </>
  );
}
