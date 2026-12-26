import {
  IMPORT_HEADER_ROWS,
  type ImportFileProblem,
  type ImportKind,
  type ImportMapping,
  type ImportSource,
  type ImportSplit,
  type ImportTable,
  importFields,
  importKinds,
  importTable,
  readImportMapping,
  readImportSplit,
} from "@hum/session";
import { type ImportMatches, proposeImportMatches } from "./import-ai.ts";
import {
  columnId,
  type ImportAiDecision,
  type ImportAiInput,
  projectHeading,
  type RefusedImportAiProposal,
  sheetId,
} from "./import-ai-input.ts";

/** A sheet's finished mapping, as a person chose it or a saved set holds it. */
export interface ImportSheetMapping {
  mappings: ImportMapping[];
  split?: ImportSplit | null;
}

/** The column that identifies each kind's records. Only a person picks it (Import rule 14). */
export type ImportIdentify = Partial<Record<ImportKind, number | null>>;

/** What a person chose for one sheet so far. */
export interface ImportSheetChoices {
  /** Null until they say which row holds the headings. */
  header_row: number | null;
  /** Missing or empty until they confirm one. */
  kinds?: ImportKind[];
  left_out?: boolean;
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
  /** Why Hum kept it from the AI. */
  manual: ImportAiInput["manual"][number]["why"] | null;
}

export interface ImportSheetMatch {
  id: string;
  /** Its place in the upload, from 0. */
  position: number;
  /** For display only. Names can repeat, so a sheet is known by its `id`. */
  sheet: string | null;
  header_row: number | null;
  state: "asked" | "mapped" | "left_out" | "unreadable";
  /** Set when `unreadable`. `no_header`: nobody chose a heading row. */
  problem: ImportFileProblem["problem"] | null;
  /** The kinds a person confirmed. They win over `kind`. */
  confirmed: ImportKind[];
  kind: ImportAiDecision | null;
  identify: Record<ImportKind, number | null>;
  /** Set when `mapped`, unchanged. */
  mapped: ImportSheetMapping | null;
  /** Every column once, or none when Hum couldn't read the headings. */
  columns: ImportColumnMatch[];
}

/** Every outcome has the same sheets, so a person can always go on by hand. */
export type ImportSourceMatches = (
  | { outcome: "proposals"; refused: RefusedImportAiProposal[] }
  | Exclude<ImportMatches, { outcome: "proposals" }>
) & {
  /** Empty when the choices don't fit the files. */
  uploads: { sheets: ImportSheetMatch[] }[];
};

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

function tableOf(
  source: ImportSource,
  headerRow: number | null,
): ImportTable | ImportFileProblem {
  if (source.problem) return { problem: source.problem };
  if (headerRow === null) return { problem: "no_header" };
  return importTable(source.rows, headerRow);
}

/** A sheet before any answer, with its table when it goes to the AI. Null when the choices don't fit it. */
function openSheet(
  id: string,
  position: number,
  source: ImportSource,
  choices: ImportSheetChoices,
): { sheet: ImportSheetMatch; sent: ImportTable | null } | null {
  const { header_row, kinds = [], left_out, mapped } = choices;
  if (!isHeaderRow(header_row)) return null;
  const read = tableOf(source, header_row);
  const headings = "problem" in read ? null : read.headers;
  const identifies = (kind: ImportKind) =>
    (mapped
      ? mapped.mappings.find((mapping) => mapping.kind === kind)?.identify
      : choices.identify?.[kind]) ?? null;
  const identify = {
    location: identifies("location"),
    asset: identifies("asset"),
  };
  if (
    headings &&
    ((mapped && !fitsMapping(mapped, headings.length)) ||
      !importKinds.every((kind) => isColumn(identify[kind], headings.length)))
  )
    return null;
  const state = left_out
    ? "left_out"
    : !headings
      ? "unreadable"
      : mapped
        ? "mapped"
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
        manual: null,
      })),
    },
  };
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
    uploads,
    signal,
  }: {
    person: string;
    site: string;
    uploads: readonly ImportAiUpload[];
    signal?: AbortSignal;
  },
): Promise<ImportSourceMatches> {
  const files: { sources: (ImportTable | null)[] }[] = [];
  const opened: { sheets: ImportSheetMatch[] }[] = [];
  const confirmed: Record<string, ImportKind[]> = {};
  for (const [file, { sources, choices }] of uploads.entries()) {
    const sent: (ImportTable | null)[] = [];
    const sheets: ImportSheetMatch[] = [];
    for (const [position, source] of sources.entries()) {
      const chosen = choices[position];
      const id = sheetId(file, position);
      const open = chosen && openSheet(id, position, source, chosen);
      if (!open || choices.length !== sources.length)
        return { error: "bad_request", uploads: [] };
      sent.push(open.sent);
      sheets.push(open.sheet);
      if (open.sent && open.sheet.confirmed.length > 0)
        confirmed[id] = open.sheet.confirmed;
    }
    files.push({ sources: sent });
    opened.push({ sheets });
  }

  const answer = await proposeImportMatches(on, {
    person,
    site,
    files,
    vocabulary: importFields,
    confirmed,
    ...(signal && { signal }),
  });
  if (!("outcome" in answer) || answer.outcome !== "proposals")
    return { ...answer, uploads: opened };
  const decisions = new Map(answer.decisions.map((d) => [d.target, d]));
  const manual = new Map(answer.manual.map(({ id, why }) => [id, why]));
  return {
    outcome: "proposals",
    refused: answer.refused,
    uploads: opened.map(({ sheets }) => ({
      sheets: sheets.map((sheet) => ({
        ...sheet,
        kind: decisions.get(sheet.id) ?? null,
        columns: sheet.columns.map((column) => ({
          ...column,
          decision: decisions.get(column.id) ?? null,
          manual: manual.get(column.id) ?? null,
        })),
      })),
    })),
  };
}

/** A field with its kind, as a proposal names it: `asset.name`. */
export type ImportFieldWord = {
  [K in ImportKind]: `${K}.${(typeof importFields)[K][number]}`;
}[ImportKind];

/** What a person decided for one sheet. */
export interface ImportSheetDecisions {
  kinds: readonly ImportKind[];
  /** The kind column and what each of its values is. Needed for several kinds. */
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
      refused: "not_asked" | "no_kind" | "needs_split" | "bad_split";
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
  | { refused: "no_name" | "does_not_fit"; kind: ImportKind };

const fitsSplit = (
  split: ImportSplit,
  kinds: readonly ImportKind[],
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
  const confirmed = importKinds.filter((kind) => kinds.includes(kind));
  if (sheet.state !== "asked") return { refused: "not_asked" };
  if (confirmed.length === 0) return { refused: "no_kind" };
  if (confirmed.length > 1 && !split) return { refused: "needs_split" };
  if (split && !fitsSplit(split, confirmed, width))
    return { refused: "bad_split" };

  const drafts = confirmed.map((kind) => {
    const own = identify[kind];
    return {
      kind,
      columns: Array<string | null>(width).fill(null),
      identify: own === undefined ? sheet.identify[kind] : own,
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
