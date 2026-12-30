import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  AGENT_WRITES_HEADER,
  type AgentKind,
  type AutomationRuleInput,
  agentWrites,
  parseAgentProposalDetail,
  parseAgentWithKey,
  type Role,
  type Urgency,
} from "@hum/session";
import { createAgentsService } from "../src/agents.ts";
import { createApp } from "../src/app.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import { automationSteps } from "./automation-steps.ts";
import {
  callHeaders,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

/** Readings agents and integrations send (#1472) start rules as a person's do (#1502), by the calls they make. */

type Headers = Record<string, string>;
// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = any;

const NEW_CLIENT = { [AGENT_WRITES_HEADER]: agentWrites.join(",") };
let h: SyncHarness;
let app: ReturnType<typeof createApp>;
let proposals: ReturnType<typeof services>["agentProposals"];
let steps: ReturnType<typeof automationSteps>;
let clock = Date.now();
let site: string;
let bay: string;
let planner: string;
let person: Headers;
let admin: Headers;

async function call(
  headers: Headers,
  method: string,
  path: string,
  body?: unknown,
): Promise<Answer> {
  const res = await app.request(
    `http://hum.test/api${path}`,
    {
      method,
      headers: callHeaders({ ...headers, ...NEW_CLIENT }),
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
  );
  const text = await res.text();
  assert.ok(res.ok, `${method} ${path} ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

before(async () => {
  const now = () => clock;
  h = await startSyncHarness({ now });
  steps = automationSteps(h.appPool, h.pool);
  const { relay: _, ...svc } = services(h.appPool, undefined, undefined, now);
  proposals = svc.agentProposals;
  app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...svc,
      agents: createAgentsService({ pool: h.appPool, callsPerMinute: 10_000 }),
    },
  });
  admin = h.bearer((await h.signIn(h.admin)).token);
  planner = await h.person("Sample Planner");
  person = h.bearer((await h.signIn(planner)).token);
  site = (
    await h.createSite(
      "Example Gateway Plant",
      [planner],
      ["Planner", "Technician", "Admin"],
    )
  ).id;
  bay = await withActor(h.pool, h.admin, async (tx) => {
    const { id } = await createRecord(tx, "location", {
      site_id: site,
      name: "Bay 2",
    });
    return id;
  });
});
after(() => h?.close());

/** An outside program; with `grant`, one whose readings are saved at once. */
async function program(name: string, kind: AgentKind, grant: boolean) {
  const roles: Role[] = ["Technician"];
  const added = parseAgentWithKey(
    await call(admin, "POST", "/agents", {
      name,
      kind,
      acts_for_id: null,
      sites: [{ site_id: site, roles }],
      company_role: null,
    }),
  );
  const { id } = added.agent;
  if (grant)
    await call(admin, "PUT", `/agents/${id}/grants`, {
      site_id: site,
      action: "recordMeterReading",
      on: true,
    });
  return { id, headers: { authorization: `Bearer ${added.key.key}` } };
}
type Program = Awaited<ReturnType<typeof program>>;

/** An asset with an hour meter at 1000 a day ago, and a rule that raises work past 1005. */
async function machine(name: string, urgency: Urgency = "high") {
  const asset = await withActor(
    h.pool,
    h.admin,
    async (tx) =>
      (
        await createRecord(tx, "asset", {
          site_id: site,
          location_id: bay,
          name,
        })
      ).id,
  );
  const made = await call(
    person,
    "POST",
    `/sites/${site}/assets/${asset}/meters`,
    {
      name: "Run hours",
      kind: "hours",
      unit: "hr",
      flag_multiple: 10,
      starting_reading: {
        id: randomUUID(),
        value: 1000,
        source: "typed",
        recorded_at: new Date(clock - 86_400_000).toISOString(),
      },
    },
  );
  const meter: string = made.meter.id;
  const input: AutomationRuleInput = {
    name: `Too long on ${name}`,
    event: "meter_reading_confirmed",
    conditions: [
      {
        kind: "reading",
        value: { meter_id: meter, is: "over", limit: 1005, unit: "hr" },
      },
    ],
    actions: [
      {
        kind: "raise_work_order",
        title: "Service it",
        work_type: "corrective",
        urgency,
      },
    ],
  };
  await steps.addOn(planner, site, input);
  const readings = `/sites/${site}/meters/${meter}/readings`;
  return {
    asset,
    meter,
    send: (by: Program, value: number, headers: Headers = {}) =>
      call({ ...by.headers, ...headers }, "POST", readings, {
        value,
        recorded_at: new Date(clock - 60_000).toISOString(),
        reason: "Read from the line controller",
      }),
    decide: (kind: string, reading_id: string) =>
      call(person, "POST", `/sites/${site}/meters/${meter}/decisions`, {
        id: randomUUID(),
        kind,
        reading_id,
        reason: kind === "void" ? "Misread" : null,
      }),
    /** Every event of the program's readings, and whose it is. */
    events: async () =>
      (
        await h.pool.query<{
          kind: string;
          by: string;
          source: string;
        }>(
          `SELECT replace(e.kind, 'meter_reading_', '') AS kind, e.actor AS by, e.source
           FROM hum_event e JOIN meter_reading r ON r.id = e.record_id
           WHERE r.meter_id = $1 AND r.source = 'api' AND e.record_table = 'meter_reading'
           ORDER BY e.created_at, e.kind DESC`,
          [meter],
        )
      ).rows,
    /** Runs the rules on every confirmed reading of the meter, twice over. */
    run: async () => {
      const { rows } = await h.pool.query<{ id: string }>(
        `SELECT e.id FROM hum_event e JOIN meter_reading r ON r.id = e.record_id
         WHERE r.meter_id = $1 AND e.kind = 'meter_reading_confirmed' ORDER BY e.created_at`,
        [meter],
      );
      const events = rows.map(({ id }) => id);
      await steps.deliver([...events, ...events]);
      const raised = await h.pool.query<{ by: string; by_agent: boolean }>(
        `SELECT created_by AS by, hum_is_agent(created_by) AS by_agent, urgency
         FROM work_order WHERE asset_id = $1`,
        [asset],
      );
      return raised.rows;
    },
  };
}

const RAISED = { by: "system:automation", by_agent: false, urgency: "high" };

const seenOf = async (id: string) =>
  parseAgentProposalDetail(await call(person, "GET", `/agent-proposals/${id}`))
    .proposal.seen;
const confirm = async (id: string) =>
  call(person, "POST", `/agent-proposals/${id}/confirm`, {
    seen: await seenOf(id),
  });
/** The person's Undo closes, which saves what they confirmed. */
const settle = () => {
  clock += REVIEW_UNDO_GRACE_MS + 1;
  return proposals.finalizeDue();
};

test("a program's direct reading is confirmed once, as the program's, and raises one order", async () => {
  for (const kind of ["agent", "integration"] as const) {
    const by = await program(`Direct ${kind}`, kind, true);
    const at = await machine(`Filler ${kind}`);
    // The same call sent again after a lost answer.
    const once = { "x-hum-request-id": randomUUID() };
    const { written } = await at.send(by, 1010, once);
    assert.equal(written.reading.flag, null);
    await at.send(by, 1010, once);
    assert.deepEqual(await at.events(), [
      { kind: "recorded", by: by.id, source: kind },
      { kind: "confirmed", by: by.id, source: kind },
    ]);
    assert.deepEqual(await at.run(), [RAISED]);
  }
});

test("a proposal a person confirms is confirmed once, as the program's, also when the confirm is sent again", async () => {
  const by = await program("Asking Bot", "agent", false);
  const at = await machine("Capper");
  const { id } = (await at.send(by, 1010)).proposal;
  assert.deepEqual(await at.events(), []);
  const seen = await seenOf(id);
  const press = () =>
    call(person, "POST", `/agent-proposals/${id}/confirm`, { seen });
  await press();
  await assert.rejects(press, /already_decided/);
  assert.deepEqual(await at.events(), [], "nothing until the Undo closes");
  await Promise.all([settle(), settle()]);
  await settle();
  assert.deepEqual(await at.events(), [
    { kind: "recorded", by: by.id, source: "agent" },
    { kind: "confirmed", by: by.id, source: "agent" },
  ]);
  assert.deepEqual(await at.run(), [RAISED]);
});

test("a flagged program reading, direct or proposed, is confirmed only by a person, and then once", async () => {
  const direct = await program("Fast Gateway", "integration", true);
  const asking = await program("Fast Bot", "agent", false);
  const sent = await machine("Labeller");
  const flagged = (await sent.send(direct, 1054)).written.reading;
  assert.equal(flagged.flag, "hours_per_day");
  const proposed = await machine("Palletiser");
  const { id } = (await proposed.send(asking, 1054)).proposal;
  await confirm(id);
  await settle();
  for (const [at, reading, by, source] of [
    [sent, flagged.id, direct.id, "integration"],
    [proposed, id, asking.id, "agent"],
  ] as const) {
    const before = [
      { kind: "recorded", by, source },
      { kind: "flagged", by, source },
    ];
    assert.deepEqual(await at.events(), before);
    assert.deepEqual(await at.run(), []);
    await at.decide("confirm", reading);
    await assert.rejects(at.decide("confirm", reading));
    assert.deepEqual(await at.events(), [
      ...before,
      { kind: "confirmed", by: planner, source: "person" },
    ]);
    assert.deepEqual(await at.run(), [RAISED]);
  }
});

test("a proposal refused or undone gives no event and raises nothing", async () => {
  const by = await program("Wrong Bot", "agent", false);
  const at = await machine("Wrapper");
  const refused = (await at.send(by, 1010)).proposal.id;
  await call(person, "POST", `/agent-proposals/${refused}/reject`, {
    reason: "Wrong machine",
  });
  const undone = (await at.send(by, 1011)).proposal.id;
  await confirm(undone);
  await call(person, "POST", `/agent-proposals/${undone}/undo`);
  await settle();
  assert.deepEqual(await at.events(), []);
  assert.deepEqual(await at.run(), []);
});

test("Emergency work raised from a program's reading has a creator that is no agent", async () => {
  const direct = await program("Alarm Gateway", "integration", true);
  const asking = await program("Alarm Bot", "agent", false);
  const sent = await machine("Compressor", "emergency");
  await sent.send(direct, 1010);
  const proposed = await machine("Chiller", "emergency");
  const { id } = (await proposed.send(asking, 1010)).proposal;
  await confirm(id);
  await settle();
  for (const at of [sent, proposed])
    assert.deepEqual(await at.run(), [{ ...RAISED, urgency: "emergency" }]);
});

test("no program reading ever gives two recorded or two confirmed events", async () => {
  const { rows } = await h.pool.query(
    `SELECT DISTINCT kind, n FROM (
       SELECT e.record_id, e.kind, count(*)::int AS n FROM hum_event e
       WHERE e.site_id = $1 AND e.kind IN ('meter_reading_recorded', 'meter_reading_confirmed')
       GROUP BY 1, 2) given ORDER BY 1`,
    [site],
  );
  assert.deepEqual(rows, [
    { kind: "meter_reading_confirmed", n: 1 },
    { kind: "meter_reading_recorded", n: 1 },
  ]);
});
