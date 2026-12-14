import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// The phone's own calls against the real routes. A phone sends no Origin, so
// the cross-site check refuses a write that doesn't say it is JSON (#1064).

// The compiler doesn't follow this path: phone code has its own settings.
const phoneSource = "../../mobile/src";
const { pmsApi } = await import(`${phoneSource}/pms/api.ts`);
const { pushApi } = await import(`${phoneSource}/push/push-api.ts`);

const SERVER = "https://hum.example.test";
const october = (day: number) => new Date(Date.UTC(2026, 9, day, 12));

let h: SyncHarness;
let clock = october(7);
let site: string;
let planner: string;
let token: string;
const statuses: number[] = [];
const phone = {
  fetch: async (url: string, init: RequestInit) => {
    const res = await h.app.request(url, init);
    statuses.push(res.status);
    return res;
  },
};

before(async () => {
  h = await startSyncHarness({ now: () => clock.getTime() });
  site = (await h.createSite("Sample Works", [])).id;
  await noCloseOutRequired(h.appPool, site);
  planner = await h.person("Sample Planner");
  await withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: planner,
      roles: ["Planner", "Technician"],
    }),
  );
  token = (await h.signIn(planner)).token;
});
after(() => h?.close());

/** A JSON write the server already took before #1064, for the steps around the phone's. */
async function post(path: string, body: object) {
  const res = await h.app.request(path, {
    method: "POST",
    headers: { ...h.bearer(token), "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  assert.ok(res.ok, `${path} ${res.status}`);
}

const pmPath = (id: string) => `/api/sites/${site}/pms/${id}`;

/** A PM done once, then switched off for longer than its interval. */
async function latePm(name: string): Promise<string> {
  clock = october(7);
  const asset = await withActor(h.appPool, h.admin, async (tx) => {
    const { id } = await createRecord(tx, "location", { site_id: site, name });
    return createRecord(tx, "asset", { site_id: site, location_id: id, name });
  });
  const pms = pmsApi(SERVER, token, site, phone);
  const made = await pms.create({
    asset_id: asset.id,
    title: "Inspect seals",
    interval_days: 10,
    start_on: "2026-10-01",
    lead_days: 4,
  });
  assert.equal(made.kind, "ok", JSON.stringify(made));
  const { id } = made.value.pm;
  const order = (await pms.detail(id)).value.open.id;
  await post(`/api/work-orders/${order}/plan`, { from: "approved" });
  await readyToSchedule(h.appPool, planner, order);
  await post(`/api/work-orders/${order}/schedule`, { from: "planned" });
  await post(`/api/work-orders/${order}/start`, { from: "scheduled" });
  await post(`/api/work-orders/${order}/complete`, { from: "in_progress" });
  await post(`${pmPath(id)}/switch-off`, { reason: "Line rebuilt" });
  clock = october(22);
  return id;
}

it("switches a PM on from the phone", async () => {
  const id = await latePm("Conveyor 2");
  const on = await pmsApi(SERVER, token, site, phone).switchOn(id);
  assert.equal(statuses.at(-1), 200);
  assert.equal(on.value.pm.switched_off, false);
});

it("raises a late PM's work order from the phone", async () => {
  const id = await latePm("Conveyor 3");
  await post(`${pmPath(id)}/switch-on`, {});
  const raised = await pmsApi(SERVER, token, site, phone).raise(id);
  assert.equal(statuses.at(-1), 200);
  assert.match(raised.value.open.code, /^WO-/);
});

it("ends the phone's push device", async () => {
  const push = pushApi(SERVER, token, phone);
  const devices = async () =>
    (
      await h.pool.query(
        "SELECT count(*)::int AS n FROM push_device WHERE ended_at IS NULL",
      )
    ).rows[0].n;
  const registered = await push.register({
    platform: "ios",
    token: "apns-token-0123456789abcdef",
    sealed_key: null,
  });
  assert.equal(registered.kind, "ok");
  assert.equal(await devices(), 1);

  assert.equal((await push.unregister()).kind, "ok");
  assert.equal(statuses.at(-1), 200);
  assert.equal(await devices(), 0);
});
