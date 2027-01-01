import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import { PASSWORD } from "./sync-harness.ts";
import { type Plant, startPlant } from "./temporary-fixes-harness.ts";

// Rechecks (#1703) and temporary fixes (#1726) are for staff: a contractor on
// that very work, and a Requester, download neither, nor the finding's answer.

const STAFF_ONLY = [
  "checklist_finding_response",
  "checklist_finding_recheck",
  "temporary_fix_record",
];

let p: Plant;
let order: string;
before(async () => {
  p = await startPlant();
  ({ order } = await p.linked());
  await p.member("Rosa", ["Requester"]);

  // An abnormal reading on the same work, linked to a repair and read again.
  const inspection = `/api/work-orders/${order}`;
  await p.api("Paul", "POST", `${inspection}/checklist/steps`, {
    section: "",
    kind: "reading",
    title: "Discharge pressure",
    required: true,
    reading_min: 2,
    reading_max: 6,
    reading_unit: "bar",
  });
  const { steps } = await p.api("Dana", "GET", `${inspection}/checklist`);
  const result = randomUUID();
  await p.api("Dana", "POST", `${inspection}/checklist/results`, {
    id: result,
    step_id: steps[0].id,
    reading: 7.4,
  });
  await p.api("Dana", "POST", `${inspection}/checklist/sign-off`, {
    id: randomUUID(),
  });
  const finding = `${inspection}/checklist/findings/${result}`;
  await p.api("Dana", "POST", `${finding}/rechecks`, {
    id: randomUUID(),
    kind: "reading",
    reading: 6.8,
  });
  await p.api("Paul", "POST", `${finding}/responses`, {
    id: randomUUID(),
    kind: "link",
    linked_work_order_id: await p.job("Luis", "Reseat relief valve"),
  });

  const invited = await p.api("Paul", "POST", `/api/sites/${p.site}/guests`, {
    name: "Kai",
    email: "kai@northside.example",
    ends_on: "2099-12-31",
  });
  const joined = await p.h.app.request(`/api/links/${invited.link.token}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      password: PASSWORD,
      client: "phone",
      device_id: randomUUID(),
    }),
  });
  assert.equal(joined.status, 200);
  p.people.set("Kai", {
    id: invited.guest.id,
    token: ((await joined.json()) as { token: string }).token,
  });
  await withActor(p.h.appPool, p.h.admin, (tx) =>
    updateRecord(tx, "work_order", order, {
      assignee_ids: JSON.stringify([invited.guest.id]),
    }),
  );
});
after(() => p?.h.close());

/** How many rows of each table a first download sends. */
async function pulled(who: string) {
  const rows: { table: string; row: { id: string } }[] = [];
  let cursors = {};
  for (let more = true; more; ) {
    const { pages } = await p.api(who, "POST", "/api/sync/pull", { cursors });
    const page = pages.find((x: { site_id: string }) => x.site_id === p.site);
    assert.ok(page);
    rows.push(...page.rows);
    cursors = { [p.site]: page.cursor };
    more = page.more;
  }
  return rows;
}

for (const [who, role, counts] of [
  ["Ada", "an Admin", [1, 1, 2]],
  ["Priya", "a Supervisor", [1, 1, 2]],
  ["Paul", "a Planner", [1, 1, 2]],
  ["Dana", "a Technician", [1, 1, 2]],
  ["Vera", "a Viewer", [1, 1, 2]],
  ["Rosa", "a Requester", [0, 0, 0]],
  ["Kai", "a contractor guest on that work", [0, 0, 0]],
] as const)
  it(`sends ${role} ${counts[0] ? "every" : "no"} answer, recheck and temporary fix`, async () => {
    const rows = await pulled(who);
    assert.deepEqual(
      STAFF_ONLY.map((table) => rows.filter((r) => r.table === table).length),
      counts,
    );
    if (who === "Kai")
      assert.ok(
        rows.some((r) => r.table === "work_order" && r.row.id === order),
        "the guest does hold the work itself",
      );
    assert.equal(JSON.stringify(rows).includes("no_repair"), counts[1] > 0);
  });
