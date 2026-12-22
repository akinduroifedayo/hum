import type { SavedReportDraft } from "./report-builder.ts";
import { settled } from "./settled.ts";

/** What an editor changes, and a draft or publication carries. */
export type ReportContent = Pick<SavedReportDraft, "name" | "definition">;

/** One editing session; undone changes wait in `future`, the next one first. */
export interface ReportEdits {
  readonly past: readonly ReportContent[];
  readonly present: ReportContent;
  readonly future: readonly ReportContent[];
}

export const sameReportContent = (
  a: { name: string; definition: unknown },
  b: { name: string; definition: unknown },
): boolean =>
  a.name === b.name && settled(a.definition) === settled(b.definition);

export const startReportEdits = (present: ReportContent): ReportEdits => ({
  past: [],
  present,
  future: [],
});

export const changeReport = (
  edits: ReportEdits,
  next: ReportContent,
): ReportEdits =>
  sameReportContent(edits.present, next)
    ? edits
    : { past: [...edits.past, edits.present], present: next, future: [] };

export function undoReport(edits: ReportEdits): ReportEdits {
  const previous = edits.past.at(-1);
  return previous
    ? {
        past: edits.past.slice(0, -1),
        present: previous,
        future: [edits.present, ...edits.future],
      }
    : edits;
}

export function redoReport(edits: ReportEdits): ReportEdits {
  const [next, ...future] = edits.future;
  return next
    ? { past: [...edits.past, edits.present], present: next, future }
    : edits;
}
