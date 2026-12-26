import type { ImportTable } from "@hum/session";
import type { AiPayload } from "./ai.ts";

const SAMPLE_ROWS = 20;
const CHOICE_VALUES = 50;
const MAX_TEXT_CHARS = 120;
const MAX_SHAPE_CHARS = 32;
const MAX_REASON_CHARS = 500;
const MASK = "[masked]";

/**
 * The only source words that may leave Hum. Leave out single letters and words
 * that are also first names, such as mark, bill or max.
 */
const SAFE_WORDS = new Set(
  // i18n-ignore: words matched in a customer's file, never shown
  `account acquisition active actual added additional address after amount
  and annual approved archived area assembly asset assets assigned at
  available awaiting bar barcode based battery bin blocked branch brand
  break breakdown building by calibration canceled cancelled category cd
  class closed code color colour comment comments company complete completed
  completion condition contact contractor contractors corrective cost count
  created crew critical criticality currency current custom customer cycle
  cycles daily date days deferred delay department depth desc description
  detail details disposed done down downtime draft due duration each
  electrical email emergency employee end ended ends equip equipment
  estimated expiration expiry external facility failure false feedback field
  file finish finished first fix floor for frequency friday from full
  gallons green group height high hold home hour hourly hours hrs id idle
  image images in inactive info information inspection installed interval
  inventory invoice item items job key kg kind km labor labour last length
  level line link list liters litres loc location locations low lubrication
  machine main maintenance make manual manufacturer maximum mechanical
  medium meter meters method metres metric mfg mfr minimum minutes mobile
  model monday month monthly months name new next no non none normal not
  note notes number of off office on open operational optional order ordered
  orders org other out overdue owner parent part parts paused pcs pending
  percent performed phone photo photos plan planned plans plant pm pms po
  position postponed preventative preventive primary priority production
  project psi purchase purchased qty quantity quarterly rate reactive
  reading readings ready reason received record recurrence recurring red ref
  reference rejected related remarks repair reported request requested
  requester required requires resolved role room routine running saturday
  schedule scheduled secondary section serial service shift shutdown
  signature signed site size source spare standby start started starts stat
  state status stock stopped storage store sub subcategory supplier
  suppliers system tag tags team teams tech technician telephone temperature
  thursday time title to total true tuesday type unit units unplanned
  unscheduled update updated upgrade urgent usage use used user users value
  vendor vendors version waiting warehouse warranty wednesday week weekdays
  weekly weeks weight width with wo work worker workorder wos year yearly
  years yellow yes zone`.split(/\s+/),
);

const OF_RECORD =
  // i18n-ignore: a pattern for headings in a customer's file, never shown
  "(?:(?:work order|workorder|wo|asset|equipment|location|part|item|pm|meter) )?";
const CHOICE = new RegExp(
  `^${OF_RECORD}(?:active|archived|category|class|condition|criticality|days of week|kind|non stock|priority|record (?:kind|type)|recurrence (?:based on|type)|requires signature|stat|stat cd|state|status|status code|type|unit|units)$`,
);
const SHAPED = new RegExp(
  `^${OF_RECORD}(?:barcode|code|completed (?:at|on)|completion date|created (?:at|on)|date (?:completed|created|due)|due|due date|due date delay|end date|ends on|estimated hours|frequency|id|minimum quantity|no|number|qty|quantity|reading|serial|serial (?:no|number)|start date|starts on|update frequency|warranty expiration date)$`,
);
const TEXT = new RegExp(
  `^${OF_RECORD}(?:additional information|comments?|desc|description|details|feedback|name|notes?|remarks|title)$`,
);

const PROCEDURE_STEM =
  /step|check(?:s|list)|proced|instruc|safety|lockout|tagout|isolat|hazard|permit|precaution|methodstatement|jobplan|danger|risk|(?<!con)sequence|directions/;
const PROCEDURE_WORD =
  /(?<!\p{L})(?:how\W*to|loto|sops?|ppe|jsas?|swms|tasks?|warnings?|cautions?)(?!\p{L})/u;
const LOCKOUT =
  /(?<!\p{L})(?:lock\W*out|tag\W*out|loto|de\W*energi[sz]ed?)(?!\p{L})/u;
const NUMBERED =
  /(?:(?:^|[\s;,])(?:step\s*\d{1,3}(?!\d)|\d{1,3}(?:\)|\.(?!\d))\s*(?=\p{L}))|^\d{1,3}\s*[-:]\s)/gmu;
const BULLET = /^[ \t]*(?:[-*•▪◦☐☑✓]|\[[ x]?\])[ \t]*(?=\p{L})/gmu;
const LETTERED =
  /(?:^[ \t]*\(?([a-z]|[ivx]{2,4})[.)]|\s([a-z]|[ivx]{2,4})\))[ \t]*(?=\p{L})/gmu;
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"];
const CLAUSE =
  /[\r\n;|>→]|(?<=[.!])(?=[\s\p{L}])|(?<!\p{L})(?=(?:then|next|finally)(?!\p{L}))/u;
const LABEL =
  /^\W*(?:dangers?|warnings?|cautions?|ppe)(?:\s*[:!–—]|\s*-\s|\s+-)/u;
const ACTION =
  /^\W*(?:(?:first|then|next|finally)\W+)?(?:always|apply|attach|check|clean|close|confirm|connect|disconnect|do not|drain|ensure|fit|inspect|install|isolate|lock|loosen|lubricate|measure|never|notify|open|press|put|record|release|remove|replace|restart|shut|start|stop|switch|tag|test|tighten|turn|vent|verify|wait|wear)\s+\p{L}/u;

/**
 * One file: a workbook's sheets in order, or a CSV's one table. A sheet that
 * isn't sent is null, so the sheets after it keep their ids.
 */
export interface ImportAiFile {
  sources: readonly (ImportTable | null)[];
}

/** Ids count from 1, by place: the first file's second sheet is `f1s2`. */
export const sheetId = (file: number, sheet: number) =>
  `f${file + 1}s${sheet + 1}`;
export const columnId = (sheet: string, column: number) =>
  `${sheet}c${column + 1}`;

/** The fields of each kind of record an import fills, as `importFields` lists them. */
export type ImportAiVocabulary = Readonly<Record<string, readonly string[]>>;

/**
 * The kinds a person confirmed for a sheet, by its id (`f1s1`). None means the
 * sheet is left out. Hum checks the reply against them and never sends them.
 */
export type ConfirmedKinds = Readonly<Record<string, readonly string[]>>;

interface ManualColumn {
  id: string;
  /** `unreadable`: no word of its heading may be sent. */
  why: "procedure" | "unreadable";
}

export interface ImportAiInput {
  /**
   * Flat, as the AI gateway takes it: one JSON string per column, the kinds of
   * record, and their fields as `kind.field`.
   */
  data: { columns: string[]; kinds: string[]; fields: string[] } & AiPayload;
  /**
   * What a reply may name, by position: the first file's second sheet is
   * `f1s2`, and that sheet's third column `f1s2c3`.
   */
  sheets: readonly string[];
  columns: readonly string[];
  /** The columns whose heading lost a word to `[masked]`. Kept in Hum, never sent. */
  masked: readonly string[];
  manual: readonly ManualColumn[];
}

interface ImportAiProposal {
  target: string;
  /** Record kinds for a sheet, `kind.field` for a column. A mixed sheet has several. */
  values: string[];
  reason: string;
}

/** What a person decides about one sheet or column. No reply can make Hum sure (Import rule 26). */
export type ImportAiDecision =
  | ({
      group: "needs_a_look";
      /**
       * The column's heading lost a word, so what is left is incomplete
       * evidence: it can never become Hum is sure. Null for a sheet.
       */
      heading_masked: boolean | null;
    } & ImportAiProposal)
  | { group: "cant_place"; target: string };

export interface RefusedImportAiProposal {
  /** Its place in the reply. */
  index: number;
  why:
    | "malformed"
    | "unknown_target"
    | "manual_only"
    | "duplicate_target"
    | "unknown_value"
    | "procedure"
    | "contradicts_confirmed"
    | "out_of_kind"
    | "competing";
}

function plain(text: string): string {
  return text.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "");
}

/** The text's safe words, with every other run of words and digits masked. */
function safeWords(text: string): string {
  const source = plain(text).trim();
  if (source.length > MAX_TEXT_CHARS || source.includes("@")) return MASK;
  const words = (
    source.replaceAll("#", " number ").match(/[\p{Alphabetic}\p{N}]+/gu) ?? []
  ).flatMap((word) =>
    SAFE_WORDS.has(word.toLowerCase())
      ? word
      : word.replace(/(\p{Ll})(?=\p{Lu})/gu, "$1 ").split(" "),
  );
  return words
    .map((word) => word.toLowerCase())
    .map((word) => (SAFE_WORDS.has(word) ? word : MASK))
    .filter((word, at, all) => word !== MASK || all[at - 1] !== MASK)
    .join(" ");
}

/** A heading as the AI gets it, and whether that hides a word of it. */
export function projectHeading(source: string) {
  const header = safeWords(source);
  return { header, masked: header.includes(MASK) };
}

/** An ID, date or number with each letter as `A` and each digit as `#`. */
function shape(cell: string): string {
  const source = plain(cell).trim();
  if (source === "") return "";
  if (
    source.length > MAX_SHAPE_CHARS ||
    !/\p{N}/u.test(source) ||
    !/^[\p{L}\p{N} .,:/\-_#+()]+$/u.test(source)
  )
    return MASK;
  return source.replace(/\p{L}/gu, "A").replace(/\p{N}/gu, "#");
}

function namesProcedure(name: string): boolean {
  const text = plain(name).toLowerCase();
  return (
    PROCEDURE_STEM.test(text.replace(/[^\p{L}]/gu, "")) ||
    PROCEDURE_WORD.test(text.replaceAll("_", " "))
  );
}

/** Two marks in a row that follow on, so initials aren't taken for a list. */
function hasLetteredList(text: string): boolean {
  let last = "";
  for (const [, atStart, inline] of text.matchAll(LETTERED)) {
    const mark = atStart ?? inline ?? "";
    const roman = ROMAN.indexOf(last);
    if (
      (roman >= 0 && ROMAN[roman + 1] === mark) ||
      (last.length === 1 &&
        mark.length === 1 &&
        mark.charCodeAt(0) === last.charCodeAt(0) + 1)
    )
      return true;
    last = mark;
  }
  return false;
}

function holdsProcedure(cell: string): boolean {
  const text = plain(cell).toLowerCase();
  const clauses = text.split(CLAUSE);
  return (
    LOCKOUT.test(text) ||
    clauses.some((clause) => LABEL.test(clause)) ||
    hasLetteredList(text) ||
    (text.match(NUMBERED)?.length ?? 0) > 1 ||
    (text.match(BULLET)?.length ?? 0) > 1 ||
    clauses.filter((clause) => ACTION.test(clause)).length > 1
  );
}

function hasStepPerRow(cells: readonly string[]): boolean {
  const filled = cells.filter((cell) => cell.trim() !== "");
  const steps = filled.filter((cell) => ACTION.test(plain(cell).toLowerCase()));
  return steps.length > 1 && steps.length * 2 >= filled.length;
}

function choiceValues(cells: readonly string[]): string[] {
  const values = new Set<string>();
  for (const cell of cells) {
    const value = safeWords(cell);
    if (value !== "") values.add(value);
    if (values.size === CHOICE_VALUES) break;
  }
  return [...values];
}

function isStrings(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTable(value: unknown): value is ImportTable {
  return (
    isObject(value) &&
    isStrings(value.headers) &&
    typeof value.header_row === "number" &&
    Array.isArray(value.rows) &&
    value.rows.every(
      (row) =>
        isObject(row) && typeof row.row === "number" && isStrings(row.cells),
    )
  );
}

function isFile(value: unknown): value is ImportAiFile {
  return (
    isObject(value) &&
    Array.isArray(value.sources) &&
    value.sources.every((source) => source === null || isTable(source))
  );
}

/** Each sheet's sample rows. The sheets take turns, so a long one can't use up the file's share. */
function sampleRows(sheets: ImportAiFile["sources"]): ImportTable["rows"][] {
  const turns = sheets
    .flatMap((table, sheet) =>
      (table?.rows ?? [])
        .filter(({ cells }) => cells.some((cell) => cell.trim() !== ""))
        .slice(0, SAMPLE_ROWS)
        .map((row, turn) => ({ row, sheet, turn })),
    )
    .sort((a, b) => a.turn - b.turn)
    .slice(0, SAMPLE_ROWS);
  return sheets.map((_, at) =>
    turns.filter(({ sheet }) => sheet === at).map(({ row }) => row),
  );
}

/**
 * All that may leave Hum about an import's files (Import rules 24 and 25).
 * Hum decides from an exact list of headings which columns send masked values
 * or shapes; every other column sends its masked heading alone. Anything else
 * on a file or table, such as its name, is never read. Null when one is
 * malformed: nothing is sent and the import goes on by hand.
 */
export function importAiInput(
  files: readonly unknown[],
  vocabulary: ImportAiVocabulary,
): ImportAiInput | null {
  if (!files.every(isFile)) return null;
  const sheets: string[] = [];
  const columns: string[] = [];
  const masked: string[] = [];
  const manual: ManualColumn[] = [];
  const packet: string[] = [];
  for (const [fileAt, { sources }] of files.entries()) {
    const samples = sampleRows(sources);
    for (const [sheetAt, table] of sources.entries()) {
      if (!table) continue;
      const { headers, rows } = table;
      const sheet = sheetId(fileAt, sheetAt);
      const before = columns.length;
      for (const [at, source] of headers.entries()) {
        const id = columnId(sheet, at);
        const { header, masked: isMasked } = projectHeading(source);
        const cells = rows.map((row) => row.cells[at] ?? "");
        const known =
          CHOICE.test(header) || SHAPED.test(header) || TEXT.test(header);
        if (
          namesProcedure(source) ||
          cells.some(holdsProcedure) ||
          (!known && hasStepPerRow(cells))
        ) {
          manual.push({ id, why: "procedure" });
          continue;
        }
        if (header === "" || header === MASK) {
          manual.push({ id, why: "unreadable" });
          continue;
        }
        columns.push(id);
        if (isMasked) masked.push(id);
        packet.push(
          JSON.stringify({
            sheet,
            id,
            header,
            ...(CHOICE.test(header) && { values: choiceValues(cells) }),
            ...(SHAPED.test(header) && {
              samples: samples[sheetAt]?.map((row) =>
                shape(row.cells[at] ?? ""),
              ),
            }),
          }),
        );
      }
      if (columns.length > before) sheets.push(sheet);
    }
  }
  const fields = Object.entries(vocabulary).flatMap(([kind, names]) =>
    names.map((name) => `${kind}.${name}`),
  );
  return {
    data: {
      columns: packet,
      kinds: Object.keys(vocabulary).filter((kind) => !namesProcedure(kind)),
      fields: fields.filter((field) => !namesProcedure(field)),
    },
    sheets,
    columns,
    masked,
    manual,
  };
}

/** Whether every sheet id is one of `files` and every kind one of `vocabulary`. */
export function fitsConfirmedKinds(
  files: readonly ImportAiFile[],
  vocabulary: ImportAiVocabulary,
  confirmed: ConfirmedKinds,
): boolean {
  const sheets = files.flatMap(({ sources }, file) =>
    sources.map((_, sheet) => sheetId(file, sheet)),
  );
  return Object.entries(confirmed).every(
    ([sheet, kinds]) =>
      sheets.includes(sheet) &&
      isStrings(kinds) &&
      kinds.every((kind) => Object.hasOwn(vocabulary, kind)),
  );
}

function readProposal(value: unknown): ImportAiProposal | null {
  if (
    !isObject(value) ||
    Object.keys(value).sort().join() !== "reason,target,values"
  )
    return null;
  const { target, values, reason } = value;
  if (
    typeof target !== "string" ||
    !isStrings(values) ||
    values.length === 0 ||
    new Set(values).size !== values.length ||
    typeof reason !== "string" ||
    reason.trim() === "" ||
    reason.length > MAX_REASON_CHARS
  )
    return null;
  return { target, values, reason };
}

/**
 * Every sheet and column sent, once each, with the proposal a person may be
 * shown for it. The reply is untrusted: it can't name a column Hum kept back, a
 * word Hum didn't send, a field of another kind than its sheet's, or its own
 * certainty. A kind in `confirmed` wins over the reply's. Null when the reply
 * isn't a list of at most one proposal per target.
 */
export function readImportAiReply(
  input: ImportAiInput,
  reply: unknown,
  confirmed: ConfirmedKinds = {},
): {
  decisions: ImportAiDecision[];
  refused: RefusedImportAiProposal[];
} | null {
  const targets = [...input.sheets, ...input.columns];
  if (
    !isObject(reply) ||
    Object.keys(reply).join() !== "proposals" ||
    !Array.isArray(reply.proposals) ||
    reply.proposals.length > targets.length
  )
    return null;
  const read = reply.proposals.map(readProposal);
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const proposal of read) {
    if (!proposal) continue;
    if (seen.has(proposal.target)) repeated.add(proposal.target);
    seen.add(proposal.target);
  }

  const accepted = new Map<string, ImportAiProposal & { index: number }>();
  const refused: RefusedImportAiProposal[] = [];
  const isSheet = (target = "") => input.sheets.includes(target);
  const sheetOf = (column: string) => column.replace(/c\d+$/, "");
  const problem = (
    proposal: ImportAiProposal | null,
  ): RefusedImportAiProposal["why"] | null => {
    if (!proposal) return "malformed";
    const { target, values, reason } = proposal;
    if (input.manual.some(({ id }) => id === target)) return "manual_only";
    if (!targets.includes(target)) return "unknown_target";
    if (repeated.has(target)) return "duplicate_target";
    if (values.some(namesProcedure) || holdsProcedure(reason))
      return "procedure";
    const known = isSheet(target) ? input.data.kinds : input.data.fields;
    if (!values.every((value) => known.includes(value))) return "unknown_value";
    if (isSheet(target)) {
      const kinds = confirmed[target] ?? values;
      return values.every((kind) => kinds.includes(kind))
        ? null
        : "contradicts_confirmed";
    }
    const sheet = sheetOf(target);
    const kinds = confirmed[sheet] ?? accepted.get(sheet)?.values ?? [];
    return values.every((field) =>
      kinds.some((kind) => field.startsWith(`${kind}.`)),
    )
      ? null
      : "out_of_kind";
  };

  // Sheets first, so a column's kind is known wherever the reply puts it.
  const sheetsFirst = [...read.entries()].sort(
    ([, a], [, b]) => Number(isSheet(b?.target)) - Number(isSheet(a?.target)),
  );
  for (const [index, proposal] of sheetsFirst) {
    const why = problem(proposal);
    if (why) refused.push({ index, why });
    else if (proposal) accepted.set(proposal.target, { ...proposal, index });
  }

  const claims = new Map<string, string[]>();
  for (const { target, values } of accepted.values())
    for (const value of isSheet(target) ? [] : values) {
      const claim = `${sheetOf(target)} ${value}`;
      claims.set(claim, [...(claims.get(claim) ?? []), target]);
    }
  const competing = new Set(
    [...claims.values()].filter((columns) => columns.length > 1).flat(),
  );
  for (const target of competing) {
    const index = accepted.get(target)?.index;
    if (index !== undefined) refused.push({ index, why: "competing" });
    accepted.delete(target);
  }

  return {
    decisions: targets.map((target) => {
      const proposal = accepted.get(target);
      return proposal
        ? {
            group: "needs_a_look",
            target,
            values: proposal.values,
            reason: proposal.reason,
            heading_masked: isSheet(target)
              ? null
              : input.masked.includes(target),
          }
        : { group: "cant_place", target };
    }),
    refused: refused.sort((a, b) => a.index - b.index),
  };
}
