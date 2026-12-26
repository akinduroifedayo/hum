import { t } from "@hum/i18n/web";
import {
  countImport,
  type ImportBatch,
  type ImportCounts,
  type ImportKind,
  type ImportPreview,
  importKinds,
  importTotal,
} from "@hum/session";
import { importCopy as words } from "../import-copy.ts";
import { choiceOf, type Draft } from "../import-model.ts";

/** What stays out of one file or sheet, by the names of its columns. */
export interface LeftOutFile {
  file: string;
  columns: string[];
}

/** The columns no kind takes, under the file they are in. */
export const leftOutByFile = (drafts: readonly Draft[]): LeftOutFile[] =>
  drafts.flatMap(({ source, table, matches, split }) => {
    if (!table || matches.length === 0) return [];
    const columns = table.headers.flatMap((_, index) =>
      split?.column !== index &&
      matches.every((m) => choiceOf(m, index) === "left_out")
        ? [words.columnName(table.headers, index)]
        : [],
    );
    return columns.length > 0 ? [{ file: source.name, columns }] : [];
  });

/** What the dialog says will come in and what won't, one short line each. */
export function dialogLines(
  { outcomes, counts }: ImportPreview,
  leftOut: readonly LeftOutFile[],
  singleKind?: ImportKind,
): string[] {
  const here = counts.no_change + counts.skipped;
  const columns = leftOut.reduce((sum, file) => sum + file.columns.length, 0);
  return [
    ...importKinds.flatMap((kind) => {
      const { new: coming } = countImport(
        outcomes.filter((o) => (o.kind ?? singleKind) === kind),
      );
      return coming > 0 ? [words.stateReady(kind, coming)] : [];
    }),
    ...(columns > 0 ? [words.columnsStayOut(columns)] : []),
    ...(counts.error > 0 ? [words.dialogErrors(counts.error)] : []),
    ...(here > 0 ? [words.dialogHere(here)] : []),
  ];
}

/** What a check found. `refreshed` is for when an import can also update records (#1497). */
type Found = ImportCounts & { refreshed?: number };

/** How many records an import would add or refresh. */
export const comesIn = (counts: Found): number =>
  counts.new + (counts.refreshed ?? 0);

/**
 * Why pressing `Import` would do nothing, or null when it would do something.
 * Records of a kind Hum can't import are left out like any other.
 */
export function nothingComesIn(counts: Found, files: number): string | null {
  if (comesIn(counts) > 0) return null;
  const total = importTotal(counts);
  if (total === 0) return t("web.import.noneNewLeft");
  if (counts.error === total) return t("web.import.noneYet");
  if (counts.left_out === total) return words.allLeftOut(total);
  if (counts.no_change + counts.skipped === total)
    return files > 1
      ? t("web.import.nothingNewFiles")
      : t("web.import.nothingNew");
  return t("web.import.noneNewLeft");
}

/** The line that says where the import stands. */
export function importHeadline({
  left,
  named,
  singleKind,
  files,
  counts,
  answered,
  online,
}: {
  /** Decisions still to make. */
  left: number;
  /** Whether every file has a column for its records' names. */
  named: boolean;
  singleKind?: ImportKind;
  files: number;
  counts: Found | null;
  /** Hum answered for these choices, though perhaps with a refusal or a failure. */
  answered: boolean;
  online: boolean;
}): string {
  if (left > 0)
    return singleKind
      ? words.stateDecide(singleKind, left)
      : words.decisions(left);
  if (!named) return t("web.import.needsName");
  if (counts) {
    const nothing = nothingComesIn(counts, files);
    if (nothing) return nothing;
    // Only refreshed records. #1497 brings the words for them.
    if (counts.new === 0) return t("web.import.nothingSaved");
    return singleKind
      ? words.stateReady(singleKind, counts.new)
      : t("web.import.setReady", {
          count: counts.new,
          n: words.number(counts.new),
        });
  }
  return answered || !online
    ? t("web.import.nothingSaved")
    : t("web.import.checking");
}

/** The kinds an import has left in Hum here. Empty until the list of imports has answered. */
export const kindsInHum = (
  batches: readonly ImportBatch[] | null,
): ImportKind[] =>
  importKinds.filter((kind) =>
    batches?.some((batch) => batch.kinds_in_hum?.includes(kind)),
  );

/** Why `None of these` can't be the answer for this file, or null while it can. */
export function noneRefused({
  kind,
  site,
  inHum,
  shared,
}: {
  kind: ImportKind;
  site: string;
  inHum: readonly ImportKind[];
  /** Another file of this import holds the same kind. */
  shared: boolean;
}): string | null {
  if (inHum.includes(kind))
    return words.refusal({ error: "needs_identifying_column" }, kind, site, []);
  return shared ? t("web.import.needsSourceId") : null;
}
