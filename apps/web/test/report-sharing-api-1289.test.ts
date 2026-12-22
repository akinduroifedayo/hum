import assert from "node:assert/strict";
import { it } from "node:test";
import type { ReportSharing } from "@hum/session";
import { createReportSharingApi } from "../src/report-sharing-api.ts";

const report = "20000000-0000-4000-8000-000000000002";
const person = "20000000-0000-4000-8000-000000000003";
const sharing: ReportSharing = {
  audiences: [
    {
      audience: { kind: "role", role: "Planner" },
      name: null,
      access: "viewer",
    },
  ],
  blocks: [{ person_id: person, name: "Sample Reader" }],
  readers: [],
};

function api(status: number, body: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const reports = createReportSharingApi(async (path, init) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(JSON.stringify(body), { status });
  });
  return { reports, calls };
}

it("reads and changes who a report is shared with", async () => {
  const { reports, calls } = api(200, sharing);
  const planners = { kind: "role", role: "Planner" } as const;
  for (const result of [
    await reports.read("s 1", report),
    await reports.share("s 1", report, planners, "viewer"),
    await reports.unshare("s 1", report, planners),
    await reports.block("s 1", report, person),
    await reports.unblock("s 1", report, person),
  ])
    assert.deepEqual(result, { ok: true, value: sharing });
  const at = `/api/sites/s%201/reports/${report}`;
  assert.deepEqual(
    calls.map(([method, path]) => [method, path]),
    [
      ["GET", `${at}/sharing`],
      ["PUT", `${at}/audiences`],
      ["PUT", `${at}/audiences`],
      ["PUT", `${at}/blocks/${person}`],
      ["DELETE", `${at}/blocks/${person}`],
    ],
  );
  assert.deepEqual(
    calls.slice(1, 3).map(([, , body]) => body),
    [
      { audience: planners, access: "viewer" },
      { audience: planners, access: null },
    ],
  );
});

it("passes on why a change was refused", async () => {
  for (const [status, error] of [
    [403, "access_refused"],
    [404, "not_found"],
    [409, "audience_not_here"],
  ] as const)
    assert.deepEqual(
      await api(status, { error }).reports.share(
        "s1",
        report,
        { kind: "site" },
        "viewer",
      ),
      { ok: false, error: { error } },
    );
});
