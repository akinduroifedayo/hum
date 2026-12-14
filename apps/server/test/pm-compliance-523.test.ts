import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import { columnName } from "../src/audit-columns.ts";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// PM compliance by asset, crew and site (#523): real rows through the real
// API. The site is on Kiritimati (UTC+14), so its day runs ahead of UTC.

const ZONE = "Pacific/Kiritimati";

let h: SyncHarness;
let site: string;
const clock = new Date("2026-10-01T00:00:00.000Z");

type Who = Role | "Outsider";
const people = new Map<Who, { id: string; token: string }>();

// biome-ignore lint/suspicious/noExplicitAny: the helper reads several response shapes
type Answer = Record<string, any>;

async function api(
  who: Who,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
): Promise<Answer> {
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await res.json()) as Answer;
  assert.equal(res.status, status, `${method} ${path} ${JSON.stringify(data)}`);
  return data;
}

const target = (at = site) => `/api/sites/${at}/pm-compliance-target`;

before(async () => {
  h = await startSyncHarness({ now: () => clock.getTime() });
  site = (await h.createSite("Example Bottling", [], ["Viewer"], ZONE)).id;
  await noCloseOutRequired(h.appPool, site);
  const members: [Who, Role[] | null][] = [
    ["Admin", ["Admin"]],
    ["Manager", ["Manager"]],
    ["Planner", ["Planner"]],
    ["Supervisor", ["Supervisor"]],
    ["Team lead", ["Team lead"]],
    ["Technician", ["Technician"]],
    ["Viewer", ["Viewer"]],
    ["Requester", ["Requester"]],
    ["Outsider", null],
  ];
  for (const [who, roles] of members) {
    const id = await h.person(`Sample ${who}`);
    if (roles)
      await withActor(h.appPool, h.admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id: site,
          person_id: id,
          roles,
        }),
      );
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
});
after(() => h?.close());

it("target: an Admin sets a whole percent from 1 to 100 or clears it, audited; other values and other roles are refused", async () => {
  const stored = async () =>
    (
      await h.pool.query<{ t: number | null }>(
        "SELECT pm_compliance_target AS t FROM site WHERE id=$1",
        [site],
      )
    ).rows[0]?.t;
  await api("Manager", "PUT", target(), { target_percent: 95 }, 403);
  await api("Outsider", "PUT", target(), { target_percent: 95 }, 404);
  for (const [value, problem] of [
    [0, "out_of_range"],
    [101, "out_of_range"],
    [1.5, "not_whole_percent"],
    ["95", "not_whole_percent"],
  ] as const) {
    const refused = await api(
      "Admin",
      "PUT",
      target(),
      { target_percent: value },
      400,
    );
    assert.deepEqual(refused, {
      error: "bad_request",
      field: "target_percent",
      problem,
    });
  }
  await api("Admin", "PUT", target(), {}, 400);
  assert.equal(await stored(), null);

  for (const value of [1, 100, null, 95]) {
    const saved = await api("Admin", "PUT", target(), {
      target_percent: value,
    });
    assert.deepEqual(saved, { target_percent: value });
    assert.equal(await stored(), value);
  }

  const trail = await h.pool.query<{ by: string; to: number | null }>(
    `SELECT created_by AS by, (after_value->>'pm_compliance_target')::int AS to
       FROM audit_entry WHERE table_name = 'site' AND record_id = $1 AND action = 'update'
        AND before_value->'pm_compliance_target' IS DISTINCT FROM after_value->'pm_compliance_target'
      ORDER BY id`,
    [site],
  );
  assert.deepEqual(
    trail.rows.map((r) => [r.by, r.to]),
    [1, 100, null, 95].map((v) => [people.get("Admin")?.id, v]),
  );
  assert.equal(
    columnName("site", "pm_compliance_target"),
    "PM compliance target",
  );
});
