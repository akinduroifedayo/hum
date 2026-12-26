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
/** Headings whose cells hold a title or prose, one record a row. */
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

interface ImportAiTable {
  headers: readonly string[];
  rows: readonly { cells: readonly string[] }[];
}

/** A column a person maps with no AI proposal. */
interface ManualColumn {
  id: string;
  /** `unreadable`: no word of its heading may be sent. */
  why: "procedure" | "unreadable";
}

export interface ImportAiInput {
  /** Flat, as the AI gateway takes it: one JSON string per column. */
  data: { columns: string[] } & AiPayload;
  /** What a reply may name: files `f1` and columns `f1c1`, by position. */
  files: readonly string[];
  columns: readonly string[];
  manual: readonly ManualColumn[];
}

interface ImportAiProposal {
  target: string;
  /** Record kinds for a file, fields for a column. A mixed file has several. */
  values: string[];
  reason: string;
}

interface RefusedImportAiProposal {
  index: number;
  why:
    | "malformed"
    | "unknown_target"
    | "manual_only"
    | "duplicate_target"
    | "unknown_value"
    | "procedure";
}

/** Without accents, invisible characters or full-width forms. */
function plain(text: string): string {
  return text.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "");
}

/** The text's safe words, with every other run of words and digits masked. */
function safeWords(text: string): string {
  const source = plain(text).trim();
  if (source.length > MAX_TEXT_CHARS || source.includes("@")) return MASK;
  const words = (
    source.replaceAll("#", " number ").match(/[\p{L}\p{N}]+/gu) ?? []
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

/** At least two rows, and half of those filled in, each start with an action. */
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

function isTable(value: unknown): value is ImportAiTable {
  return (
    isObject(value) &&
    isStrings(value.headers) &&
    Array.isArray(value.rows) &&
    value.rows.every((row) => isObject(row) && isStrings(row.cells))
  );
}

/**
 * All that may leave Hum about an import's files (Import rules 24 and 25).
 * Hum decides from an exact list of headings which columns send masked values
 * or shapes; every other column sends its masked heading alone. Anything else
 * on a table, such as its file name, is never read. Null when a table is
 * malformed: nothing is sent and the import goes on by hand.
 */
export function importAiInput(
  tables: readonly unknown[],
): ImportAiInput | null {
  if (!tables.every(isTable)) return null;
  const files: string[] = [];
  const columns: string[] = [];
  const manual: ManualColumn[] = [];
  const packet: string[] = [];
  for (const [fileAt, { headers, rows }] of tables.entries()) {
    const file = `f${fileAt + 1}`;
    const sampled = rows
      .filter(({ cells }) => cells.some((cell) => cell.trim() !== ""))
      .slice(0, SAMPLE_ROWS);
    for (const [at, source] of headers.entries()) {
      const id = `${file}c${at + 1}`;
      const header = safeWords(source);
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
      packet.push(
        JSON.stringify({
          file,
          id,
          header,
          ...(CHOICE.test(header) && { values: choiceValues(cells) }),
          ...(SHAPED.test(header) && {
            samples: sampled.map((row) => shape(row.cells[at] ?? "")),
          }),
        }),
      );
    }
    if (columns.some((id) => id.startsWith(`${file}c`))) files.push(file);
  }
  return { data: { columns: packet }, files, columns, manual };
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
 * The proposals in a provider's reply that a person may be shown. The reply
 * is untrusted: it can't name a column Hum kept back, a field outside
 * `allowed`, a procedure field even when `allowed` lists it, or its own
 * certainty. Null when the reply isn't a list of proposals.
 */
export function readImportAiReply(
  input: Pick<ImportAiInput, "files" | "columns" | "manual">,
  reply: unknown,
  allowed: { kinds: readonly string[]; fields: readonly string[] },
): {
  proposals: ImportAiProposal[];
  refused: RefusedImportAiProposal[];
} | null {
  if (
    !isObject(reply) ||
    Object.keys(reply).join() !== "proposals" ||
    !Array.isArray(reply.proposals)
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
  const problem = (
    proposal: ImportAiProposal | null,
  ): RefusedImportAiProposal["why"] | null => {
    if (!proposal) return "malformed";
    const { target, values, reason } = proposal;
    if (input.manual.some(({ id }) => id === target)) return "manual_only";
    const isFile = input.files.includes(target);
    if (!isFile && !input.columns.includes(target)) return "unknown_target";
    if (repeated.has(target)) return "duplicate_target";
    if (values.some(namesProcedure) || holdsProcedure(reason))
      return "procedure";
    const known = isFile ? allowed.kinds : allowed.fields;
    return values.every((value) => known.includes(value))
      ? null
      : "unknown_value";
  };
  const proposals: ImportAiProposal[] = [];
  const refused: RefusedImportAiProposal[] = [];
  for (const [index, proposal] of read.entries()) {
    const why = problem(proposal);
    if (why) refused.push({ index, why });
    else if (proposal) proposals.push(proposal);
  }
  return { proposals, refused };
}
