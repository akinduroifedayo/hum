import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AskScope,
  backlogViewSettings,
  filterBacklog,
  openingBacklogView,
  parseAskReply,
  parseHomeLayout,
  parseHomePin,
  parseHomePins,
  type Role,
} from "@hum/session";
import { parseAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const ai = {
  config: parseAiConfig(
    {
      install: "cloud",
      managed: {
        id: "sample",
        label: "Sample provider",
        base_url: "https://ai.example.test",
        check_path: "/check",
        request_path: "/run",
        no_training: true,
      },
    },
    { HUM_AI_MANAGED_KEY: "sample-key" },
  ),
  fetch: async () => {
    throw new Error("Ask Hum sent something to the provider");
  },
};

let h: SyncHarness;
let owner = "";
let token = "";
let site = "";
let line = "";
let job = "";

before(async () => {
  h = await startSyncHarness({ ai });
  owner = await h.person("Sample Owner");
  site = (await h.createSite("Example Ask Pins", [owner])).id;
  token = (await h.signIn(owner)).token;
  await withActor(h.appPool, h.admin, async (tx) => {
    const orderOn = async (name: string) => {
      const location = await createRecord(tx, "location", {
        site_id: site,
        name,
      });
      const asset = await createRecord(tx, "asset", {
        site_id: site,
        location_id: location.id,
        name: `Filler on ${name}`,
      });
      const order = await createRecord(tx, "work_order", {
        id: randomUUID(),
        site_id: site,
        asset_id: asset.id,
        title: "Replace sample seal",
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: "2026-12-01T00:00:00Z",
        finish_by: "2026-12-31T00:00:00Z",
      });
      return { location: location.id, order: order.id };
    };
    ({ location: line, order: job } = await orderOn("Line 3"));
    await orderOn("Line 4");
  });
});
after(() => h?.close());

async function call(
  method: string,
  path: string,
  body?: unknown,
  app: Pick<SyncHarness["app"], "request"> = h.app,
) {
  const res = await app.request(`/api/sites/${site}/${path}`, {
    method,
    headers: { ...h.bearer(token), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  return { status: res.status, body: (await res.json()) as unknown };
}

async function pinLine3() {
  const view = randomUUID();
  const saved = await call("PUT", `backlog-views/${view}`, {
    name: `My private view ${view}`,
    revision: 0,
    settings: backlogViewSettings(
      filterBacklog(openingBacklogView, "location", line),
    ),
  });
  assert.equal(saved.status, 200);
  const res = await call("PUT", `home-pins/${randomUUID()}`, {
    kind: "backlog",
    view_id: view,
  });
  assert.equal(res.status, 200);
  const pin = parseHomePin(res.body);
  assert.ok(pin.kind === "backlog" && pin.state === "available");
  const scope: AskScope = {
    source: "home",
    filters: pin.settings.filters,
    from: null,
  };
  return { pin, scope };
}

async function setRoles(roles: Role[]) {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, owner],
  );
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles }),
  );
}

it("answers about a Home pin's filters without its private name, and leaves Home as it was", async () => {
  const { scope } = await pinLine3();
  const home = async () => [
    await call("GET", "home-pins"),
    await call("GET", "home-layouts/web"),
  ];
  const before = await home();
  const res = await call("POST", "ask", {
    scope,
    access: null,
    questions: ["show jobs"],
  });
  assert.equal(res.status, 200);
  const reply = parseAskReply(res.body);
  assert.ok(reply.state === "ready");
  assert.deepEqual(reply.names, ["Line 3"]);
  const [answer] = reply.answers;
  assert.ok(answer?.kind === "jobs");
  assert.deepEqual(
    answer.orders.map(({ id }) => id),
    [job],
  );
  assert.doesNotMatch(JSON.stringify(res.body), /My private view/);
  assert.deepEqual(await home(), before);
});

it("withholds Ask, pins and layouts together, and gives back only Home once access returns", async () => {
  const { pin, scope } = await pinLine3();
  const first = parseAskReply(
    (await call("POST", "ask", { scope, access: null, questions: [] })).body,
  );
  assert.ok(first.state === "ready");
  const again = () =>
    call("POST", "ask", {
      scope,
      access: first.access,
      questions: ["show jobs"],
    });

  await setRoles(["Requester"]);
  try {
    for (const res of [
      await again(),
      await call("GET", "home-pins"),
      await call("GET", "home-layouts/web"),
    ])
      assert.deepEqual(res, { status: 404, body: { error: "not_found" } });
  } finally {
    await setRoles(["Viewer"]);
  }

  const pins = parseHomePins((await call("GET", "home-pins")).body);
  assert.ok(pins.some(({ id }) => id === pin.id));
  const layout = parseHomeLayout((await call("GET", "home-layouts/web")).body);
  assert.ok(layout.placements.some(({ pin_id }) => pin_id === pin.id));
  assert.deepEqual(await again(), { status: 200, body: { state: "changed" } });
});

it("answers 409, not 400, when an answer's records never settle", async () => {
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...services(h.appPool),
      ask: { ask: async () => ({ error: "records_changed" }) },
    },
  });
  assert.deepEqual(await call("POST", "ask", {}, app), {
    status: 409,
    body: { error: "records_changed" },
  });
});
