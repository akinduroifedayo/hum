import { t } from "@hum/i18n/web";
import {
  fileSizeText,
  type ImportAttachments,
  type ImportCounts,
  type ImportDependents,
  type ImportField,
  type ImportFileProblem,
  type ImportKeptReason,
  type ImportKind,
  type ImportReason,
  type ImportRef,
  type ImportRefusal,
  type ImportResult,
  importResults,
} from "@hum/session";
import type { SupplyProblem } from "./import-supply.ts";

const number = (count: number) => count.toLocaleString("en-US");
const counted = (count: number) => ({ count, n: number(count) });

function andList(items: readonly string[]): string {
  const last = items.at(-1) ?? "";
  if (items.length < 2) return last;
  const rest = items.slice(0, -1);
  return rest.length === 1
    ? t("web.import.listTwo", { first: rest[0] ?? "", last })
    : t("web.import.listMany", { rest: rest.join(", "), last });
}

function orList(items: readonly string[]): string {
  const last = items.at(-1) ?? "";
  return items.length < 2
    ? last
    : t("web.import.listOr", { rest: items.slice(0, -1).join(", "), last });
}

const refText = (ref: ImportRef): string =>
  ref.by === "row"
    ? [ref.source, t("web.import.ref.row", { row: number(ref.value) })]
        .filter(Boolean)
        .join(" · ")
    : ref.value;

export function importFieldName(
  field: ImportField | "source_id",
  kind: ImportKind,
): string {
  return field === "parent"
    ? t(`web.import.field.parent.${kind}`)
    : t(`web.import.field.${field}`);
}

/** Why a record can't come in, or what Hum keeps as it is. */
export function importReason(reason: ImportReason, kind: ImportKind): string {
  switch (reason.code) {
    case "rows_differ":
      return t("web.import.reason.rows_differ", {
        rows: andList(
          reason.origins?.map((o) => `${o.source} · ${number(o.row)}`) ??
            reason.rows.map(number),
        ),
      });
    case "source_id_ambiguous":
      return t("web.import.reason.source_id_ambiguous", {
        matches: andList(reason.matches.map(refText)),
      });
    case "too_long":
      return t("web.import.reason.too_long", {
        field: importFieldName(reason.field, kind),
      });
    case "unknown":
      return reason.field === "location"
        ? t("web.import.reason.unknownLocation", { value: reason.value })
        : t("web.import.reason.unknown", {
            field: importFieldName(reason.field, kind),
            value: reason.value,
          });
    case "ambiguous":
      return t("web.import.reason.ambiguous", {
        field: importFieldName(reason.field, kind),
        value: reason.value,
        matches: orList(reason.matches.map(refText)),
      });
    case "parent_error":
      if (reason.left_out !== undefined)
        return t("web.import.reason.parentLeftOut", {
          name: reason.left_out || refText(reason.parent),
        });
      return t("web.import.reason.parent_error", {
        parent: refText(reason.parent),
      });
    case "left_out":
      return reason.value === undefined
        ? t("web.import.reason.left_out")
        : t("web.import.reason.left_out_value", { value: reason.value });
    case "unplaced":
    case "bad_date":
    case "kept_undone":
    case "parent_loop":
    case "parent_retired":
    case "parent_elsewhere":
      return t(`web.import.reason.${reason.code}`, { value: reason.value });
    case "differs":
      return t("web.import.reason.differs", {
        differences: andList(
          reason.differences.map(({ field, hum, file }) =>
            t("web.import.reason.difference", {
              field: importFieldName(field, kind),
              hum: hum ?? t("web.import.blank"),
              file: file ?? t("web.import.blank"),
            }),
          ),
        ),
      });
    default:
      return t(`web.import.reason.${reason.code}`);
  }
}

const VALUE_SLOT = "\uFFFC";

/** The same sentence, split around the file's value where it quotes one. */
export function importReasonParts(reason: ImportReason, kind: ImportKind) {
  if ("value" in reason) {
    const slotted = importReason({ ...reason, value: VALUE_SLOT }, kind);
    const at = slotted.indexOf(VALUE_SLOT);
    if (at >= 0)
      return {
        before: slotted.slice(0, at),
        value: reason.value,
        after: slotted.slice(at + VALUE_SLOT.length),
      };
  }
  return { before: importReason(reason, kind), value: "", after: "" };
}

export function importFileProblem(problem: ImportFileProblem): string {
  return problem.problem === "bad_quote"
    ? t("web.import.file.bad_quote", { row: number(problem.row) })
    : t(`web.import.file.${problem.problem}`);
}

export const importCopy = {
  title: () => t("web.import.title"),
  number,
  columnName: (headers: readonly string[], index: number) =>
    headers[index] || t("web.import.column", { number: number(index + 1) }),
  importAction: (kind: ImportKind, count: number) =>
    t(`web.import.import.${kind}`, counted(count)),
  decisions: (count: number) => t("web.import.decisions", counted(count)),
  leaveRest: (count: number) => t("web.import.leaveRest", counted(count)),
  onlyToDecide: (count: number) => t("web.import.onlyToDecide", counted(count)),
  rowsRead: (count: number) => t("web.import.rowsRead", counted(count)),
  stateDecide: (kind: ImportKind, count: number) =>
    t(`web.import.stateDecide.${kind}`, counted(count)),
  stateReady: (kind: ImportKind, count: number) =>
    t(`web.import.stateReady.${kind}`, counted(count)),
  identifyErrors: (count: number) =>
    t("web.import.identifyErrors", counted(count)),
  sameRows: (count: number) => t("web.import.sameRows", counted(count)),
  confirmValues: (kind: ImportKind, count: number) =>
    t(`web.import.confirmValues.${kind}`, counted(count)),
  valueCount: (count: number) => t("web.import.valueCount", counted(count)),
  dateHint: (order: "day" | "month", count: number, value: string) =>
    t(`web.import.dateHint.${order}`, { ...counted(count), value }),
  confirmIdentify: (kind: ImportKind, count: number) =>
    t(`web.import.confirmIdentify.${kind}`, counted(count)),
  dialogTitle: (kind: ImportKind, count: number, site: string) =>
    t(`web.import.dialogTitle.${kind}`, { ...counted(count), site }),
  dialogErrors: (count: number) => t("web.import.dialogErrors", counted(count)),
  dialogHere: (count: number) => t("web.import.dialogHere", counted(count)),
  doneToast: (kind: ImportKind, count: number, site: string) =>
    t(`web.import.doneToast.${kind}`, { ...counted(count), site }),
  batch: (batch: number) => t("web.import.name", { number: number(batch) }),
  undoGoes: (kind: ImportKind, count: number) =>
    t(`web.import.undo.goes.${kind}`, counted(count)),
  undoGoesFiles: (count: number) =>
    t("web.import.undo.goes.files", counted(count)),
  filesSending: (sent: number, count: number) =>
    t("web.import.files.sending", { ...counted(count), sent: number(sent) }),
  filesSent: (count: number) => t("web.import.files.sent", counted(count)),
  filesNotSent: (count: number) =>
    t("web.import.files.notSent", counted(count)),
  filesProblem: (problem: SupplyProblem) =>
    t(`web.import.files.problem.${problem}`),
  filesComeIn: (count: number) => t("web.import.files.comeIn", counted(count)),
  filesMissing: (count: number) =>
    t("web.import.files.dialogMissing", counted(count)),
  undoStays: (reason: ImportKeptReason, count: number) =>
    t(`web.import.undo.${reason}`, counted(count)),
  /** Such as `23 work orders` and `On 9 imported assets`. */
  dependents: (
    kind: ImportKind | "mixed",
    { kind: made, count, on }: ImportDependents,
  ) => ({
    made: t(`web.import.undo.made.${made}`, counted(count)),
    on: t(`web.import.undo.on.${kind}`, counted(on)),
  }),
  moreDependents: (count: number) => t("web.import.undo.more", counted(count)),
  result: (result: ImportResult) => t(`web.import.result.${result}`),
  filter: (filter: ImportResult | "all") => t(`web.import.filter.${filter}`),
  showMore: (count: number) => t("web.import.showMore", counted(count)),
  /** How the counts add up to the records in the file, in words. */
  sum: (counts: ImportCounts, total: number) => {
    const some = importResults.filter((result) => counts[result] > 0);
    const [only] = some;
    return only && some.length === 1
      ? t("web.import.sumOne", {
          ...counted(total),
          name: t(`web.import.sumWords.${only}`),
        })
      : t("web.import.sum", {
          parts: andList(
            some.map((result) =>
              t("web.import.sumPart", {
                n: number(counts[result]),
                name: t(`web.import.sumWords.${result}`),
              }),
            ),
          ),
          total: t("web.import.count.records", counted(total)),
        });
  },
  refusalTitle: (refusal: ImportRefusal, name: string, sharedKind: boolean) => {
    const file = refusal.source ?? name;
    if (refusal.error === "needs_identifying_column" && sharedKind)
      return t("web.import.missingIdentifier", { file });
    return refusal.error === "identified_by_other_column"
      ? t("web.import.refusedFile", { file })
      : t("web.import.again", { file });
  },
  refusal: (
    refusal: ImportRefusal,
    kind: ImportKind,
    site: string,
    headers: readonly string[],
  ): string => {
    const label = refusal.kind
      ? `${t(`web.import.kind.${refusal.kind}`)} · `
      : "";
    switch (refusal.error) {
      case "needs_identifying_column":
        return refusal.source
          ? label + t("web.import.needsSourceId")
          : t(`web.import.needsId.${kind}`, { site });
      case "imported_without_ids":
        return (
          label + t("web.import.withoutIds", { batch: number(refusal.batch) })
        );
      case "identified_by_other_column":
        return (
          label +
          t("web.import.otherColumn", {
            batch: number(refusal.batch),
            column: importCopy.columnName(headers, refusal.column),
          })
        );
    }
  },
};

/** One line of the photos and documents panel: its count, and the list it opens. */
export interface FilesLine {
  key: string;
  title: string;
  note: string | null;
  items: {
    /** The record that names the file, by its place in the import. */
    outcome: number | null;
    file: string;
    why: string | null;
  }[];
}

/** What came of the photos and documents, in the panel's order. */
export function filesLines(found: ImportAttachments): FilesLine[] {
  const invalid = t("web.import.files.why.invalid");
  const named = ({
    outcome,
    name,
    ...rest
  }: ImportAttachments["missing"][number]) => ({
    outcome,
    file: name,
    why: rest.invalid ? invalid : null,
  });
  const limit = fileSizeText(found.max_file_bytes);
  const lines = {
    matched: { note: null, items: found.matched.map(named) },
    missing: { note: null, items: found.missing.map(named) },
    extra: {
      note: t("web.import.files.note.extra"),
      items: found.extra.map(({ path }) => ({
        outcome: null,
        file: path,
        why: null,
      })),
    },
    ambiguous: {
      note: t("web.import.files.note.ambiguous"),
      items: found.ambiguous.map(({ name, files, outcomes }) => ({
        outcome: outcomes[0] ?? null,
        file: name,
        why: files.join(", "),
      })),
    },
    not_new: {
      note: t("web.import.files.note.not_new"),
      items: found.not_new.map(named),
    },
    links: {
      note: t("web.import.files.note.links"),
      items: found.links.map(named),
    },
    rejected: {
      note: t("web.import.files.note.rejected", { size: limit }),
      items: found.rejected.map(({ path, size, reason, outcomes }) => ({
        outcome: outcomes[0] ?? null,
        file: path,
        why:
          reason === "file_too_large"
            ? t("web.import.files.why.file_too_large", {
                size: fileSizeText(size),
              })
            : t(`web.import.files.why.${reason}`),
      })),
    },
  };
  return (Object.keys(lines) as (keyof typeof lines)[]).flatMap((key) => {
    const { note, items } = lines[key];
    if (items.length === 0) return [];
    const title = t(`web.import.files.line.${key}`, counted(items.length));
    return { key, title, note, items };
  });
}
