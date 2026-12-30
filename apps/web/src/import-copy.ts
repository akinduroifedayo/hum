import { t } from "@hum/i18n/web";
import type {
  BinWords,
  ImportBatchOutcome,
  ImportCounts,
  ImportDependents,
  ImportDifference,
  ImportField,
  ImportFileProblem,
  ImportKept,
  ImportKeptReason,
  ImportKind,
  ImportMissing,
  ImportOutcome,
  ImportReadAs,
  ImportReason,
  ImportRef,
  ImportResult,
} from "@hum/session";
import {
  fileSizeText,
  type ImportAttachments,
  type ImportChoiceField,
  importResults,
  isChoiceField,
  isSafetyField,
  MAX_WORK_ORDER_DESCRIPTION_LENGTH,
  MAX_WORK_ORDER_TITLE_LENGTH,
  noImportCounts,
  type PmField,
  type PmMeterField,
  partTextLimits,
  pmFields,
  pmFormField,
  pmMeterFields,
  pmMeterReason,
  urgencyLabels,
  workOrderStatusLabels,
  workTypeLabels,
} from "@hum/session";
import type {
  FileRefusal,
  SourceAnswer,
  SourceChoices,
} from "./import-model.ts";
import type { SupplyProblem } from "./import-supply.ts";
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
export const headingText = (heading: string): string =>
  heading || t("web.import.unnamedColumn");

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
  if (kind === "work_order" && field === "name")
    return t("web.import.field.title");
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
  if (field === "meter_kind")
    return value === "hours" ? t("web.meters.hours") : t("web.meters.counter");
  const labels: Record<string, string> = {
    status: workOrderStatusLabels,
    priority: urgencyLabels,
    work_type: workTypeLabels,
  }[field];
  return labels[value] ?? value;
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
        : kind === "work_order"
          ? {
              name: MAX_WORK_ORDER_TITLE_LENGTH,
              description: MAX_WORK_ORDER_DESCRIPTION_LENGTH,
            }
          : {};
  return limits[field] ?? 200;
}

/** Why an undo kept a record. Only work orders lead to people and parts. */
export function keptWhy(
  { reason, kind }: ImportKept,
  kept: readonly ImportKept[],
) {
  const work =
    kind === "person" ||
    kind === "part" ||
    kept.some((k) => k.reason === "cancelled");
  return `web.import.undo.why.${work && reason === "linked" ? "linkedWork" : reason}` as const;
}

const valueName = (field: ImportField, value: string | null) =>
  value === null
    ? t("web.import.blank")
    : isChoiceField(field)
      ? importChoiceName(field, value)
      : value;

const differenceWords = (
  { field, hum, file }: ImportDifference,
  kind: ImportKind,
) => ({
  field: importFieldName(field, kind),
  hum: valueName(field, hum),
  file: valueName(field, file),
});

/** Hum's value and the file's, side by side. */
const differencesText = (
  differences: readonly ImportDifference[],
  kind: ImportKind,
) =>
  andList(
    differences.map((d) =>
      d.text
        ? t("web.import.reason.differenceText", {
            field: importFieldName(d.field, kind),
          })
        : t("web.import.reason.difference", differenceWords(d, kind)),
    ),
  );

/** From Hum's value to the file's, which reads the same before and after a refresh. */
const changesText = (
  differences: readonly ImportDifference[],
  kind: ImportKind,
) =>
  andList(
    differences.map((d) =>
      t("web.import.reason.change", differenceWords(d, kind)),
    ),
  );

/** Why a record can't come in, what Hum keeps as it is, or what the file changes. */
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
      return reason.field === "location" && kind !== "work_order"
        ? t("web.import.reason.unknownLocation", { value: reason.value })
        : t("web.import.reason.unknown", {
            field: importFieldName(reason.field, kind),
            value: reason.value,
          });
    case "ambiguous": {
      const { value, matches } = reason;
      const field = importFieldName(reason.field, kind);
      const [only, ...more] = matches;
      // Hum takes a lone match itself, unless only another system calls it that.
      if (only && !more.length) {
        const match = refText(only);
        if (only.by === "code")
          // A meter has no Hum code: its name on that asset is what finds it.
          return reason.field === "meter"
            ? t("web.import.reason.onlyInHumMeter", { field, value, match })
            : t("web.import.reason.onlyInHum", { field, value, match });
        // A row of these files, which has no Hum code to use yet.
        if (only.by === "row")
          return t("web.import.reason.onlyInRow", { field, value, match });
      }
      const words = { field, value, matches: orList(matches.map(refText)) };
      return matches.some(({ by }) => by === "code")
        ? t("web.import.reason.ambiguousInHum", words)
        : t("web.import.reason.ambiguous", words);
    }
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
      if (kind === "work_order")
        return reason.left_out !== undefined
          ? t("web.import.reason.placeLeftOut", {
              name: reason.left_out || refText(reason.parent),
            })
          : t("web.import.reason.placeError", {
              place: refText(reason.parent),
            });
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
    case "type_unclear":
      return t("web.import.reason.typeUnclear", {
        types: reason.types.join(", "),
      });
    case "type_unusable":
      return reason.value
        ? t("web.import.reason.typeUnusable", { value: reason.value })
        : t("web.import.reason.typeUnknown");
    case "unplaced":
    case "bad_date":
    case "invalid_quantity":
    case "invalid_cost":
    case "invalid_hours":
    case "asset_retired":
    case "asset_elsewhere":
    case "kept_undone":
    case "parent_loop":
    case "parent_retired":
    case "parent_elsewhere":
      return t(`web.import.reason.${reason.code}`, { value: reason.value });
    case "child_elsewhere":
      return t("web.import.reason.child_elsewhere", { value: reason.value });
    case "source_unconfirmed":
      return t("web.import.reason.unsureSource", {
        value: reason.value,
        batch: importCopy.batch(reason.batch.number),
      });
    case "refreshed": {
      const changes = changesText(reason.differences, kind);
      if (!reason.revived)
        return t("web.import.reason.fileChanges", { changes });
      return reason.differences.length > 0
        ? t("web.import.reason.revivedChanges", { changes })
        : t("web.import.reason.revived");
    }
    case "edited": {
      const who = reason.name ?? t(`web.import.reason.editor.${reason.by}`);
      return reason.differences.length > 0
        ? t("web.import.reason.edited", {
            who,
            differences: differencesText(reason.differences, kind),
          })
        : t("web.import.reason.editedSame", { who });
    }
    case "person_error":
    case "people_unsplit":
    case "choice_missing":
      return t(`web.import.reason.${reason.code}`, {
        field: importFieldName(reason.field, kind),
      });
    case "differs":
      return t("web.import.reason.differs", {
        differences: differencesText(reason.differences, kind),
      });
    default:
      return t(`web.import.reason.${reason.code}`);
  }
}

/** What a list of its own says of a record: its reason, or its result where there is none. */
export function importWhy(
  { result, reason }: Pick<ImportOutcome, "result" | "reason">,
  kind: ImportKind,
): string {
  if (reason) return importReason(reason, kind);
  return result === "no_change"
    ? t("web.import.reason.no_change")
    : t(`web.import.result.${result}`);
}

/** Why a record the files don't hold stays as it is. */
export const missingWhy = ({ hidden }: Pick<ImportMissing, "hidden">) =>
  hidden
    ? t("web.import.reason.missingHidden")
    : t("web.import.reason.missing");

/** How many records an import writes. */
export const comingIn = (counts: ImportCounts): number =>
  counts.new + counts.refreshed;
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
  if (problem.problem === "bad_quote")
    return t("web.import.file.bad_quote", { row: number(problem.row) });
  if (problem.problem === "too_many_rows")
    return t("web.import.file.over_rows");
  return t(`web.import.file.${problem.problem}`);
}

/** Every count above zero, such as `1 new and 2 refreshed`. */
const resultParts = (counts: ImportCounts): string =>
  andList(
    importResults.flatMap((result) =>
      counts[result] > 0 ? [importCopy.sumPart(result, counts[result])] : [],
    ),
  );

export const importCopy = {
  /** Why Hum didn't update a saved set, and what the Admin can do. */
  setChanged: (was: string, set: { name: string } | null) =>
    !set
      ? t("web.import.setGone", { name: was })
      : set.name === was
        ? t("web.import.setNewer", { name: was })
        : t("web.import.setRenamed", { was, name: set.name }),
  title: () => t("web.import.title"),
  number,
  columnName: (headers: readonly string[], index: number) =>
    headers[index] || t("web.import.column", { number: number(index + 1) }),
  /** Without a kind, the import holds more than one. */
  importAction: (kind: ImportKind | undefined, counts: ImportCounts) =>
    kind
      ? t(`web.import.import.${kind}`, counted(comingIn(counts)))
      : t("web.import.setAction", counted(comingIn(counts))),
  decisions: (count: number) => t("web.import.decisions", counted(count)),
  leaveRest: (count: number) => t("web.import.leaveRest", counted(count)),
  onlyToDecide: (count: number) => t("web.import.onlyToDecide", counted(count)),
  rowsRead: (count: number) => t("web.import.rowsRead", counted(count)),
  stateDecide: (kind: ImportKind, count: number) =>
    t(`web.import.stateDecide.${kind}`, counted(count)),
  /** Such as `2 new assets come in. 1 asset will be refreshed.` */
  stateReady: (kind: ImportKind | undefined, counts: ImportCounts) => {
    const fresh = counted(counts.new);
    const refreshed = counted(counts.refreshed);
    return [
      fresh.count > 0 &&
        (kind
          ? t(`web.import.stateReady.${kind}`, fresh)
          : t("web.import.setReady", fresh)),
      refreshed.count > 0 &&
        (kind === "location" || kind === "asset"
          ? t(`web.import.refreshed.${kind}`, refreshed)
          : t("web.import.refreshed.records", refreshed)),
    ]
      .filter(Boolean)
      .join(" ");
  },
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
  dialogTitle: (
    kind: ImportKind | undefined,
    counts: ImportCounts,
    site: string,
  ) => {
    const what = { ...counted(comingIn(counts)), site };
    return kind
      ? t(`web.import.dialogTitle.${kind}`, what)
      : t("web.import.setConfirm", what);
  },
  dialogErrors: (count: number) => t("web.import.dialogErrors", counted(count)),
  dialogHere: (count: number) => t("web.import.dialogHere", counted(count)),
  pmsOff: (count: number) => t("web.import.pmsOffCount", counted(count)),
  nextPms: (count: number) => t("web.import.nextPms", counted(count)),
  binWords: (words: BinWords) =>
    words.storeroom || words.bin
      ? t("web.import.binWords", binWords(words))
      : t("web.import.binWordsNone"),
  dialogEdited: (count: number) => t("web.import.dialogEdited", counted(count)),
  dialogMissing: (count: number) =>
    t("web.import.dialogMissing", counted(count)),
  doneToast: (
    kind: ImportKind | undefined,
    batch: number,
    counts: ImportCounts,
    site: string,
  ) => {
    if (counts.refreshed > 0)
      return t("web.import.doneRefreshed", {
        name: importCopy.batch(batch),
        parts: resultParts({
          ...noImportCounts(),
          new: counts.new,
          refreshed: counts.refreshed,
        }),
      });
    const what = { ...counted(counts.new), site };
    return kind
      ? t(`web.import.doneToast.${kind}`, what)
      : t("web.import.setDone", what);
  },
  batch: (batch: number) => t("web.import.name", { number: number(batch) }),
  undoGoes: (kind: ImportKind, count: number) =>
    t(`web.import.undo.goes.${kind}`, counted(count)),
  undoAddedFiles: (count: number) =>
    t("web.import.undo.removeAddedFiles", counted(count)),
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
  undoStays: (reason: ImportKeptReason | "linkedWork", count: number) =>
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
  filter: (filter: ImportResult | "all" | "missing") =>
    t(`web.import.filter.${filter}`),
  shownMissing: (count: number) => t("web.import.shownMissing", counted(count)),
  showMore: (count: number) => t("web.import.showMore", counted(count)),
  andList,
  recordCount: (count: number) => t("web.import.count.records", counted(count)),
  /** Such as `2 with an error`. */
  sumPart: (result: ImportResult, count: number) =>
    t("web.import.sumPart", {
      n: number(count),
      name: t(`web.import.sumWords.${result}`),
    }),
  uninvited: (count: number) => t("web.import.summary.people", counted(count)),
  switchedOff: (count: number) => t("web.import.summary.pms", counted(count)),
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
          parts: resultParts(counts),
          total: t("web.import.count.records", counted(total)),
        });
  },
  /** The file another continues, always with its import: one import can hold several systems. */
  origin: (
    { import: batch, file }: NonNullable<ImportReadAs["continues"]>,
    files: readonly string[],
  ): string => {
    const name = importCopy.batch(batch.number);
    const only = file ?? (files.length === 1 ? files[0] : undefined);
    return only === undefined
      ? t("web.import.from.allOf", { name })
      : t("web.import.from.fileOf", { file: only, name });
  },
  /** File names, each once, and how many more past the third. */
  files: (names: readonly string[]): string => {
    const each = [...new Set(names)];
    const more = each.length - 3;
    return more > 0
      ? t("web.import.from.more", {
          files: each.slice(0, 3).join(", "),
          ...counted(more),
        })
      : each.join(", ");
  },
  /** Where a file is from. Beside others it says when it stands apart from them. */
  readAs: (
    {
      source,
      continues,
      files,
    }: Pick<ImportReadAs, "source" | "continues" | "files">,
    besideOthers: boolean,
  ): string => {
    if (continues)
      return t("web.import.from.continuesFile", {
        name: importCopy.origin(continues, files),
      });
    const others = files.filter((file) => file !== source);
    if (others.length)
      return t("web.import.from.newWith", { files: importCopy.files(others) });
    return besideOthers
      ? t("web.import.from.newAlone")
      : t("web.import.from.new");
  },
  /** What stands between a file and its preview, before the Admin says where it is from. */
  sourceNeeded: ({ draft, options, suggested, systems }: SourceChoices) => {
    if (draft.lost)
      return draft.lost.disagree === null
        ? t("web.import.from.askedAgain")
        : t("web.import.from.disagree", {
            name: importCopy.batch(draft.lost.disagree),
          });
    if (suggested)
      return t("web.import.from.suggested", {
        name: importCopy.origin(suggested, suggested.files),
      });
    if (options.length)
      return options.some(({ fits }) => fits)
        ? t("web.import.from.severalFit")
        : t("web.import.from.noneFit");
    return t("web.import.from.beside", {
      files: importCopy.files(systems.flatMap(({ files }) => files)),
    });
  },
  sameIds: (
    { column, was }: { column: number; was: string },
    headers: readonly string[],
  ) =>
    t("web.import.from.sameIds", {
      now: importCopy.columnName(headers, column),
      was: headingText(was),
    }),
  refusalTitle: (refusal: FileRefusal, name: string, sharedKind: boolean) => {
    const file = refusal.source ?? name;
    if (refusal.error === "identifier_unconfirmed")
      return t("web.import.from.checkColumn", { file });
    if (refusal.error === "needs_identifying_column" && sharedKind)
      return t("web.import.missingIdentifier", { file });
    return refusal.error === "needs_identifying_column" ||
      refusal.error === "imported_without_ids"
      ? t("web.import.again", { file })
      : t("web.import.refusedFile", { file });
  },
  refusal: (
    refusal: FileRefusal,
    kind: ImportKind,
    site: string,
    headers: readonly string[],
    from?: SourceAnswer,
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
          label + t("web.import.broughtNoIds", { batch: number(refusal.batch) })
        );
      case "identified_by_other_column":
        return (
          label +
          (refusal.column === null
            ? t("web.import.identifiedByGone", {
                batch: number(refusal.batch),
                heading: headingText(refusal.heading),
              })
            : t("web.import.identifiedBy", {
                batch: number(refusal.batch),
                column: importCopy.columnName(headers, refusal.column),
              }))
        );
      case "no_shared_ids":
        return (
          label +
          t("web.import.from.noneShared", {
            name: from?.continues
              ? importCopy.origin(from.continues, from.continues.files)
              : importCopy.batch(refusal.batch),
          })
        );
      case "identifier_unconfirmed":
        return (
          label +
          (from?.confirmed
            ? // The file has one already, for another kind.
              t("web.import.from.oneColumn")
            : t("web.import.from.newNumber", {
                heading: headingText(refusal.heading),
                value: refusal.value,
              }))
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
    leftOut: { note: null, items: found.not_new.map(named) },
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
