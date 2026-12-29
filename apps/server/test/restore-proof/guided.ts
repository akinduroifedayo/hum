import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  type ImportReport,
  parseImportPreview,
  parseImportReport,
} from "@hum/session";
import type pg from "pg";
import { createApp } from "../../src/app.ts";
import { EXPORT_RECORDS } from "../../src/full-export-records.ts";
import { takingSuggestions } from "../import-answers.ts";
import { type HarnessAi, services } from "../sync-harness.ts";
import { Answer } from "./answer.ts";

// The guided import over its routes, for the kinds of record that come with
// #1484, #1486, #1489 and #1495 (#1507). Kinds and fields are plain words here,
// so the proof also builds on a Hum that has only some of them.

/**
 * What this Hum's own export says it holds. A Hum without the import has none
 * to seed; one with it fails the plant's coverage check until the seed runs.
 */
export const HAS_UPKEEP = "import_proposal_set" in EXPORT_RECORDS;
export const HAS_OLD_WORK = "work_order_import" in EXPORT_RECORDS;

export interface Mapped {
  kind: string;
  columns: (string | null)[];
  identify: number | null;
  [more: string]: unknown;
}

const quote = (cell: string) => `"${cell.replaceAll('"', '""')}"`;

/** Rows as a CSV file, every cell quoted so its bytes stay as they are. */
export const sheet = (file_name: string, rows: readonly string[][]) => ({
  file_name,
  file: Buffer.from(
    `${rows.map((row) => row.map(quote).join(",")).join("\r\n")}\r\n`,
  ).toString("base64"),
});
type Sheet = ReturnType<typeof sheet>;

export const mapped = (file: Sheet, mappings: Mapped[], more: object = {}) => ({
  ...file,
  sources: [{ sheet: null, header_row: 1, mappings, ...more }],
});
type File = ReturnType<typeof mapped>;

/** A site's routes as one signed-in person, on any install. */
export function guided(
  pool: pg.Pool,
  token: string,
  site: string,
  ai?: HarnessAi,
) {
  const api = services(pool, undefined, undefined, undefined, ai);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: api,
  });
  async function ask(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const raw = body instanceof Uint8Array;
    const res = await app.request(`http://hum.test${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": raw ? "application/octet-stream" : "application/json",
        ...headers,
      },
      ...(body !== undefined && { body: raw ? body : JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as unknown };
  }
  async function call(...sent: Parameters<typeof ask>) {
    const [method, path] = sent;
    const answer = await ask(...sent);
    assert.ok(
      answer.status < 300,
      `${method} ${path}: ${answer.status} ${JSON.stringify(answer.body)}`,
    );
    return new Answer(answer.body, `${method} ${path}`);
  }
  /** A file's own bytes, as Hum hands them over. */
  async function open(path: string) {
    const res = await app.request(`http://hum.test${path}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200, path);
    return Buffer.from(await res.arrayBuffer());
  }
  const root = `/api/sites/${site}/imports`;
  const answers = takingSuggestions((body) =>
    ask("POST", `${root}/preview`, body),
  );
  return {
    ask,
    call,
    open,
    /** Imports the files as their own preview says. */
    async load(files: File[], more: object = {}): Promise<ImportReport> {
      const seen = await answers.preview({ files });
      assert.equal(seen.status, 200, JSON.stringify(seen.body));
      const { digest } = parseImportPreview(seen.body);
      const made = await call("POST", root, {
        ...answers.sent({ files }),
        ...more,
        id: randomUUID(),
        digest,
      });
      return parseImportReport(made.value);
    },
    undoPlan: (id: string) => call("GET", `${root}/${id}/undo`),
    async undo(id: string): Promise<ImportReport> {
      const plan = await call("GET", `${root}/${id}/undo`);
      assert.equal(plan.get("state").value, "ready", JSON.stringify(plan));
      const done = await call("POST", `${root}/${id}/undo`, {
        digest: plan.get("digest").text(),
      });
      return parseImportReport(done.value);
    },
  };
}
export type Guided = ReturnType<typeof guided>;

/** Each outcome as its kind, its old number or name, and what came of it. */
export const told = ({ outcomes }: ImportReport): string[] =>
  outcomes.map(
    ({ kind, source_id, name, result }) =>
      `${kind} ${source_id ?? name} ${result}`,
  );

/** The record Hum made for an old number. */
export function madeFor({ outcomes }: ImportReport, source: string): string {
  const id = outcomes.find((o) => o.source_id === source)?.record_id;
  assert.ok(id, `${source} did not come in`);
  return id;
}
