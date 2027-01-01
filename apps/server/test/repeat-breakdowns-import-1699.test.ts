import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type ImportField,
  parseImportPreview,
  parseImportReport,
} from "@hum/session";
import type { RepeatBreakdowns } from "../src/repeat-breakdowns.ts";
import { takingSuggestions } from "./import-answers.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// What an import leaves for the repeat breakdowns read (#1699), through the
// guided import's own routes. Invented sample: Pump P-204 and its old jobs.

type Sent = Record<string, unknown>;
let h: SyncHarness;
let site = "";
let pump = "";
let casing = "";
let who: Record<string, string> = {};

before(async () => {
  h = await startSyncHarness();
  const person = await h.person("Sample Importer");
  site = (
    await h.createSite("Lakeside Plant", [person], ["Admin", "Supervisor"])
  ).id;
  await withActor(h.pool, h.admin, async (tx) => {
    const location_id = (
      await createRecord(tx, "location", { site_id: site, name: "Line 3" })
    ).id;
    const asset = async (name: string, parent_id: string | null = null) =>
      (
        await createRecord(tx, "asset", {
          site_id: site,
          name,
          location_id,
          parent_id,
        })
      ).id;
    pump = await asset("Pump P-204");
    casing = await asset("Pump casing", pump);
  });
  who = h.bearer((await h.signIn(person)).token);
});
after(() => h.close());

async function call(method: string, path: string, body?: Sent) {
  const res = await h.app.request(`http://hum.test/api${path}`, {
    method,
    headers: { "content-type": "application/json", ...who },
    ...(body && { body: JSON.stringify(body) }),
  });
  // biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
  return { status: res.status, body: (await res.json()) as any };
}
async function done(method: string, path: string, body?: Sent) {
  const res = await call(method, path, body);
  assert.ok(res.status < 300, `${path}: ${JSON.stringify(res)}`);
  return res.body;
}

it("an import brings a machine and words, and a coded problem only once someone records it in Hum", async () => {
  const columns: [string, ImportField | null][] = [
    ["ID", null],
    ["Title", "name"],
    ["Asset", "asset"],
    ["Status", "status"],
    ["Type", "work_type"],
    ["Raised", "created_on"],
    ["Problem", "problem"],
    ["Cause", "cause"],
    ["Priority", "priority"],
  ];
  const csv = [
    columns.map(([head]) => head).join(","),
    "W1,Dated leak,Pump P-204,Done,Fault,2026-08-07,Leaking,Worn seal,Routine",
    "W2,Dated twin,Pump P-204,Done,Fault,2026-08-07,Leaking,Worn seal,Routine",
    "W3,Undated leak,Pump P-204,Done,Fault,,Leaking,Worn seal,Routine",
  ].join("\n");
  const send = {
    files: [
      {
        file_name: "orders.csv",
        file: Buffer.from(csv).toString("base64"),
        sources: [
          {
            sheet: null,
            header_row: 1,
            people: { confirmed: true, merges: [] },
            mappings: [
              {
                kind: "work_order",
                identify: 0,
                columns: columns.map(([, field]) => field),
                rules: [
                  { column: 3, matches: [{ from: "Done", to: "closed" }] },
                  { column: 4, matches: [{ from: "Fault", to: "breakdown" }] },
                  { column: 8, matches: [{ from: "Routine", to: "normal" }] },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  const imports = `/sites/${site}/imports`;
  const answers = takingSuggestions((body) =>
    call("POST", `${imports}/preview`, body),
  );
  const seen = await answers.preview(send);
  assert.equal(seen.status, 200, JSON.stringify(seen.body));
  const report = parseImportReport(
    await done("POST", imports, {
      ...answers.sent(send),
      id: randomUUID(),
      digest: parseImportPreview(seen.body).digest,
    }),
  );
  const idOf = (name: string) => {
    const id = report.outcomes.find((o) => o.name === name)?.record_id;
    assert.ok(id, JSON.stringify(report.outcomes));
    return id;
  };
  const dated = idOf("Dated leak");
  const twin = idOf("Dated twin");
  const undated = idOf("Undated leak");

  const { rows } = await h.pool.query(
    `SELECT w.id, w.work_type, w.status, w.asset_id, i.created_on::text, i.history -> 0 ->> 'problem' AS said, c.id AS closeout
     FROM work_order w JOIN work_order_import i ON i.work_order_id = w.id
     LEFT JOIN work_order_closeout c ON c.id = w.id
     WHERE w.site_id = $1 ORDER BY w.code`,
    [site],
  );
  const stored = {
    work_type: "breakdown",
    status: "closed",
    asset_id: pump,
    said: "Leaking",
    closeout: null,
  };
  assert.deepEqual(rows, [
    { ...stored, id: dated, created_on: "2026-08-07" },
    { ...stored, id: twin, created_on: "2026-08-07" },
    { ...stored, id: undated, created_on: null },
  ]);
  const read = (): Promise<RepeatBreakdowns> =>
    done(
      "GET",
      `/sites/${site}/repeat-breakdowns?from=2026-08-01&to=2026-08-31`,
    );
  const before = await read();
  assert.deepEqual(before.totals, { breakdowns: 2, repeats: 0 });
  assert.equal(before.history.undated, 1);

  // A closed one can be reopened and given a close-out, still on its old day.
  const component = { kind: "asset", asset_id: casing, text: "Pump casing" };
  for (const id of [dated, twin, undated]) {
    await done("POST", `/work-orders/${id}/reopen`, {
      from: "closed",
      reason: "Leaks again",
    });
    await done("PATCH", `/work-orders/${id}/close-out`, {
      problem: { key: "leaking", text: "" },
      component,
    });
  }
  const recorded = await h.pool.query(
    `SELECT DISTINCT problem ->> 'key' AS problem, component FROM work_order_closeout WHERE site_id = $1`,
    [site],
  );
  assert.deepEqual(recorded.rows, [{ problem: "leaking", component }]);
  // Both are from one day with no time, so neither repeats the other.
  const now = await read();
  assert.deepEqual(now.totals, { breakdowns: 2, repeats: 0 });
  assert.equal(now.history.undated, 1);
  assert.equal(now.history.complete, false);
});
