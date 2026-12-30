import assert from "node:assert/strict";
import { it } from "node:test";
import { STOP_SHAPES_HEADER } from "@hum/session";
import { monitorApi } from "../src/home/monitor-api.ts";
import { homeWidgetsApi } from "../src/home/widgets-api.ts";
import { customReportApi } from "../src/reports/custom-report-api.ts";
import { overviewApi } from "../src/reports/overview-api.ts";

const ID = "00000000-0000-4000-8000-00000000a601";

it("says it reads a stop with no work order wherever a report's stops come back (#1734)", async () => {
  const sent: [string, string | null][] = [];
  const at = [
    "https://hum.example.test",
    "token",
    ID,
    {
      fetch: async (url: string, init: RequestInit) => {
        sent.push([
          `${init.method} ${new URL(url).pathname.replaceAll(ID, "id")}`,
          new Headers(init.headers).get(STOP_SHAPES_HEADER),
        ]);
        return new Response(null, { status: 500 });
      },
    },
  ] as const;
  const ask = { from: 0, limit: 10 };
  const home = homeWidgetsApi(...at);
  const report = customReportApi(...at);
  const { runs } = overviewApi(...at);
  const source = { kind: "home", widgets: [ID] } as const;
  await home.start(ID, [ID]);
  await home.run(ID);
  await home.cancel(ID);
  await home.evidence(ID, ID, ask);
  await report.start({ id: ID, source });
  await report.run(ID);
  await report.cancel(ID);
  await report.evidence(ID, ID, ask);
  await runs.start({ id: ID, source });
  await runs.read(ID);
  await runs.cancel(ID);
  await monitorApi(...at).pin(ID, new AbortController().signal);
  const run = "/api/sites/id/report-runs";
  const three = [`POST ${run}`, `GET ${run}/id`, `POST ${run}/id/cancel`];
  const records = `GET ${run}/id/evidence`;
  assert.deepEqual(
    sent,
    [
      ...three,
      records,
      ...three,
      records,
      ...three,
      "GET /api/sites/id/monitor/pins/id",
    ].map((path) => [path, "no_work_order"]),
  );
});
