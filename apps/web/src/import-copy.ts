import { t } from "@hum/i18n/web";
import type {
  BinWords,
  ImportBatchOutcome,
  ImportCounts,
  ImportDependents,
  ImportField,
  ImportFileProblem,
  ImportKeptReason,
  ImportKind,
  ImportOutcome,
  ImportReason,
  ImportRef,
  ImportRefusal,
  ImportResult,
} from "@hum/session";
import {
  type ImportChoiceField,
  importResults,
  isSafetyField,
  type PmField,
  type PmMeterField,
  partTextLimits,
  pmFields,
  pmFormField,
  pmMeterFields,
  pmMeterReason,
} from "@hum/session";
import { meterReasonText } from "./pm-meter-copy.ts";
import { problemText } from "./pms-copy.ts";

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

const binWords = ({ storeroom, bin }: BinWords) => ({
  storeroom: storeroom || t("web.import.blank"),
  bin: bin || t("web.import.blank"),
});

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
  if (field === "name" && kind === "pm") return t("web.import.field.name.pm");
  if (field !== "parent") return t(`web.import.field.${field}`);
  // A meter or PM goes under its asset.
  if (kind === "meter" || kind === "pm") return t("web.import.field.asset");
  return kind === "location"
    ? t("web.import.field.parent.location")
    : t("web.import.field.parent.asset");
}

/** Hum's word for a value of a field that takes only a few. */
export function importChoiceName(field: ImportChoiceField, value: string) {
  if (field === "mode")
    return value === "floating"
      ? t("web.pms.mode.floating")
      : t("web.pms.mode.fixed");
  return value === "hours" ? t("web.meters.hours") : t("web.meters.counter");
}

const formProblem = (
  field: PmField | PmMeterField,
  kind: ImportKind,
  problem: string,
) =>
  t("web.import.reason.invalidPm", {
    field: importFieldName(pmFormField(field), kind),
    problem,
  });

const upkeepTextLimits = { name: 160, unit: 32 };
const SAFETY_TEXT_MB = 4;

/** The most characters a field takes. */
function textLimit(field: ImportField | "source_id", kind: ImportKind): number {
  const limits: Partial<Record<ImportField | "source_id", number>> =
    kind === "part"
      ? partTextLimits
      : kind === "meter" || kind === "pm"
        ? upkeepTextLimits
        : {};
  return limits[field] ?? 200;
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
    case "source_id_booked":
      return t(`web.import.reason.${reason.code}`, {
        matches: andList(reason.matches.map(refText)),
      });
    case "too_long":
      if (isSafetyField(reason.field))
        return t("web.import.reason.overMegabytes", {
          field: importFieldName(reason.field, kind),
          limit: number(SAFETY_TEXT_MB),
        });
      return t("web.import.reason.over_limit", {
        field: importFieldName(reason.field, kind),
        limit: number(textLimit(reason.field, kind)),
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
    case "blank":
      return t("web.import.reason.blank", {
        field: importFieldName(reason.field, kind),
      });
    case "invalid":
      return isSafetyField(reason.field)
        ? t("web.import.reason.unreadable", {
            field: importFieldName(reason.field, kind),
          })
        : t("web.import.reason.invalid", {
            field: importFieldName(reason.field, kind),
            value: reason.value,
          });
    case "conflict":
      return reason.field === "last_done_on" ||
        reason.field === "last_done_reading"
        ? t(`web.import.reason.conflict.${reason.field}`, {
            value: reason.value,
          })
        : t("web.import.reason.conflict", {
            field: importFieldName(reason.field, kind),
            value: reason.value,
          });
    case "invalid_pm":
      return [
        ...pmFields.flatMap((field) => {
          const problem = reason.problems[field];
          return problem
            ? [formProblem(field, kind, problemText(field, problem, null))]
            : [];
        }),
        ...pmMeterFields.flatMap((field) => {
          const problem = reason.meter_problems[field];
          return problem
            ? [
                formProblem(
                  field,
                  kind,
                  meterReasonText(pmMeterReason(field, problem)),
                ),
              ]
            : [];
        }),
      ].join(" ");
    case "link_error":
      return reason.left_out === undefined
        ? t("web.import.reason.linkError", {
            field: importFieldName(reason.field, kind),
            record: refText(reason.parent),
          })
        : t("web.import.reason.linkLeftOut", {
            field: importFieldName(reason.field, kind),
            name: reason.left_out || refText(reason.parent),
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
    case "bin_unplaced":
      return reason.storeroom || reason.bin
        ? t("web.import.reason.bin_unplaced", binWords(reason))
        : t("web.import.reason.bin_missing");
    case "unplaced":
    case "bad_date":
    case "invalid_quantity":
    case "invalid_cost":
    case "kept_undone":
    case "parent_loop":
    case "parent_retired":
    case "parent_elsewhere":
    case "asset_retired":
      return t(`web.import.reason.${reason.code}`, { value: reason.value });
    case "differs":
      return t("web.import.reason.differs", {
        differences: andList(
          reason.differences.map(({ field, hum, file, text }) =>
            text
              ? t("web.import.reason.differenceText", {
                  field: importFieldName(field, kind),
                })
              : t("web.import.reason.difference", {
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

/** What happens to someone who comes in or is already in Hum. A report no longer has their email. */
export function personSays(
  person:
    | Pick<ImportOutcome, "result" | "source_id">
    | Pick<ImportBatchOutcome, "result" | "record_id">,
): string {
  if (person.result === "no_change") return t("web.import.person.inHum");
  if ("record_id" in person) return t("web.import.person.cameIn");
  return person.source_id
    ? t("web.import.person.new")
    : t("web.import.person.nameOnly");
}

/** The kinds whose records an old number identifies. */
export type NumberedKind = Exclude<ImportKind, "person">;

const VALUE_SLOT = "\uFFFC";

/** The same sentence, split around the file's value where it quotes one. */
export function importReasonParts(reason: ImportReason, kind: ImportKind) {
  if ("value" in reason && reason.value !== undefined) {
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
  confirmIdentify: (kind: NumberedKind, count: number) =>
    t(`web.import.confirmIdentify.${kind}`, counted(count)),
  dialogTitle: (kind: ImportKind, count: number, site: string) =>
    t(`web.import.dialogTitle.${kind}`, { ...counted(count), site }),
  dialogErrors: (count: number) => t("web.import.dialogErrors", counted(count)),
  dialogHere: (count: number) => t("web.import.dialogHere", counted(count)),
  pmsOff: (count: number) => t("web.import.pmsOffCount", counted(count)),
  nextPms: (count: number) => t("web.import.nextPms", counted(count)),
  doneToast: (kind: ImportKind, count: number, site: string) =>
    t(`web.import.doneToast.${kind}`, { ...counted(count), site }),
  binWords: (words: BinWords) =>
    words.storeroom || words.bin
      ? t("web.import.binWords", binWords(words))
      : t("web.import.binWordsNone"),
  batch: (batch: number) => t("web.import.name", { number: number(batch) }),
  undoGoes: (kind: ImportKind, count: number) =>
    t(`web.import.undo.goes.${kind}`, counted(count)),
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
  arrive: (count: number) => t("web.import.people.arrive", counted(count)),
  pairs: (count: number) => t("web.import.people.pairs", counted(count)),
  confirmed: (count: number) =>
    t("web.import.people.confirmed", counted(count)),
  toInvite: (count: number) => t("web.import.next.invite", counted(count)),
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
        return refusal.source || kind === "person"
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
