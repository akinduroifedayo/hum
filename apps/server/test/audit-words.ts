import assert from "node:assert/strict";
import type { AuditEntryView } from "@hum/session";

/** What a stored value looks like when an entry prints it as stored (#238, #255). */
const STORED = [
  {
    kind: "an id",
    re: /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  },
  { kind: "an ISO time", re: /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/ },
  { kind: "a snake_case word", re: /\b[a-z0-9]+_[a-z0-9_]+\b/ },
  { kind: "true or false", re: /^(true|false)$/ },
];

/**
 * Fails on any Was or Now that looks stored. `literals` are a field and a
 * value a test typed on purpose as a record's text, kept as entered.
 */
export function assertWordsOnly(
  rows: Iterable<{ where: string; field: string; value: string | null }>,
  literals: readonly (readonly [field: string, value: string])[] = [],
): void {
  const problems: string[] = [];
  for (const { where, field, value } of rows) {
    if (value === null) continue;
    if (literals.some(([f, v]) => f === field && v === value)) continue;
    for (const { kind, re } of STORED)
      if (re.test(value))
        problems.push(
          `${where} · ${field}: ${JSON.stringify(value)} is ${kind}`,
        );
  }
  assert.deepEqual(problems, []);
}

export function* entryValues(entries: readonly AuditEntryView[]) {
  for (const e of entries)
    for (const f of e.fields)
      for (const value of [f.before, f.after])
        yield { where: `${e.table} ${e.action}`, field: f.name, value };
}

/** Each Was and Now cell of an audit CSV export. */
export function* csvValues(csv: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const text = csv.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (c !== "\r") cell += c;
  }
  const [header = [], ...lines] = rows;
  const [change, field, was, now] = ["Change", "Field", "Was", "Now"].map(
    (name) => header.indexOf(name),
  ) as [number, number, number, number];
  for (const line of lines)
    for (const value of [line[was], line[now]])
      yield {
        where: `CSV ${line[change]}`,
        field: line[field] ?? "",
        value: value || null,
      };
}
