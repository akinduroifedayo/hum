import assert from "node:assert/strict";
import { it } from "node:test";
import { createReportOwnershipApi } from "../src/report-ownership-api.ts";

const report = "20000000-0000-4000-8000-000000000002";
const person = "20000000-0000-4000-8000-000000000003";
const owner = { person_id: person, name: "Sample Heir" };

function api(status: number, body: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const ownership = createReportOwnershipApi(async (path, init) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(JSON.stringify(body), { status });
  });
  return { ownership, calls };
}

it("lists reports without an owner and transfers one", async () => {
  const waiting = { report_id: report, name: "Backlog by line", owner };
  const listed = api(200, { reports: [waiting] });
  assert.deepEqual(await listed.ownership.awaiting("s 1"), {
    ok: true,
    value: [waiting],
  });
  const settled = { report_id: report, owner };
  const moved = api(200, settled);
  assert.deepEqual(await moved.ownership.transfer("s 1", report, person), {
    ok: true,
    value: settled,
  });
  const at = "/api/sites/s%201/report-transfers";
  assert.deepEqual(
    [...listed.calls, ...moved.calls],
    [
      ["GET", at, null],
      ["PUT", `${at}/${report}`, { person_id: person }],
    ],
  );
});

it("searches activity by every filter given", async () => {
  const page = { entries: [], next: null };
  const { ownership, calls } = api(200, page);
  assert.deepEqual(await ownership.activity("s1"), { ok: true, value: page });
  await ownership.activity("s1", {
    report,
    events: ["blocked", "transferred"],
    from: "2026-12-01",
    cursor: "7",
  });
  const at = "/api/sites/s1/report-activity";
  assert.deepEqual(
    calls.map(([, path]) => path),
    [
      at,
      `${at}?report=${report}&from=2026-12-01&cursor=7&event=blocked%2Ctransferred`,
    ],
  );
});

it("passes on why a transfer was refused", async () => {
  for (const error of ["owner_active", "person_blocked", "name_taken"])
    assert.deepEqual(
      await api(409, { error }).ownership.transfer("s1", report, person),
      { ok: false, error: { error } },
    );
});
