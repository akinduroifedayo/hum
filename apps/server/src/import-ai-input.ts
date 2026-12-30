import {
  type ImportSystemHint,
  type ImportTable,
  type ImportValueField,
  importSystems,
  parentsShown,
} from "@hum/session";
import type { AiPayload } from "./ai.ts";
import { formalFields, isFormal } from "./import-ai-formal.ts";
import {
  closedHeading,
  closedSample,
  closedValue,
  closedVocabulary,
  kindValue,
  MASK,
  plain,
  sendsOf,
} from "./import-ai-outputs.ts";
import {
  canMean,
  equipmentWord,
  equipmentWords,
  parentsTarget,
  readAnswer,
  readTypeAnswer,
  starterTypes,
  targetWord,
  valueAnswers,
  valueTarget,
  wordTarget,
} from "./import-ai-terms.ts";

const SAMPLE_ROWS = 20;
const CHOICE_VALUES = 50;
const MAX_REASON_CHARS = 500;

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

/** A cell that opens with one of these holds a safety instruction, as `Wear gloves` does. */
const SAFETY_ORDER =
  /^[^\p{L}]*(?:(?:step|first|then|next|finally|always|please|must)[^\p{L}]+)*(?:wear|lock|tag|isolate|vent|never|do[\s-]+not|don['’]?t|evacuate|depressuri[sz]e|de-?energi[sz]e|barricade|turn\s+off|switch\s+off|unplug|put\s+on|keep|avoid|beware|st(?:and|ay)\s+clear)([^\p{L}]+)\p{L}/u;

/** Says when something is done, or that it must or can't be: a rule or a step, not a name. */
const CONDITION =
  /(?<![\p{L}\p{N}-])(?:after|before|if|once|then|unless|until|when(?:ever)?|while|whilst|must|shall|should|can(?:no|['’]?)t|not)(?![\p{L}\p{N}-])/u;
const STATEMENT = /(?<![\p{L}\p{N}-])(?:is|are|be)(?![\p{L}\p{N}-])/u;
const NONE_OF = /^[^\p{L}\p{N}]*no\s+\p{L}/u;
/** A word and the article after it. A capital A alone is a designation, as in `Type A seal`. */
const BEFORE_ARTICLE =
  /(?<![\p{L}\p{N}'’-])([\p{L}\p{N}'’-]+)\s+(?:[Tt]he|THE|[Yy]our|YOUR|an?|AN)\s+\p{L}/gu;
/** Words an article follows inside a name: `seal for the mixer`. After any other it is a verb's object. */
const JOINS_NAME =
  /^(?:about|above|across|against|along|and|around|as|at|behind|below|beneath|beside|between|by|for|from|in|inside|into|near|of|on|onto|or|outside|over|per|plus|than|through|to|under|via|with|within|without)$/i;

/** Orders no asset is named for, unlike `Check valve` or `Stop button`. */
const ORDER =
  /^\W*(?:attach|confirm|disconnect|ensure|inspect|install|loosen|lubricate|notify|remove|replace|restart|tighten|verify)\s+\p{L}/u;
/** A single operating order can omit the article and punctuation. Keep
 * equipment labels such as Stop button, Shut off valve and Bleed valve. */
const OPERATING_ORDER =
  /^(?:(?:stop|shut\s+(?:off|down))\s+(?!(?:buttons?|switch(?:es)?|valves?|controls?)\b)|(?:cut|bleed|release|drain|vent)\s+(?:off\s+)?(?:power|supply|pressure|air|steam|gas|water|electricity)\s+(?:to|from|on|at|in)\s+)\p{L}/u;
const URGENCY = /\b(?:immediately|now|at once|urgently)\b/;

function ordersOperation(clause: string): boolean {
  const order = clause.replace(
    /^[^\p{L}]*(?:(?:step|first|then|next|finally|always|please|must|immediately)[^\p{L}]+)*/u,
    "",
  );
  return (
    OPERATING_ORDER.test(order) || (ACTION.test(order) && URGENCY.test(order))
  );
}

const DANGER = /^\W*danger(?!\p{L})/u;
/** Headings, in Hum's words, of a column that names assets. */
const NAMES_ASSETS =
  /^(?:name|(?:asset|equipment|item|machine)(?:s| name| title)?)$/;

/**
 * One file: a workbook's sheets in order, or a CSV's one table. A sheet that
 * isn't sent is null, so the sheets after it keep their ids.
 */
export interface ImportAiFile {
  sources: readonly (ImportTable | null)[];
}

/** Ids count from 1, by place: the first file's second sheet is `f1s2`. */
export const fileId = (file: number) => `f${file + 1}`;
export const sheetId = (file: number, sheet: number) =>
  `${fileId(file)}s${sheet + 1}`;
export const columnId = (sheet: string, column: number) =>
  `${sheet}c${column + 1}`;

/** The one heading that names a sheet's records, when it says they are assets. */
const NAMES_ONLY_ASSETS = /^(?:asset|equipment|machine)(?:s| name| title)?$/;
/** One that names some record. With two of them, one is a reference to another record. */
const NAMES_RECORDS =
  /^(?:name|title|full name|first name|last name|assets|items|machines|(?:asset|equipment|machine|item|part|meter|pm|work order|person|employee)(?: name| title)?)$/;
/** What Hum keeps for an asset and no other kind of record. */
const OF_ASSETS =
  /(?:^| )serial(?: no| number)?$|^(?:install date|installation date|installed on|date installed|commissioning date)$/;
const SAYS_KIND = /(?:^| )(?:kind|type)$/;
/** Listed words for records of no kind the AI may name. */
const OTHER_RECORDS = /^(?:meters?|pms?|work orders?)$/;

/** The fields of each kind of record an import fills, as `importFields` lists them. */
export type ImportAiVocabulary = Readonly<Record<string, readonly string[]>>;

/**
 * The kinds a person confirmed for a sheet, by its id (`f1s1`). None means the
 * sheet is left out. Hum checks the reply against them and never sends them.
 * They also say whether a sheet's names are assets'.
 */
export type ConfirmedKinds = Readonly<Record<string, readonly string[]>>;

interface ManualColumn {
  id: string;
  /** `unreadable`: its heading is blank or not on Hum's list, so none of it is sent. */
  why: "procedure" | "unreadable";
}

export interface ImportAiInput {
  /**
   * Flat, as the AI gateway takes it: one JSON string per column, the kinds of
   * record, their fields as `kind.field`, and the systems a file may come from.
   * Then Hum's own asset types, the listed equipment words Hum found in the
   * assets' names, and what a listed value may mean.
   */
  data: {
    columns: string[];
    kinds: string[];
    fields: string[];
    systems: string[];
    types: string[];
    words: string[];
    answers: string[];
  } & AiPayload;
  /**
   * What a reply may name, by position: the first file's second sheet is
   * `f1s2`, and that sheet's third column `f1s2c3`.
   */
  files: readonly string[];
  sheets: readonly string[];
  columns: readonly string[];
  /** The columns whose heading isn't on Hum's list, by id. Each is `manual`. Never sent. */
  masked: readonly string[];
  /** The fields each column sent may be proposed for, by its id. Never sent. */
  formal: Readonly<Record<string, readonly string[]>>;
  /** The values sent for each column, by its id. */
  values: Readonly<Record<string, readonly string[]>>;
  manual: readonly ManualColumn[];
}

/** What a listed word of a column means, if the column fills that field. */
export interface ImportAiValue {
  /** Its place in what was sent, as `f1s1c3v2`. */
  id: string;
  column: string;
  word: string;
  field: ImportValueField;
  to: string;
  reason: string;
}
/** An asset whose name has this word in it is of that starter type. */
export interface ImportAiType {
  word: string;
  type: string;
  reason: string;
}
/** The column of a sheet that shows what each asset is part of. */
export interface ImportAiParents {
  sheet: string;
  column: string;
  reason: string;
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
       * Hum kept words of the column's heading back, so it can never become
       * Hum is sure. Null for a sheet.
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
    | "several_fields"
    | "not_formal"
    | "competing";
}

/** A heading as the AI gets it, or `[masked]` when it isn't sent at all. */
export function projectHeading(source: string) {
  const header = closedHeading(source);
  return { header, masked: header === MASK };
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

/** `Vent-7 pump` is a name: a space comes before any digit after the order's word. */
function givesSafetyOrder(cell: string): boolean {
  return plain(cell)
    .toLowerCase()
    .split(CLAUSE)
    .some((clause) => /^[^\d\s]*\s/.test(SAFETY_ORDER.exec(clause)?.[1] ?? ""));
}

const wordCount = (text: string) => text.match(/[^\s_]+/g)?.length ?? 0;

/** One word of a short name or status, such as `Not started`, isn't enough to call it a rule. */
function givesCondition(cell: string): boolean {
  const text = plain(cell).toLowerCase().replaceAll("_", " ");
  return CONDITION.test(text) && wordCount(text) > 3;
}

/**
 * Whether free text says something, where a label only names a thing. It goes
 * by how a sentence is built, so it needs no list of hazards. The words it
 * knows are English; the full stop works in any language. A bare order of a
 * few words, such as `Remove power`, still reads as a label.
 */
function readsAsSentence(cell: string): boolean {
  return (
    CONDITION.test(plain(cell).replaceAll("_", " ").toLowerCase()) ||
    hasSentence(cell)
  );
}

/** The same without a lone condition word, which a name may hold: `After cooler`. */
function hasSentence(cell: string): boolean {
  const source = plain(cell).replaceAll("_", " ");
  const text = source.toLowerCase();
  const ended = source
    .split(/(?<=[.!?])\s+(?=\p{Lu})|[\r\n]+/u)
    .some(
      (part) =>
        /。|[.!?]["'”’)\]]*$/u.test(part.trim()) &&
        (part.includes("。") || wordCount(part) > 2),
    );
  return (
    ended ||
    STATEMENT.test(text) ||
    text.split(CLAUSE).some((clause) => NONE_OF.test(clause)) ||
    text.split(/[,\r\n]/).filter((clause) => ACTION.test(clause)).length > 1 ||
    [...source.matchAll(BEFORE_ARTICLE)].some(
      ([, word = ""]) => !JOINS_NAME.test(word),
    )
  );
}

function givesInstruction(cell: string): boolean {
  const text = plain(cell).toLowerCase();
  return (
    DANGER.test(text) ||
    text
      .split(CLAUSE)
      .some((clause) => ORDER.test(clause) || ordersOperation(clause)) ||
    hasSentence(cell)
  );
}

function hasStepPerRow(cells: readonly string[]): boolean {
  const filled = cells.filter((cell) => cell.trim() !== "");
  const steps = filled.filter((cell) => ACTION.test(plain(cell).toLowerCase()));
  return steps.length > 1 && steps.length * 2 >= filled.length;
}

/**
 * Whether a person maps this column because it holds, or may hold, steps or
 * safety text (Import rule 25). Free text has to read as a label to go to the
 * AI: when Hum can't tell, a person decides.
 */
export function isProcedureColumn(
  heading: string,
  cells: readonly string[],
): boolean {
  const { header } = projectHeading(heading);
  const sends = sendsOf(header);
  const known = sends && sends !== "heading";
  const freeText = sends === "text" && !/(?:^| )(?:name|title)$/.test(header);
  return (
    namesProcedure(heading) ||
    cells.some(
      (cell) =>
        holdsProcedure(cell) ||
        givesSafetyOrder(cell) ||
        givesCondition(cell) ||
        (freeText && readsAsSentence(cell)),
    ) ||
    ((!known || freeText) && hasStepPerRow(cells))
  );
}

/**
 * What today's rules make of one column: why a person maps it, or the fields
 * its cells allow a proposal for. What is sent, shown and audited all ask here.
 */
export function columnRule(heading: string, cells: readonly string[]) {
  const { header, masked } = projectHeading(heading);
  const sends = sendsOf(header);
  const manual: ManualColumn["why"] | null = isProcedureColumn(heading, cells)
    ? "procedure"
    : sends
      ? null
      : "unreadable";
  return {
    header,
    masked,
    sends,
    manual,
    formal: manual ? [] : formalFields(cells),
  };
}

/** Worked out once for a sheet as it was read. */
const held = new WeakMap<ImportTable, readonly boolean[]>();

/**
 * Whether each column of a sheet holds an instruction in any of its rows, by
 * its place. Hum proposes no value, asset type or hierarchy that uses such a
 * column (Import rule 25). It is stricter than `isProcedureColumn`: there a
 * column of names is still asked about, as a PM may be called `Replace filter`.
 */
export function heldColumns(table: ImportTable): readonly boolean[] {
  const known = held.get(table);
  if (known) return known;
  const found = table.headers.map((heading, at) => {
    const cells = table.rows.map((row) => row.cells[at] ?? "");
    return isProcedureColumn(heading, cells) || cells.some(givesInstruction);
  });
  held.set(table, found);
  return found;
}

/**
 * Whether a proposal that this column shows the hierarchy may be offered, by
 * the sheet alone. The screen and the audit also check the columns the person
 * gave to the assets' names, numbers, parents and locations.
 */
export function offersHierarchy(table: ImportTable, column: number): boolean {
  const heading = (at: number) =>
    projectHeading(table.headers[at] ?? "").header;
  return (
    sendsOf(heading(column)) !== undefined &&
    !heldColumns(table).some(
      (holds, at) => holds && (at === column || NAMES_ASSETS.test(heading(at))),
    ) &&
    // Before any column has a field, this finds every parent a mapping could.
    parentsShown(table, {
      kind: "asset",
      identify: null,
      columns: [],
      parents: { column },
    }).size > 0
  );
}

/**
 * The names of the assets a sheet lists, by the sheet alone, as nobody has
 * matched its columns yet. None when Hum can't tell that they are assets'
 * names, or when the column holds an instruction anywhere (Import rule 25).
 */
function assetNames(
  table: ImportTable,
  confirmed: readonly string[] | undefined,
): string[] {
  const headings = table.headers.map((h) => projectHeading(h).header);
  const naming = headings.flatMap((h, at) =>
    NAMES_RECORDS.test(h) ? [at] : [],
  );
  const [name = -1] = naming;
  const alone = confirmed?.length === 1 && confirmed[0] === "asset";
  if (
    naming.length !== 1 ||
    (confirmed?.length && !confirmed.includes("asset")) ||
    heldColumns(table)[name]
  )
    return [];
  const heading = headings[name] ?? "";
  if (
    !alone &&
    !NAMES_ONLY_ASSETS.test(heading) &&
    !(
      /^(?:name|item(?: name)?)$/.test(heading) &&
      headings.some((h) => OF_ASSETS.test(h))
    )
  )
    return [];
  // A column that tells kinds of record apart leaves only the rows of assets.
  const kinds = headings.flatMap((h, at) => (SAYS_KIND.test(h) ? [at] : []));
  const other = (cell: string) => {
    const kind = kindValue(cell)?.kind;
    return kind ? kind !== "asset" : OTHER_RECORDS.test(closedValue(cell));
  };
  const divided = kinds.filter((at) =>
    table.rows.some(({ cells }) => other(cells[at] ?? "")),
  );
  return table.rows
    .filter(({ cells }) =>
      divided.every((at) => kindValue(cells[at] ?? "")?.kind === "asset"),
    )
    .map(({ cells }) => cells[name] ?? "");
}

/**
 * The equipment words Hum finds in the names of the assets a sheet lists.
 * What is sent, shown and audited about asset types all ask here.
 */
export const sheetWords = (
  table: ImportTable,
  confirmed: readonly string[] | undefined,
): ReadonlySet<string> =>
  new Set(
    [...new Set(assetNames(table, confirmed))].flatMap(
      (name) => equipmentWord(name) ?? [],
    ),
  );

function choiceValues(cells: readonly string[]): string[] {
  const values = new Set<string>();
  for (const cell of cells) {
    const value = closedValue(cell);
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
 * Every text comes from the closed set in `import-ai-outputs.ts`, whatever a
 * file says. Spotting a procedure only decides that a person maps the column.
 * Anything else on a file or table, such as its name, is never read. Null when
 * one is malformed: nothing is sent and the import goes on by hand.
 */
export function importAiInput(
  files: readonly unknown[],
  vocabulary: ImportAiVocabulary,
  confirmed: ConfirmedKinds = {},
): ImportAiInput | null {
  if (!files.every(isFile)) return null;
  const named: string[] = [];
  const sheets: string[] = [];
  const columns: string[] = [];
  const masked: string[] = [];
  const formal: Record<string, string[]> = {};
  const values: Record<string, string[]> = {};
  const manual: ManualColumn[] = [];
  const packet: string[] = [];
  const found = new Set<string>();
  for (const [fileAt, { sources }] of files.entries()) {
    const sent = columns.length;
    const samples = sampleRows(sources);
    for (const [sheetAt, table] of sources.entries()) {
      if (!table) continue;
      const { headers, rows } = table;
      const sheet = sheetId(fileAt, sheetAt);
      const before = columns.length;
      for (const [at, source] of headers.entries()) {
        const id = columnId(sheet, at);
        const cells = rows.map((row) => row.cells[at] ?? "");
        const rule = columnRule(source, cells);
        const { header, sends } = rule;
        if (rule.masked) masked.push(id);
        if (rule.manual) {
          manual.push({ id, why: rule.manual });
          continue;
        }
        columns.push(id);
        formal[id] = rule.formal;
        if (sends === "values") values[id] = choiceValues(cells);
        packet.push(
          JSON.stringify({
            sheet,
            id,
            header,
            ...(sends === "values" && { values: values[id] }),
            ...(sends === "samples" && {
              samples: samples[sheetAt]?.map((row) =>
                closedSample(row.cells[at] ?? ""),
              ),
            }),
          }),
        );
      }
      if (columns.length > before) sheets.push(sheet);
      for (const word of sheetWords(table, confirmed[sheet])) found.add(word);
    }
    if (columns.length > sent) named.push(fileId(fileAt));
  }
  return {
    data: {
      columns: packet,
      ...closedVocabulary(vocabulary),
      systems: [...importSystems],
      types: [...starterTypes],
      // Always Hum's own spelling and order, never the file's.
      words: equipmentWords.filter((word) => found.has(word)),
      answers: [...valueAnswers],
    },
    files: named,
    sheets,
    columns,
    masked,
    formal,
    values,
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

/** A control character, or half of a character, which PostgreSQL can't keep either. */
const UNSAFE = /[\p{Cc}\p{Cs}]/u;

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
    reason.length > MAX_REASON_CHARS ||
    UNSAFE.test(reason)
  )
    return null;
  return { target, values, reason };
}

/**
 * Every sheet and column sent, once each, with the proposal a person may be
 * shown for it. The reply is untrusted: it can't name a column Hum kept back, a
 * word Hum didn't send, a field of another kind than its sheet's, one its
 * column's cells don't bear out, or its own certainty. A kind in `confirmed`
 * wins over the reply's. `systems` holds the system of each file it could tell,
 * and why. `values`, `types` and `parents` hold only answers Hum's own tables
 * allow; Hum applies them to the rows itself, which the AI never sees. Null when the reply isn't a list of at most one proposal per target.
 */
export function readImportAiReply(
  input: ImportAiInput,
  reply: unknown,
  confirmed: ConfirmedKinds = {},
): {
  decisions: ImportAiDecision[];
  systems: Record<string, ImportSystemHint>;
  values: ImportAiValue[];
  types: ImportAiType[];
  parents: ImportAiParents[];
  refused: RefusedImportAiProposal[];
} | null {
  const matched = [...input.sheets, ...input.columns];
  const cells = new Map(
    Object.entries(input.values).flatMap(([column, words]) =>
      words.flatMap((word, at) =>
        word === MASK
          ? []
          : [valueTarget(column, at)].map(
              (id) => [id, { id, column, word }] as const,
            ),
      ),
    ),
  );
  const trees = new Map(
    input.sheets.map((sheet) => [parentsTarget(sheet), sheet] as const),
  );
  const targets = [
    ...input.files,
    ...matched,
    ...cells.keys(),
    ...trees.keys(),
    ...input.data.words.map(wordTarget),
  ];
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
  const systemOf = (value = "") =>
    importSystems.find((system) => system === value);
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
    if (input.files.includes(target))
      return values.length === 1 && systemOf(values[0])
        ? null
        : "unknown_value";
    const cell = cells.get(target);
    if (cell) {
      const answers = values.map(readAnswer);
      if (!answers.every((a) => a && canMean(cell.word, a.field, a.to)))
        return "unknown_value";
      return new Set(answers.map((a) => a?.field)).size === answers.length
        ? null
        : "several_fields";
    }
    if (targetWord(target) !== null)
      return values.length === 1 && readTypeAnswer(values[0] ?? "")
        ? null
        : "unknown_value";
    const tree = trees.get(target);
    if (tree) {
      const [column = ""] = values;
      if (input.manual.some(({ id }) => id === column)) return "manual_only";
      if (
        values.length !== 1 ||
        !input.columns.includes(column) ||
        sheetOf(column) !== tree
      )
        return "unknown_value";
      const kinds = confirmed[tree] ?? accepted.get(tree)?.values ?? [];
      return kinds.includes("asset") ? null : "out_of_kind";
    }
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
    if (
      !values.every((field) =>
        kinds.some((kind) => field.startsWith(`${kind}.`)),
      )
    )
      return "out_of_kind";
    const named = new Set(values.map((field) => field.split(".")[0]));
    if (named.size !== values.length) return "several_fields";
    return isFormal(values, input.formal[target]) ? null : "not_formal";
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

  const systems: Record<string, ImportSystemHint> = {};
  for (const file of input.files) {
    const hint = accepted.get(file);
    const name = systemOf(hint?.values[0]);
    if (hint && name) systems[file] = { name, reason: hint.reason };
    accepted.delete(file);
  }

  const values: ImportAiValue[] = [];
  const types: ImportAiType[] = [];
  const parents: ImportAiParents[] = [];
  for (const { target, values: said, reason } of [...accepted.values()]) {
    const cell = cells.get(target);
    const word = targetWord(target);
    const sheet = trees.get(target);
    if (!cell && word === null && !sheet) continue;
    accepted.delete(target);
    for (const value of said) {
      const answer = cell && readAnswer(value);
      if (answer) values.push({ ...cell, ...answer, reason });
      const type = word === null ? null : readTypeAnswer(value);
      if (word !== null && type) types.push({ word, type, reason });
      if (sheet) parents.push({ sheet, column: value, reason });
    }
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
    systems,
    values,
    types,
    parents,
    decisions: matched.map((target) => {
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
