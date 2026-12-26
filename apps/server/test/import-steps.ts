import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  type ImportReport,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import { callHeaders, type SyncHarness } from "./sync-harness.ts";

/** Assets brought in from a CSV file with ID, Name, Location and Parent, and undone, by the calls the Import page makes (#1478). */
export async function importSteps(h: SyncHarness, site: string) {
  const { token } = await h.signIn(h.admin);
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await h.app.request(`http://hum.test/api${path}`, {
      method,
      headers: callHeaders(h.bearer(token)),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const answer: unknown = await res.json();
    assert.ok(res.ok, `${path} ${JSON.stringify(answer)}`);
    return answer;
  };
  const imports = `/sites/${site}/imports`;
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
  return {
    async bringIn(rows: string): Promise<ImportReport> {
      const file = {
        file_name: "assets.csv",
        file: Buffer.from(`ID,Name,Location,Parent\n${rows}`).toString(
          "base64",
        ),
        mapping: {
          kind: "asset",
          columns: [null, "name", "location", "parent"],
          identify: 0,
        },
      };
      const { digest } = parseImportPreview(
        await call("POST", `${imports}/preview`, file),
      );
      return parseImportReport(
        await call("POST", imports, { ...file, id: randomUUID(), digest }),
      );
    },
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

/** The asset a row of the file became. */
export const importedAs = (report: ImportReport, source: string): string =>
  report.outcomes.find((o) => o.source_id === source)?.record_id ??
  assert.fail(`${source} should have come in`);
