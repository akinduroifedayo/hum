import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  type ImportReport,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import { takingSuggestions } from "./import-answers.ts";
import { callHeaders, type SyncHarness } from "./sync-harness.ts";

const FILES = {
  asset: {
    head: "ID,Name,Location,Parent",
    columns: [null, "name", "location", "parent"],
  },
  location: { head: "ID,Name,Parent", columns: [null, "name", "parent"] },
};

type Kind = keyof typeof FILES;

/** Assets or locations brought in from a CSV file, and undone, by the calls the Import page makes (#1478). */
export async function importSteps(h: SyncHarness, site: string) {
  const { token } = await h.signIn(h.admin);
  const ask = async (method: string, path: string, body?: unknown) => {
    const res = await h.app.request(`http://hum.test/api${path}`, {
      method,
      headers: callHeaders(h.bearer(token)),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const answer: unknown = await res.json();
    return { status: res.status, body: answer };
  };
  const call = async (method: string, path: string, body?: unknown) => {
    const { status, body: answer } = await ask(method, path, body);
    assert.ok(status < 300, `${path} ${JSON.stringify(answer)}`);
    return answer;
  };
  const imports = `/sites/${site}/imports`;
  const { preview, sent } = takingSuggestions((body) =>
    ask("POST", `${imports}/preview`, body),
  );
  /** Looks at what an undo would do, and hands back the call that does it. */
  const readyToUndo = async ({ id }: ImportReport) => {
    const undo = parseImportUndo(await call("GET", `${imports}/${id}/undo`));
    if (undo.state !== "ready") assert.fail(JSON.stringify(undo));
    const { digest } = undo;
    return async () =>
      parseImportReport(
        await call("POST", `${imports}/${id}/undo`, { digest }),
      );
  };
  const fileOf = (kind: Kind, rows: string) => {
    const { head, columns } = FILES[kind];
    return {
      file_name: `${kind}s.csv`,
      file: Buffer.from(`${head}\n${rows}`).toString("base64"),
      mapping: { kind, columns, identify: 0 },
    };
  };
  const send = async (body: Record<string, unknown>): Promise<ImportReport> => {
    const seen = await preview(body);
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    const { digest } = parseImportPreview(seen.body);
    return parseImportReport(
      await call("POST", imports, { ...sent(body), id: randomUUID(), digest }),
    );
  };
  return {
    bringIn: (rows: string, kind: Kind = "asset") => send(fileOf(kind, rows)),
    /** One import of both files, so an undo can keep a location: a Retired asset of the same import is in it. */
    bringInBoth: (rows: Record<Kind, string>) =>
      send({
        files: (["location", "asset"] as const).map((kind) => {
          const { mapping, ...file } = fileOf(kind, rows[kind]);
          return {
            ...file,
            sources: [{ sheet: null, header_row: 1, mappings: [mapping] }],
          };
        }),
      }),
    retire: (asset: string) =>
      call("POST", `/assets/${asset}/retire`, {
        reason: "Scrapped",
        children: "move_up",
        child_ids: [],
      }),
    readyToUndo,
    undo: async (batch: ImportReport) => (await readyToUndo(batch))(),
  };
}

/** The record a row of the file became. */
export const importedAs = (report: ImportReport, source: string): string =>
  report.outcomes.find((o) => o.source_id === source)?.record_id ??
  assert.fail(`${source} should have come in`);
