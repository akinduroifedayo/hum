import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  backlogReport,
  filterBacklog,
  labourTotal,
  openingBacklogView,
  parseBacklog,
} from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let viewer = "";
let site = "";
let filler = "";
let crew = "";
const people = new Map<string, string>();
const id = (name: string) => people.get(name) ?? "";

before(async () => {
  h = await startSyncHarness();
  for (const name of ["Lead", "Direct", "Member", "Everywhere", "Viewer"])
    people.set(name, await h.person(`Sample ${name}`));
  viewer = (await h.signIn(id("Viewer"))).token;
  site = (await h.createSite("Example Bottling 1", [], ["Viewer"])).id;
  await withActor(h.appPool, h.admin, async (tx) => {
    for (const [name, person] of people)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles: [name === "Viewer" ? "Viewer" : "Technician"],
      });
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    filler = (
      await createRecord(tx, "asset", {
        site_id: site,
        location_id: line.id,
        name: "Filler F-1",
      })
    ).id as string;
    crew = (
      await createRecord(tx, "site_crew", {
        site_id: site,
        name: "Crew A",
        member_ids: JSON.stringify([id("Member"), id("Everywhere")]),
      })
    ).id as string;
    const make = (title: string, plan: Record<string, unknown>) =>
      createRecord(tx, "work_order", {
        id: randomUUID(),
        site_id: site,
        asset_id: filler,
        title,
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: "2026-12-01T00:00:00Z",
        finish_by: "2026-12-31T00:00:00Z",
        ...plan,
      });
    await make("lead only", { lead_id: id("Lead") });
    await make("direct only", {
      assignee_ids: JSON.stringify([id("Direct")]),
    });
    await make("crew only", {
      crew_id: crew,
      estimated_hours: 2,
      planned_headcount: 3,
    });
    await make("all three", {
      lead_id: id("Everywhere"),
      assignee_ids: JSON.stringify([id("Direct"), id("Member")]),
      crew_id: crew,
    });
    await make("no one", {});
  });
});
after(() => h?.close());

async function backlog(at?: string) {
  const res = await h.app.request(
    `/api/sites/${site}/backlog${at ? `?at=${encodeURIComponent(at)}` : ""}`,
    { headers: h.bearer(viewer) },
  );
  assert.equal(res.status, 200);
  return parseBacklog(await res.json());
}

async function matches(name: string, at?: string) {
  const { orders } = await backlog(at);
  const view = filterBacklog(openingBacklogView, "assignee", id(name));
  return backlogReport(orders, view)
    .orders.map((order) => order.title)
    .sort();
}

it("matches a lead, a direct assignee and a crew member, each order once", async () => {
  assert.deepEqual(await matches("Lead"), ["lead only"]);
  assert.deepEqual(await matches("Direct"), ["all three", "direct only"]);
  assert.deepEqual(await matches("Member"), ["all three", "crew only"]);
  assert.deepEqual(await matches("Everywhere"), ["all three", "crew only"]);
});

it("names everyone on an order once, whichever ways they are on it", async () => {
  const { orders } = await backlog();
  const assigned = (title: string) =>
    orders
      .find((order) => order.title === title)
      ?.assigned.map((person) => person.name);
  assert.deepEqual(assigned("all three"), [
    "Sample Everywhere",
    "Sample Direct",
    "Sample Member",
  ]);
  assert.deepEqual(assigned("no one"), []);
});

it("answers assignment and labour together, so hours follow the filter", async () => {
  const { orders } = await backlog();
  const view = filterBacklog(openingBacklogView, "assignee", id("Member"));
  assert.deepEqual(labourTotal(backlogReport(orders, view).orders), {
    hours: 6,
    missing: 1,
  });
});

it("reads crew membership as of the date asked", async () => {
  await wait(5);
  const earlier = new Date().toISOString();
  await wait(5);
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site_crew", crew, {
      member_ids: JSON.stringify([id("Everywhere")]),
    }),
  );
  assert.deepEqual(await matches("Member"), ["all three"]);
  assert.deepEqual(await matches("Member", earlier), [
    "all three",
    "crew only",
  ]);
});
