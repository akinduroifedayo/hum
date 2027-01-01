import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import type { Json } from "@hum/sync";
import { noCloseOutRequired, type SyncHarness } from "./sync-harness.ts";

// A plant for the tests of why machines stopped (#1736). Invented records only.

// biome-ignore lint/suspicious/noExplicitAny: answers of many routes
export type Answer = Record<string, any>;
export const MINUTE = 60_000;
export const ago = (minutes: number) =>
  new Date(Date.now() - minutes * MINUTE).toISOString();

const STAFF = {
  operator: "Viewer",
  reader: "Viewer",
  tech: "Technician",
  other: "Technician",
  planner: "Planner",
  supervisor: "Supervisor",
  deputy: "Supervisor",
  manager: "Manager",
  requester: "Requester",
} as const satisfies Record<string, Role>;
export type StopPerson = keyof typeof STAFF | "admin";

/** A plant with a feed motor that drives a conveyor, and one person of each kind. */
export async function stopScene(h: SyncHarness, timeZone = "UTC") {
  const site = await h.createSite(
    `Elm Plant ${randomUUID().slice(0, 6)}`,
    [],
    ["Viewer"],
    timeZone,
  );
  await noCloseOutRequired(h.pool, site.id);
  const people = {} as Record<StopPerson, { id: string; token: string }>;
  people.admin = { id: h.admin, token: (await h.signIn(h.admin)).token };
  for (const [who, role] of Object.entries(STAFF)) {
    const id = await h.person(`${who} ${randomUUID()}`);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: id,
        roles: [role],
      }),
    );
    people[who as StopPerson] = { id, token: (await h.signIn(id)).token };
  }
  const machines = await withActor(h.pool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const machine = (name: string, parent_id: string | null = null) =>
      createRecord(tx, "asset", {
        site_id: site.id,
        name,
        location_id: line.id,
        parent_id,
      });
    const motor = await machine("Feed motor M-12");
    return {
      line: line.id,
      motor,
      bearing: await machine("Drive-end bearing", motor.id),
      conveyor: await machine("Conveyor CV-03"),
    };
  });
  const as = async (
    who: StopPerson,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(people[who].token),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    let parsed: Answer = {};
    try {
      parsed = JSON.parse(text);
    } catch {}
    return { status: res.status, body: parsed, text };
  };
  const ok = async (...args: Parameters<typeof as>) => {
    const res = await as(...args);
    assert.ok(
      res.status < 300,
      `${args[1]} ${args[2]} ${res.status} ${res.text}`,
    );
    return res.body;
  };
  const grant = (who: StopPerson, on = true) => {
    const role = STAFF[who as keyof typeof STAFF];
    return ok("admin", "PATCH", `/api/people/${people[who].id}/roles`, {
      scope: "site",
      site_id: site.id,
      from: [role],
      roles: [role],
      may_record_stops: on,
    });
  };
  await grant("operator");
  const stop = (over: Record<string, Json> = {}) => {
    // Read once, so it is 20 minutes long and not a millisecond more.
    const now = Date.now();
    return {
      id: randomUUID(),
      asset_id: machines.motor.id,
      work_order_id: null,
      stopped_at: new Date(now - 40 * MINUTE).toISOString(),
      restarted_at: new Date(now - 20 * MINUTE).toISOString(),
      planned: "unplanned",
      start_uncertain: false,
      ...over,
    };
  };
  const reasons = `/api/sites/${site.id}/stop-reasons`;
  /** Saves the list with each name added or changed, and gives each reason's key by name. */
  const saveReasons = async (
    change: (was: Answer[]) => Answer[],
  ): Promise<Record<string, string>> => {
    const now = await ok("admin", "GET", reasons);
    const saved = await ok("admin", "PUT", reasons, {
      version: now.version,
      reasons: change(
        now.reasons.map((r: Answer) => ({
          key: r.key,
          name: r.name,
          retired: r.retired_at !== null,
        })),
      ),
    });
    return Object.fromEntries(
      saved.reasons.map((r: Answer) => [r.name, r.key]),
    );
  };
  return {
    site,
    people,
    ...machines,
    as,
    ok,
    grant,
    stop,
    reasons,
    saveReasons,
    named: (...names: string[]) =>
      saveReasons((was) => [
        ...was,
        ...names.map((name) => ({ key: null, name, retired: false })),
      ]),
    record: (who: StopPerson, body: object) =>
      as(who, "POST", `/api/sites/${site.id}/asset-downtime`, body),
    command: (who: StopPerson, id: string, body: object) =>
      as(who, "POST", `/api/asset-downtime/${id}/command`, body),
    history: async (who: StopPerson, asset = machines.motor.id) =>
      (await ok(who, "GET", `/api/assets/${asset}/downtime`)).stops as Answer[],
    impact: (who: StopPerson, query = "days=7") =>
      as(who, "GET", `/api/sites/${site.id}/stop-impact?${query}`),
    row: async (id: string) =>
      (
        await h.pool.query<Answer>(
          "SELECT * FROM asset_downtime WHERE id = $1",
          [id],
        )
      ).rows[0] as Answer,
    order: async (
      lead: StopPerson | null = null,
      asset = machines.motor.id,
    ) => {
      const made = await ok(
        "planner",
        "POST",
        `/api/sites/${site.id}/work-orders`,
        {
          asset_id: asset,
          location_id: null,
          title: `Repair drive ${randomUUID().slice(0, 6)}`,
          work_type: "breakdown",
          sub_type_id: null,
          description: null,
          estimated_hours: 1,
          urgency: "normal",
        },
      );
      const id = made.work_order.id as string;
      if (lead)
        await ok("planner", "PATCH", `/api/work-orders/${id}`, {
          lead_id: people[lead].id,
        });
      return id;
    },
    phone: async (who: StopPerson) => {
      const device = await h.device(people[who].id, `phone-${randomUUID()}`);
      await device.engine.syncUntilDrained();
      // The device itself, so a restart opens its new store here too.
      return Object.assign(device, {
        sync: () => device.engine.syncUntilDrained(),
        queue: (body: Record<string, Json>) => {
          const { id: _, ...fields } = body;
          return device.store.create("asset_downtime", site.id, fields)
            .record_id;
        },
        send: (id: string, fields: Record<string, Json>) =>
          device.store.command("asset_downtime", id, fields, site.id),
      });
    },
  };
}
