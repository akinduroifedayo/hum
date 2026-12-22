import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import type { ReportEvidencePage } from "@hum/session";
import { createSnapshotRecords } from "../src/reports/viewer/snapshot-records.ts";

const ask = { chart: "sample-chart", group: null };
const page: ReportEvidencePage = { source: "backlog", rows: [], next: null };

function setUp() {
  const server: { error: string | null } = { error: null };
  const asked: string[][] = [];
  const refused: string[] = [];
  const records = createSnapshotRecords({
    site: "sample-site",
    snapshot: "sample-snapshot",
    evidence: async (site, snapshot, chart) => {
      asked.push([site, snapshot, chart]);
      return server.error
        ? { ok: false, error: { error: server.error } }
        : { ok: true, value: page };
    },
    refused: (error) => refused.push(error),
  });
  return { records, server, asked, refused };
}

it("shows nothing of a snapshot's records once access ends", async () => {
  const { records, server, asked, refused } = setUp();
  let shown = 0;
  records.subscribe(() => {
    shown += records.current()?.pages.length ?? 0;
  });
  server.error = "not_found";
  await records.open(ask);
  assert.deepEqual(asked, [["sample-site", "sample-snapshot", "sample-chart"]]);
  assert.equal(shown, 0);
  assert.equal(records.current(), null);
  assert.deepEqual(refused, ["not_found"]);
});

it("offers another try when a snapshot's records can't be reached", async () => {
  const { records, server, refused } = setUp();
  server.error = "no_connection";
  await records.open(ask);
  assert.equal(records.current()?.problem, "offline");
  assert.deepEqual(records.current()?.pages, []);
  assert.deepEqual(refused, []);
  server.error = null;
  await records.more();
  assert.deepEqual(records.current()?.pages, [page]);
});

it("gives the snapshot page no other way to read records", () => {
  const source = readFileSync(
    new URL("../src/reports/viewer/ReportSnapshotPage.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    source,
    /createSnapshotRecords\(\{[\s\S]*?evidence: snapshots\.evidence/,
  );
  assert.doesNotMatch(source, /reportEvidencePage|createRecordsReader/);
});
