import { createHash } from "node:crypto";
import {
  IMPORT_HEADER_ROWS,
  type ImportError,
  type ImportMapping,
  type ImportOutcome,
  type ImportSource,
  type ImportSourceInfo,
  type ImportSourcesNeeded,
  type ImportSplit,
  type ImportSupply,
  type ImportTable,
  importKinds,
  importTable,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_FILE_NAME,
  MAX_IMPORT_FILLED_ROWS,
  MAX_IMPORT_ROWS,
  readBinChoices,
  readConfirmedIdColumn,
  readImportMapping,
  readImportRows,
  readImportSplit,
  readImportSupply,
  readPeopleChoice,
  readPlacements,
  readSystemChoice,
  splitRows,
} from "@hum/session";
import type { PlanSource } from "./import-plan.ts";
import { readXlsx, type XlsxSheet } from "./import-xlsx.ts";

const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const bad = { error: "bad_request" } as const;
export function excelText(value: XlsxSheet["rows"][number][number]): string {
  if (value instanceof Date)
    return value.toISOString().replace(/T00:00:00\.000Z$/, "");
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return value ?? "";
}

export async function readUpload(
  body: unknown,
  remaining: number,
  legacy = false,
): Promise<
  | { sources: ImportSource[]; bytes: Buffer; name: string }
  | Exclude<ImportError, ImportSourcesNeeded>
> {
  if (
    !object(body) ||
    typeof body.file !== "string" ||
    typeof body.file_name !== "string"
  )
    return bad;
  const name = body.file_name.trim();
  if (!name || [...name].length > MAX_IMPORT_FILE_NAME || /\p{Cc}/u.test(name))
    return bad;
  const bytes = Buffer.from(body.file, "base64");
  if (bytes.toString("base64") !== body.file) return bad;
  if (bytes.length > remaining) return { error: "file", problem: "too_large" };
  const refused = { error: "file", source: name } as const;
  if (
    /\.xls$/i.test(name) ||
    bytes.subarray(0, 4).toString("hex") === "d0cf11e0"
  )
    return { ...refused, problem: "xls" };
  if (!/\.xlsx$/i.test(name)) {
    const rows = readImportRows(bytes, !legacy);
    if ("problem" in rows) return { ...refused, ...rows };
    return { bytes, name, sources: [{ name, sheet: null, rows }] };
  }
  const result = await readXlsx(bytes, {
    ms: 30000,
    heapMb: 384,
    inputBytes: MAX_IMPORT_BYTES,
    outputBytes: MAX_IMPORT_BYTES * 8,
  });
  if ("problem" in result)
    return {
      ...refused,
      problem:
        result.problem === "xls"
          ? "xls"
          : result.problem === "limit"
            ? "workbook_limit"
            : "workbook",
    };
  return {
    sources: result.sheets.map((sheet) => sheetSource(name, sheet)),
    bytes,
    name,
  };
}

function sheetSource(file: string, sheet: XlsxSheet): ImportSource {
  const source = {
    name: file + " › " + (sheet.name.replace(/\p{Cc}/gu, "�") || "…"),
    sheet: sheet.name,
  };
  const refuse = (
    problem: NonNullable<ImportSource["problem"]>,
  ): ImportSource => ({ ...source, problem, rows: [] });
  if (!sheet.name.trim() || /\p{Cc}/u.test(sheet.name)) return refuse("sheet");
  const rows: ImportSource["rows"] = [];
  for (const [i, cells] of sheet.rows.entries()) {
    if (cells.length > MAX_IMPORT_COLUMNS) return refuse("too_many_columns");
    if (
      cells.some(
        (v) =>
          (v instanceof Date && !Number.isFinite(v.getTime())) ||
          // Neither a NUL nor half a character can be stored as it is.
          (typeof v === "string" && /\0|\p{Surrogate}/u.test(v)),
      )
    )
      return refuse("sheet");
    const text = cells.map(excelText);
    if (text.some((c) => c.trim())) rows.push({ row: i + 1, cells: text });
    if (rows.length > MAX_IMPORT_FILLED_ROWS) return refuse("too_many_rows");
  }
  return { ...source, rows };
}

export async function readSources(body: unknown) {
  const read = await readUpload(body, MAX_IMPORT_BYTES);
  return "error" in read ? read : { sources: read.sources };
}

const SELECTION_KEYS = [
  "sheet",
  "header_row",
  "mappings",
  "split",
  "placements",
  "bins",
  "continues",
  "continues_file",
  "system",
  "confirmed_id_column",
  "id_context",
  "people",
];
/** A sheet the person is importing, by its place in the request's files. */
export interface ChosenSheet extends ImportTable {
  upload: number;
  position: number;
  mappings: ImportMapping[];
  split: ImportSplit | null;
  /** The rows of each kind after the split. Null when every kind reads every row. */
  groups: ReturnType<typeof splitRows>;
}

export interface ReadSet {
  files: PlanSource[];
  omitted: ImportOutcome[];
  sources: ImportSourceInfo[] | null;
  hashes: string[];
  file_name: string;
  /** The photos and documents supplied beside the files. */
  supply?: ImportSupply;
  chosen: ChosenSheet[];
  /** The sheets of those files left out, as read. Only for an import that names its proposals. */
  unchosen: { upload: number; position: number; source: ImportSource }[];
}

export async function readRequest(
  body: unknown,
  run = false,
): Promise<ReadSet | Exclude<ImportError, ImportSourcesNeeded>> {
  if (!object(body)) return bad;
  const legacy = !("files" in body);
  const keys = legacy
    ? ["file", "file_name", "mapping"]
    : ["files", "attachments"];
  if (run)
    keys.push(
      "id",
      "digest",
      ...(legacy ? [] : ["save", "proposals", "proposal_files"]),
    );
  if (Object.keys(body).some((k) => !keys.includes(k))) return bad;
  const uploads = legacy ? [body] : body.files;
  if (!Array.isArray(uploads) || !uploads.length) return bad;
  const supply = readImportSupply(body.attachments);
  if (supply === null) return bad;
  const files: PlanSource[] = [];
  const omitted: ImportOutcome[] = [];
  const sources: ImportSourceInfo[] = [];
  const hashes: string[] = [];
  const chosen: ChosenSheet[] = [];
  const unchosen: ReadSet["unchosen"] = [];
  const names = new Set<string>();
  let remaining = MAX_IMPORT_BYTES,
    rows = 0,
    file_name = "";
  for (const upload of uploads) {
    const read = await readUpload(upload, remaining, legacy);
    if ("error" in read) {
      if (legacy && read.error === "file") {
        const { source, ...error } = read;
        return error;
      }
      return read;
    }
    file_name ||= read.name;
    remaining -= read.bytes.length;
    hashes.push(createHash("sha256").update(read.bytes).digest("hex"));
    const selections = legacy
      ? [
          {
            sheet: null,
            header_row: read.sources[0]?.rows[0]?.row ?? 1,
            mappings: [body.mapping],
          },
        ]
      : upload.sources;
    if (!Array.isArray(selections) || !selections.length) return bad;
    for (const choice of selections) {
      if (
        !object(choice) ||
        !Array.isArray(choice.mappings) ||
        (!choice.mappings.length && !choice.split) ||
        choice.mappings.length > importKinds.length ||
        typeof choice.header_row !== "number" ||
        (!legacy && choice.header_row > IMPORT_HEADER_ROWS)
      )
        return bad;
      if (Object.keys(choice).some((k) => !SELECTION_KEYS.includes(k)))
        return bad;
      const source = read.sources.find((s) => s.sheet === choice.sheet);
      if (!source) return bad;
      const { name } = source;
      const refused = {
        error: "file",
        ...(!legacy ? { source: name } : {}),
      } as const;
      if (source.problem) return { ...refused, problem: source.problem };
      if (names.has(name)) return { ...refused, problem: "duplicate_file" };
      names.add(name);
      const table = importTable(source.rows, choice.header_row);
      if ("problem" in table) return { ...refused, ...table };
      rows += table.rows.length;
      if (rows > MAX_IMPORT_ROWS)
        return { error: "file", problem: "too_many_rows" };
      const split =
        choice.split === undefined
          ? undefined
          : readImportSplit(choice.split, table.headers.length);
      const placements =
        choice.placements === undefined
          ? undefined
          : readPlacements(choice.placements);
      const bins =
        choice.bins === undefined ? undefined : readBinChoices(choice.bins);
      const people =
        choice.people === undefined
          ? undefined
          : readPeopleChoice(choice.people);
      if (
        split === null ||
        placements === null ||
        bins === null ||
        people === null ||
        (people && sources.some((s) => s.people))
      )
        return bad;
      const from = readSystemChoice(choice);
      if (!from) return bad;
      const confirmed_id_column =
        choice.confirmed_id_column === undefined
          ? undefined
          : readConfirmedIdColumn(choice, table.headers.length);
      if (confirmed_id_column === null) return bad;
      const contexts = choice.id_context;
      if (
        contexts !== undefined &&
        (!object(contexts) ||
          from.continues_file === undefined ||
          Object.keys(contexts).length > 0 !==
            (confirmed_id_column !== undefined))
      )
        return bad;
      // The bytes include all workbook cells. Answers on sibling sheets
      // and confirmation ticks are deliberately outside this fingerprint.
      const fingerprint = createHash("sha256")
        .update(
          JSON.stringify([
            hashes.at(-1),
            read.name,
            source.sheet,
            table.header_row,
            from,
            split,
            choice.mappings,
          ]),
        )
        .digest("hex");
      const groups = split ? splitRows(table, split) : undefined;
      if (groups === null) return bad;
      const info = {
        name,
        header_row: table.header_row,
        headers: table.headers,
        ...(split ? { split } : {}),
        ...from,
        ...(confirmed_id_column === undefined ? {} : { confirmed_id_column }),
      };
      const mappings: ImportMapping[] = [];
      const kinds = new Set();
      // Work orders name people too. One mapping carries what was decided.
      const peopleKind = choice.mappings.some(
        (m) => object(m) && m.kind === "person",
      )
        ? "person"
        : "work_order";
      for (const raw of choice.mappings) {
        const mapping = readImportMapping(raw, table.headers.length);
        // The one-file request came before confirmed values and other kinds.
        if (
          !mapping ||
          (legacy &&
            (mapping.rules ||
              (mapping.kind !== "location" && mapping.kind !== "asset"))) ||
          kinds.has(mapping.kind)
        )
          return bad;
        const context = contexts?.[mapping.kind];
        if (
          context !== undefined &&
          (typeof context !== "string" || !/^[a-f0-9]{64}$/.test(context))
        )
          return bad;
        kinds.add(mapping.kind);
        mappings.push(mapping);
        const selected = groups ? groups.get(mapping.kind) : table.rows;
        if (
          !selected ||
          (split &&
            (mapping.columns[split.column] !== null ||
              mapping.identify === split.column))
        )
          return bad;
        files.push({
          name: legacy ? "" : name,
          table: { ...table, rows: selected },
          mapping,
          byValue: !!split,
          leftOut: groups
            ?.get("left_out")
            ?.map(({ cells }) => (cells[mapping.identify ?? -1] ?? "").trim()),
          ...from,
          confirmed_id_column,
          idCheck: {
            upload: fingerprint,
            requested: contexts !== undefined,
            context,
          },
        });
        sources.push({
          ...info,
          mapping,
          ...(placements && mapping.kind === "asset" ? { placements } : {}),
          ...(bins && mapping.kind === "part" ? { bins } : {}),
          ...(people && mapping.kind === peopleKind ? { people } : {}),
        });
      }
      if (contexts && Object.keys(contexts).some((k) => !kinds.has(k)))
        return bad;
      if (placements && !kinds.has("asset")) return bad;
      if (bins && !kinds.has("part")) return bad;
      if (people && !kinds.has(peopleKind)) return bad;
      chosen.push({
        upload: hashes.length - 1,
        position: read.sources.indexOf(source),
        ...table,
        mappings,
        split: split ?? null,
        groups: groups ?? null,
      });
      if (groups && split) {
        for (const kind of groups.keys())
          if (kind !== "left_out" && !kinds.has(kind)) return bad;
        if (!kinds.size) sources.push({ ...info, mapping: null });
        for (const { row, cells } of groups.get("left_out") ?? []) {
          omitted.push({
            rows: [row],
            origins: [{ source: name, row }],
            name: (cells[split.column] ?? "").trim(),
            result: "left_out",
            reason: { code: "left_out" },
            source_id: null,
            parent: null,
            location: null,
          });
        }
      }
    }
    if (body.proposals !== undefined) {
      const upload = hashes.length - 1;
      for (const [position, source] of read.sources.entries())
        if (!chosen.some((c) => c.upload === upload && c.position === position))
          unchosen.push({ upload, position, source });
    }
  }
  return {
    files,
    omitted,
    hashes,
    file_name,
    ...(supply && { supply }),
    chosen,
    unchosen,
    sources: legacy ? null : sources,
  };
}
