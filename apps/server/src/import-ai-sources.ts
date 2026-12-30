import {
  IMPORT_HEADER_ROWS,
  type ImportAiKind,
  type ImportFieldWord,
  type ImportFileProblem,
  type ImportMapping,
  type ImportSource,
  type ImportSplit,
  type ImportSystemHint,
  type ImportTable,
  importAiFields,
  importAiKinds,
  importTable,
  readImportMapping,
  readImportSplit,
} from "@hum/session";
import type { AiReceipt } from "./ai.ts";
import { type ImportMatches, proposeImportMatches } from "./import-ai.ts";
import {
  columnId,
  fileId,
  type ImportAiDecision,
  type ImportAiInput,
  type ImportAiParents,
  type ImportAiType,
  type ImportAiValue,
  projectHeading,
  type RefusedImportAiProposal,
  sheetId,
} from "./import-ai-input.ts";
import { kindValue } from "./import-ai-outputs.ts";

/** A sheet's finished mapping, as a person chose it or a saved set holds it. */
export interface ImportSheetMapping {
  mappings: ImportMapping[];
  split?: ImportSplit | null;
}

/** The column that identifies each kind's records. Only a person picks it (Import rule 14). */
export type ImportIdentify = Partial<Record<ImportAiKind, number | null>>;

export interface ImportSheetChoices {
  /** Null until they say which row holds the headings. */
  header_row: number | null;
  /** Missing or empty until they confirm one. */
  kinds?: ImportAiKind[];
  left_out?: boolean;
  /** They map it themselves, so none of it is sent. */
  by_hand?: boolean;
  identify?: ImportIdentify;
  mapped?: ImportSheetMapping;
}

export interface ImportAiUpload {
  /** All that `readSources` returned for it, in order. */
  sources: readonly ImportSource[];
  /** One for each source, in the same order. */
  choices: readonly ImportSheetChoices[];
}

export interface ImportColumnMatch {
  index: number;
  id: string;
  heading: string;
  /** The heading isn't on Hum's list, so none of it is sent. Such a column is never sure. */
  heading_masked: boolean;
  decision: ImportAiDecision | null;
  /** What its listed words mean, for the fields a person may map it to. */
  values: ImportAiValue[];
  /** Why Hum kept it from the AI. */
  manual: ImportAiInput["manual"][number]["why"] | null;
}

/** A column whose every filled cell is a word for a kind of record. Hum finds it without the AI. */
export interface ImportKindColumn extends ImportSplit {
  /** Rows with no value there. */
  blank: number;
}

export interface ImportSheetMatch {
  id: string;
  /** Its place in the upload, from 0. */
  position: number;
  /** For display only. Names can repeat, so a sheet is known by its `id`. */
  sheet: string | null;
  header_row: number | null;
  state: "asked" | "mapped" | "by_hand" | "left_out" | "unreadable";
  /** Set when `unreadable`. `no_header`: nobody chose a heading row. */
  problem: ImportFileProblem["problem"] | null;
  /** The kinds a person confirmed. They win over `kind`. */
  confirmed: ImportAiKind[];
  kind: ImportAiDecision | null;
  /** How the sheet's several kinds divide its rows, when one column says so. */
  split: ImportKindColumn | null;
  /** The column that shows each asset's parent, when it names one. */
  parents: ImportAiParents | null;
  identify: Record<ImportAiKind, number | null>;
  /** Set when `mapped`, unchanged. */
  mapped: ImportSheetMapping | null;
  /** Every column once, or none when Hum couldn't read the headings. */
  columns: ImportColumnMatch[];
}

/** Every outcome has the same sheets, so a person can always go on by hand. */
export type ImportSourceMatches = (
  | {
      outcome: "proposals";
      types: ImportAiType[];
      refused: RefusedImportAiProposal[];
      receipt: AiReceipt;
    }
  | Exclude<ImportMatches, { outcome: "proposals" }>
) & {
  /** Empty when the choices don't fit the files. */
  uploads: ImportUploadMatch[];
};

export interface ImportUploadMatch {
  /** A hint of where the file came from. It sets nothing. */
  system: ImportSystemHint | null;
  sheets: ImportSheetMatch[];
}

const isColumn = (at: number | null, width: number) =>
  at === null || (Number.isInteger(at) && at >= 0 && at < width);

const isHeaderRow = (row: number | null) =>
  row === null ||
  (Number.isInteger(row) && row >= 1 && row <= IMPORT_HEADER_ROWS);

const fitsMapping = (
  { mappings, split }: ImportSheetMapping,
  width: number,
): boolean =>
  (mappings.length > 0 || !!split) &&
  new Set(mappings.map(({ kind }) => kind)).size === mappings.length &&
  mappings.every((mapping) => readImportMapping(mapping, width)) &&
  (!split || readImportSplit(split, width) !== null);

/** A sheet as the screen and the audit read it, under one heading row. */
export function tableOf(
  source: ImportSource,
  headerRow: number | null,
): ImportTable | ImportFileProblem {
  if (source.problem) return { problem: source.problem };
  if (headerRow === null) return { problem: "no_header" };
  return importTable(source.rows, headerRow);
}

/** The one column that tells a sheet's kinds of record apart. Null when none or several could. */
export function kindColumn(table: ImportTable): ImportKindColumn | null {
  const found = table.headers.flatMap((_, column) => {
    const kinds = new Map<string, ImportAiKind>();
    let blank = 0;
    for (const { cells } of table.rows) {
      const value = (cells[column] ?? "").trim();
      const kind = kindValue(value)?.kind;
      if (value === "") blank++;
      else if (kind) kinds.set(value, kind);
      else return [];
    }
    if (new Set(kinds.values()).size < 2) return [];
    const choices = Array.from(kinds, ([value, kind]) => ({ value, kind }));
    return [{ column, choices, blank }];
  });
  return (found.length === 1 && found[0]) || null;
}

const sameKinds = (split: ImportSplit, kinds: readonly string[]) => {
  const held = new Set<string>(split.choices.map(({ kind }) => kind));
  return held.size === kinds.length && kinds.every((kind) => held.has(kind));
};

/** A sheet before any answer, with its table when it goes to the AI. Null when the choices don't fit it. */
function openSheet(
  id: string,
  position: number,
  source: ImportSource,
  choices: ImportSheetChoices,
): { sheet: ImportSheetMatch; sent: ImportTable | null } | null {
  const { header_row, kinds = [], left_out, by_hand, mapped } = choices;
  if (
    !isHeaderRow(header_row) ||
    kinds.some((kind) => !Object.hasOwn(importAiFields, kind))
  )
    return null;
  const read = tableOf(source, header_row);
  const headings = "problem" in read ? null : read.headers;
  const identifies = (kind: ImportAiKind) =>
    (mapped
      ? mapped.mappings.find((mapping) => mapping.kind === kind)?.identify
      : choices.identify?.[kind]) ?? null;
  const identify = {
    location: identifies("location"),
    asset: identifies("asset"),
    part: identifies("part"),
    // People go by email or name, never by an old number.
    person: null,
  };
  if (
    headings &&
    ((mapped && !fitsMapping(mapped, headings.length)) ||
      !importAiKinds.every((kind) => isColumn(identify[kind], headings.length)))
  )
    return null;
  const state = left_out
    ? "left_out"
    : !headings
      ? "unreadable"
      : mapped
        ? "mapped"
        : by_hand
          ? "by_hand"
          : "asked";
  return {
    sent: state === "asked" && !("problem" in read) ? read : null,
    sheet: {
      id,
      position,
      sheet: source.sheet,
      header_row,
      state,
      problem:
        state === "unreadable" && "problem" in read ? read.problem : null,
      confirmed: kinds,
      kind: null,
      split: null,
      parents: null,
      identify,
      mapped:
        state === "mapped" && mapped
          ? {
              mappings: mapped.mappings,
              ...(mapped.split && { split: mapped.split }),
            }
          : null,
      columns: (headings ?? []).map((heading, index) => ({
        index,
        id: columnId(id, index),
        heading,
        heading_masked: projectHeading(heading).masked,
        decision: null,
        values: [],
        manual: null,
      })),
    },
  };
}

export interface OpenedImport {
  files: { sources: (ImportTable | null)[] }[];
  confirmed: Record<string, ImportAiKind[]>;
  uploads: ImportUploadMatch[];
}

/** Every sheet before any answer. Null when the choices don't fit the files. */
export function openImportSources(
  uploads: readonly ImportAiUpload[],
): OpenedImport | null {
  const opened: OpenedImport = { files: [], confirmed: {}, uploads: [] };
  for (const [file, { sources, choices }] of uploads.entries()) {
    const sent: (ImportTable | null)[] = [];
    const sheets: ImportSheetMatch[] = [];
    for (const [position, source] of sources.entries()) {
      const chosen = choices[position];
      const id = sheetId(file, position);
      const open = chosen && openSheet(id, position, source, chosen);
      if (!open || choices.length !== sources.length) return null;
      sent.push(open.sent);
      sheets.push(open.sheet);
      if (open.sent && open.sheet.confirmed.length > 0)
        opened.confirmed[id] = open.sheet.confirmed;
    }
    opened.files.push({ sources: sent });
    opened.uploads.push({ system: null, sheets });
  }
  return opened;
}

/**
 * Asks the AI about the sheets still to match, and puts its answer beside
 * every sheet and column of the files. A sheet's id comes from its place in
 * the upload, whichever sheets are sent. Nothing is chosen for the person:
 * `draftImportMappings` takes what they decide. README's "Connect AI"
 * documents both.
 */
export async function matchImportSources(
  on: Parameters<typeof proposeImportMatches>[0],
  {
    person,
    site,
    disclosure,
    uploads,
    signal,
  }: {
    person: string;
    site: string;
    disclosure: string;
    uploads: readonly ImportAiUpload[];
    signal?: AbortSignal;
  },
): Promise<ImportSourceMatches> {
  const opened = openImportSources(uploads);
  if (!opened) return { error: "bad_request", uploads: [] };
  const { files, confirmed } = opened;
  const answer = await proposeImportMatches(on, {
    person,
    site,
    disclosure,
    files,
    vocabulary: importAiFields,
    confirmed,
    ...(signal && { signal }),
  });
  if (!("outcome" in answer) || answer.outcome !== "proposals")
    return { ...answer, uploads: opened.uploads };
  const decisions = new Map(answer.decisions.map((d) => [d.target, d]));
  const manual = new Map(answer.manual.map(({ id, why }) => [id, why]));
  return {
    outcome: "proposals",
    types: answer.types,
    refused: answer.refused,
    receipt: answer.receipt,
    uploads: opened.uploads.map(({ sheets }, file) => ({
      system: answer.systems[fileId(file)] ?? null,
      sheets: sheets.map((sheet) => {
        const kind = decisions.get(sheet.id) ?? null;
        const kinds = sheet.confirmed.length
          ? sheet.confirmed
          : kind?.group === "needs_a_look"
            ? kind.values
            : [];
        const table = files[file]?.sources[sheet.position];
        const found = table && kindColumn(table);
        const split = found && sameKinds(found, kinds) ? found : null;
        return {
          ...sheet,
          kind,
          split,
          parents: answer.parents.find((p) => p.sheet === sheet.id) ?? null,
          columns: sheet.columns.map((column) => {
            const decision = decisions.get(column.id) ?? null;
            return {
              ...column,
              // An import takes nothing else from the column that tells the kinds apart.
              decision:
                decision && column.index === split?.column
                  ? { group: "cant_place" as const, target: column.id }
                  : decision,
              values: answer.values.filter((v) => v.column === column.id),
              manual: manual.get(column.id) ?? null,
            };
          }),
        };
      }),
    })),
  };
}

export interface ImportSheetDecisions {
  kinds: readonly ImportAiKind[];
  /** The kind column and what each of its values is. Without it, each kind reads every row. */
  split?: ImportSplit;
  /** Wins over the sheet's own `identify`, for the kinds it names. */
  identify?: ImportIdentify;
  /** By column index. A column that isn't here is undecided. */
  columns: Readonly<
    Record<
      number,
      "accept" | "reject" | { readonly fields: readonly ImportFieldWord[] }
    >
  >;
}

/** The mappings of an import request, or the one thing a person has to settle first. */
export type ImportMappingDraft =
  | { mappings: ImportMapping[]; split?: ImportSplit }
  | {
      /**
       * `bad_split`: it doesn't fit the columns or the confirmed kinds.
       * `not_asked`: the sheet is mapped, left out or unreadable.
       */
      refused: "not_asked" | "no_kind" | "bad_split";
    }
  | {
      /**
       * `split_column`: the kind column can't also fill or identify a record.
       * `several_fields`: one column for two fields of a kind.
       * `competing`: two columns for one field.
       */
      refused:
        | "unknown_column"
        | "nothing_to_accept"
        | "out_of_kind"
        | "split_column"
        | "several_fields"
        | "competing";
      columns: number[];
    }
  | { refused: "no_name" | "does_not_fit"; kind: ImportAiKind };

const fitsSplit = (
  split: ImportSplit,
  kinds: readonly ImportAiKind[],
  width: number,
): boolean => {
  const held = new Set(split.choices.map(({ kind }) => kind));
  held.delete("left_out");
  return (
    readImportSplit(split, width) !== null &&
    held.size === kinds.length &&
    kinds.every((kind) => held.has(kind))
  );
};

/**
 * One mapping for each kind a person confirmed, from their decisions alone. A
 * column they rejected or haven't decided stays null, and a proposal counts
 * only once they accept it.
 */
export function draftImportMappings(
  sheet: ImportSheetMatch,
  { kinds, split, identify = {}, columns }: ImportSheetDecisions,
): ImportMappingDraft {
  const width = sheet.columns.length;
  const confirmed = importAiKinds.filter((kind) => kinds.includes(kind));
  if (sheet.state !== "asked") return { refused: "not_asked" };
  if (confirmed.length === 0) return { refused: "no_kind" };
  if (split && !fitsSplit(split, confirmed, width))
    return { refused: "bad_split" };

  const drafts = confirmed.map((kind) => {
    const own = identify[kind];
    return {
      kind,
      columns: Array<string | null>(width).fill(null),
      identify: own === undefined ? (sheet.identify[kind] ?? null) : own,
    };
  });
  for (const [key, choice] of Object.entries(columns)) {
    const index = Number(key);
    const column = sheet.columns[index];
    if (!column) return { refused: "unknown_column", columns: [index] };
    if (choice === "reject") continue;
    const proposed =
      column.decision?.group === "needs_a_look" ? column.decision.values : null;
    const words = choice === "accept" ? proposed : choice.fields;
    if (!words) return { refused: "nothing_to_accept", columns: [index] };
    for (const word of words) {
      const draft = drafts.find(({ kind }) => word.startsWith(`${kind}.`));
      if (!draft) return { refused: "out_of_kind", columns: [index] };
      const field = word.slice(draft.kind.length + 1);
      if (draft.columns[index])
        return { refused: "several_fields", columns: [index] };
      const rival = draft.columns.indexOf(field);
      if (rival !== -1)
        return { refused: "competing", columns: [rival, index] };
      draft.columns[index] = field;
    }
  }

  const mappings: ImportMapping[] = [];
  for (const draft of drafts) {
    if (
      split &&
      (draft.columns[split.column] || draft.identify === split.column)
    )
      return { refused: "split_column", columns: [split.column] };
    if (!draft.columns.includes("name"))
      return { refused: "no_name", kind: draft.kind };
    const mapping = readImportMapping(draft, width);
    if (!mapping) return { refused: "does_not_fit", kind: draft.kind };
    mappings.push(mapping);
  }
  return { mappings, ...(split && { split }) };
}
