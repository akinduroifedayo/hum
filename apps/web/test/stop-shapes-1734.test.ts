import assert from "node:assert/strict";
import { it } from "node:test";
import { STOP_SHAPES_HEADER } from "@hum/session";
import { createMonitorApi } from "../src/monitor-api.ts";
import { createReportBuilderApi } from "../src/report-builder-api.ts";
import { createReportSnapshotsApi } from "../src/report-snapshots-api.ts";

const ID = "00000000-0000-4000-8000-00000000a601";

it("says it reads a stop with no work order wherever a report's stops come back (#1734)", async () => {
  const sent: [string, string | null][] = [];
  const net: typeof fetch = async (input, init) => {
    sent.push([
      `${init?.method} ${new URL(String(input), "https://hum.invalid").pathname.replaceAll(ID, "id")}`,
      new Headers(init?.headers).get(STOP_SHAPES_HEADER),
    ]);
    return new Response(null, { status: 500 });
  };
  const ask = { from: 0, limit: 10 };
  const reports = createReportBuilderApi(net);
  await reports.start(ID, ID, { kind: "home", widgets: [ID] });
  await reports.run(ID, ID);
  await reports.opened(ID, ID);
  await reports.cancel(ID, ID);
  await reports.evidence(ID, ID, ID, ask);
  const snapshots = createReportSnapshotsApi(net);
  await snapshots.capture(ID, ID, { name: "Kept", run_id: ID });
  await snapshots.open(ID, ID);
  await snapshots.evidence(ID, ID, ID, ask);
  await createMonitorApi(ID, net).pin(ID, new AbortController().signal);
  const at = "/api/sites/id";
  assert.deepEqual(
    sent,
    [
      `POST ${at}/report-runs`,
      `GET ${at}/report-runs/id`,
      `GET ${at}/report-runs/id/opened`,
      `POST ${at}/report-runs/id/cancel`,
      `GET ${at}/report-runs/id/evidence`,
      `PUT ${at}/report-snapshots/id`,
      `GET ${at}/report-snapshots/id`,
      `GET ${at}/report-snapshots/id/evidence`,
      `GET ${at}/monitor/pins/id`,
    ].map((path) => [path, "no_work_order"]),
  );
});
