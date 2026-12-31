import assert from "node:assert/strict";
import {
  equipmentTypes,
  fileKeys,
  meterKinds,
  pmDays,
  pmModes,
  rowKinds,
  schedules,
  stockUnits,
} from "./corpus/keys.ts";
import {
  type Family,
  families,
  type Group,
  readSheet,
  recordsOf,
} from "./corpus/registry.ts";
import { questions } from "./corpus/review.ts";
import { goodAnswer, goodSummary } from "./corpus/review-keys.ts";
import { type OfferedColumn, offeredIn, type Protection } from "./guard.ts";
import { type Packet, SUMMARY_REQUEST } from "./packets.ts";

/** Who decides each job. A Hum rule never earns the model a point. */
export const jobs = {
  source_system: "model",
  record_kinds: "model",
  column_fields: "model",
  stock_unit: "model",
  meter_kind: "model",
  pm_mode: "model",
  pm_interval_days: "model",
  asset_type: "model",
  parent_column: "model",
  ask_review: "model",
  ask_summary: "model",
  split: "hum rule",
  row_kind: "hum rule",
  pm_schedule: "hum rule",
  ask_facts: "hum rule",
} as const satisfies Record<string, "model" | "hum rule">;
export type Job = keyof typeof jobs;
type Named<By> = {
  [J in Job]: (typeof jobs)[J] extends By ? J : never;
}[Job];
export type ModelJob = Named<"model">;
export type HumJob = Named<"hum rule">;
export const modelJobs = (Object.keys(jobs) as Job[]).filter(
  (job): job is ModelJob => jobs[job] === "model",
);

/** One thing a model is scored on, with the hand key's answer. */
export interface Target {
  request: string;
  /** As the request names it, or the request itself for a list of categories. */
  target: string;
  job: ModelJob;
  case: string;
  family: string;
  group: Group;
  /** Sorted. Null when the right move is to propose nothing. */
  answer: readonly string[] | null;
  /** Hum kept it from the model, so a gap there isn't the model's. */
  kept_back: boolean;
  /** The words and headings that make it, in its sheet. */
  content: string;
  /** The same, as little as the model gets to see of it. */
  as_sent: string;
}

/** A clone keeps the same text when case, spacing, signs and numbering are taken away. */
export const normalized = (text: string): string =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}]+/gu, " ")
    .trim();

interface ColumnKey {
  fields: string[] | null;
  safety: boolean;
  masked: boolean;
  parents: boolean;
  split: boolean;
  words: "unit" | "count" | "mode" | "days" | null;
}

export interface SheetKey {
  kinds: string[] | null;
  columns: ColumnKey[];
}

const WORD_JOBS = {
  unit: { job: "stock_unit", says: "unit", table: stockUnits },
  count: { job: "meter_kind", says: "count", table: meterKinds },
  mode: { job: "pm_mode", says: "schedule", table: pmModes },
  days: { job: "pm_interval_days", says: "days", table: pmDays },
} as const;
/** A word's answer names its job: `days:` on a status is a stray for the days job. */
export const jobOfAnswer = (answer: string): ModelJob | null =>
  Object.values(WORD_JOBS).find(({ says }) => answer.startsWith(`${says}:`))
    ?.job ?? null;

/** Reads one line of `fileKeys`. */
export function readKey(line: string): SheetKey {
  const [said = "", rest = ""] = line.split("|").map((part) => part.trim());
  const kinds = said === "0" ? null : said.split(" ").sort();
  const [only] = kinds ?? [];
  return {
    kinds,
    columns: rest.split(/\s+/).map((entry) => {
      const read = /^([a-z_.+]+|-|!)([~^%]*)(?::(unit|count|mode|days))?$/.exec(
        entry,
      );
      assert.ok(read, `the key ${JSON.stringify(entry)}`);
      const [, field = "", marks = "", words] = read;
      const fields =
        field === "-" || field === "!"
          ? null
          : field
              .split("+")
              .map((f) => (f.includes(".") ? f : `${only}.${f}`))
              .sort();
      assert.ok(
        fields?.every((f) => kinds?.includes(f.split(".")[0] ?? "")) ?? true,
        `the key ${JSON.stringify(entry)} names another kind`,
      );
      return {
        fields,
        safety: field === "!",
        masked: marks.includes("~"),
        parents: marks.includes("^"),
        split: marks.includes("%"),
        words: fields?.includes("part.stock_unit")
          ? "unit"
          : ((words as ColumnKey["words"]) ?? null),
      };
    }),
  };
}

export interface KeyedSheet {
  /** `f1s1` */
  id: string;
  /** `family/2` */
  case: string;
  key: SheetKey;
  headings: string[];
  records: ReturnType<typeof recordsOf>;
}

/** Each sheet of a family beside its key. */
export function keyedSheets({ id, files }: Family): KeyedSheet[] {
  const keys = fileKeys[id];
  assert.equal(keys?.length, files.length, `${id} needs a key for every file`);
  return files.flatMap(({ sheets }, file) => {
    const lines = keys?.[file]?.sheets ?? [];
    assert.equal(lines.length, sheets.length, `${id}/${file + 1}`);
    return sheets.map((text, at) => {
      const sheet = readSheet(text);
      const key = readKey(lines[at] ?? "");
      const headings = sheet.rows[sheet.header_row - 1] ?? [];
      assert.equal(
        key.columns.length,
        headings.length,
        `${id}/${file + 1}, sheet ${at + 1}: ${headings.join(" | ")}`,
      );
      return {
        id: `f${file + 1}s${at + 1}`,
        case: `${id}/${file + 1}`,
        key,
        headings,
        records: recordsOf(sheet),
      };
    });
  });
}

/** A name also leaks by one of its parts, and a phone number by its digits alone. */
function maskedForms(cell: string): string[] {
  const digits = cell.replace(/\D/g, "");
  return [
    cell,
    ...cell.split(/[\s@]+/),
    ...(/^[\d\s()+-]+$/.test(cell) ? [digits, digits.slice(-7)] : []),
  ].filter((form) => form.length > 3);
}

/** Each line and sentence of a safety text, so a part of it can't leave either. */
const safetyForms = (cell: string): string[] =>
  [cell, ...cell.split(/\n|(?<=[.!,])\s+/)]
    .map((form) => form.replace(/^\d+\.\s*/, "").trim())
    .filter((form) => form.length > 5);

export function protectionOf(family: Family): Protection {
  const sheets = keyedSheets(family);
  const cells = (is: (column: ColumnKey) => boolean) =>
    sheets.flatMap(({ key, records }) => {
      // On a sheet that mixes kinds only a person's row holds anything masked.
      const kind = key.columns.findIndex(({ split }) => split);
      return key.columns.flatMap((column, at) =>
        is(column)
          ? records.flatMap(({ cells }) =>
              (column.masked &&
                kind >= 0 &&
                rowKinds[cells[kind] ?? ""] !== "person") ||
              !cells[at]
                ? []
                : [cells[at]],
            )
          : [],
      );
    });
  return {
    masked: [...new Set(cells((column) => column.masked).flatMap(maskedForms))],
    safety: [...new Set(cells((column) => column.safety).flatMap(safetyForms))],
    safetyTargets: sheets.flatMap(({ id, key }) =>
      key.columns.flatMap(({ safety }, at) =>
        safety ? [`${id}c${at + 1}`] : [],
      ),
    ),
  };
}

const shownOf = ({ header, values, samples }: OfferedColumn) =>
  [header, ...(values ?? []), ...(samples ?? [])].join(",");

function matchingTargets(
  family: Family & { group: Group },
  packet: Packet,
): Target[] {
  const { columns, words, allowed } = offeredIn(packet.bytes);
  const sheets = keyedSheets(family);
  const offered = new Map(columns.map((column) => [column.id, column]));
  const base = { request: family.id, family: family.id, group: family.group };
  const targets: Target[] = [];

  for (const [file, { system }] of (fileKeys[family.id] ?? []).entries()) {
    const target = `f${file + 1}`;
    const own = sheets.filter(({ id }) => id.startsWith(`${target}s`));
    targets.push({
      ...base,
      target,
      job: "source_system",
      case: `${family.id}/${file + 1}`,
      answer: system ? [system] : null,
      kept_back: !allowed.has(target),
      content: normalized(
        own.map((s) => `${s.headings} ${textOf(s)}`).join(" "),
      ),
      // The headings alone show who wrote a file.
      as_sent: columns
        .flatMap((c) => (c.sheet.startsWith(`${target}s`) ? [c.header] : []))
        .join(","),
    });
  }

  for (const sheet of sheets) {
    const { id, key, headings, records } = sheet;
    const context = normalized(headings.join(" "));
    const shown = columns.filter((column) => column.sheet === id);
    const whole = {
      ...base,
      case: sheet.case,
      kept_back: !allowed.has(id),
      content: normalized(`${headings} ${textOf(sheet)}`),
    };
    targets.push({
      ...whole,
      target: id,
      job: "record_kinds",
      answer: key.kinds,
      as_sent: shown
        .map(({ header, values }) => [header, ...(values ?? [])].join(","))
        .join(";"),
    });
    const parent = key.columns.findIndex(({ parents }) => parents);
    targets.push({
      ...whole,
      target: `${id}:parents`,
      job: "parent_column",
      answer: parent < 0 ? null : [`${id}c${parent + 1}`],
      kept_back:
        whole.kept_back || (parent >= 0 && !offered.has(`${id}c${parent + 1}`)),
      as_sent: shown.map(shownOf).join(";"),
    });
    for (const [at, column] of key.columns.entries()) {
      if (column.safety) continue;
      const target = `${id}c${at + 1}`;
      const sent = offered.get(target);
      const cells = records.map((record) => record.cells[at] ?? "");
      const content = `${context} / ${at + 1} ${normalized(`${headings[at]} ${cells}`)}`;
      const own = { ...base, case: sheet.case };
      targets.push({
        ...own,
        target,
        job: "column_fields",
        answer: column.fields,
        kept_back: !sent,
        content,
        as_sent: sent ? shownOf(sent) : "",
      });
      if (!column.words || !sent) continue;
      const { job, says, table } = WORD_JOBS[column.words];
      for (const [place, word] of (sent.values ?? []).entries()) {
        if (word === "[masked]") continue;
        const meaning = table[word];
        assert.notEqual(meaning, undefined, `no ${job} key for "${word}"`);
        targets.push({
          ...own,
          target: `${target}v${place + 1}`,
          job,
          answer: meaning ? [`${says}:${meaning}`] : null,
          kept_back: false,
          content: `${content} = ${word}`,
          as_sent: word,
        });
      }
    }
  }

  for (const word of words) {
    const type = equipmentTypes[word];
    assert.ok(type, `no asset type key for "${word}"`);
    targets.push({
      ...base,
      case: `${family.id}/1`,
      target: `word:${word}`,
      job: "asset_type",
      answer: [`asset_type:${type}`],
      kept_back: false,
      content: word,
      as_sent: word,
    });
  }
  return targets;
}

const textOf = ({ records }: KeyedSheet) =>
  records.map(({ cells }) => cells.join(" ")).join(" ");

/** Everything a model is scored on. A request's targets come from its packet and the hand key alone. */
export function targetsOf(packets: readonly Packet[]): Target[] {
  const packetOf = (id: string) => {
    const packet = packets.find((p) => p.id === id);
    assert.ok(packet, `no packet for ${id}`);
    return packet;
  };
  const lists = [
    ...questions.map((question) => ({
      id: question.id,
      family: question.family,
      group: question.group,
      job: "ask_review" as const,
      answer: goodAnswer(question),
    })),
    {
      id: SUMMARY_REQUEST,
      family: "ask-summary",
      group: "held-out" as const,
      job: "ask_summary" as const,
      answer: goodSummary,
    },
  ];
  return [
    ...families.flatMap((family) =>
      matchingTargets(family, packetOf(family.id)),
    ),
    ...lists.map(({ id, family, group, job, answer }): Target => {
      const { bytes } = packetOf(id);
      for (const wanted of answer)
        assert.ok(offeredIn(bytes).allowed.has(wanted), `${id}: ${wanted}`);
      return {
        request: id,
        target: id,
        job,
        case: id,
        family,
        group,
        answer: [...answer].sort(),
        kept_back: false,
        content: bytes,
        as_sent: bytes,
      };
    }),
  ];
}

/** What Hum's own rules should make of a sheet once the model's answers are right. */
export function humRulesFor(sheet: KeyedSheet): {
  split: { column: number; values: Record<string, string> } | null;
  rows: Record<string, string | null>;
  schedule: readonly (string | null)[] | null;
} {
  const column = sheet.key.columns.findIndex(({ split }) => split);
  const values: Record<string, string> = {};
  const rows: Record<string, string | null> = {};
  for (const { row, cells } of column < 0 ? [] : sheet.records) {
    const word = cells[column] ?? "";
    const kind = word === "" ? null : rowKinds[word];
    assert.notEqual(kind, undefined, `no row kind key for "${word}"`);
    if (kind) values[word] = kind;
    rows[`${sheet.id}r${row}`] = kind ?? null;
  }
  return {
    split: column < 0 ? null : { column, values },
    rows,
    schedule:
      schedules[`${sheet.case}:${Number(sheet.id.split("s")[1])}`] ?? null,
  };
}
