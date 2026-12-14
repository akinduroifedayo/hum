#!/usr/bin/env node

// Outside agents (#571), on top of `dev-fixture.mjs`: a second site, the
// person an agent acts for, an Admin at D02 only, and three agents. Their
// keys are thrown away unread: issue a new one on the agent page to try one.
// Then proposals for D02 (#572), each made with a key issued for it, kept in
// memory and revoked when done.
import pg from "pg";

const { createRecord, withActor } = await import("../packages/db/src/index.ts");
const { hashPassword } = await import("../apps/server/src/passwords.ts");

const server = process.env.HUM_URL ?? "http://localhost:4000";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://hum@127.0.0.1:54329/hum_dev";
const password = "sample dev password 155";

async function api(path, { token, body, method = "POST" } = {}) {
  const res = await fetch(`${server}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

const signIn = await api("/api/auth/sign-in", {
  body: {
    email: "ada.admin@example.test",
    password,
    client: "phone",
    device_id: "0b0a7c4e-5eed-4ba7-8c0d-10b000000571",
  },
});
if (signIn.status !== 200) throw new Error("run dev-fixture.mjs first");
const token = signIn.json.token;

const listed = await api("/api/sites", { token, method: "GET" });
const sites = listed.json.sites ?? listed.json;
const d02 = sites.find((s) => s.code === "D02");
let fw1 = sites.find((s) => s.code === "FW1");
if (!fw1) {
  const made = await api("/api/sites", {
    token,
    body: {
      name: "Fort Worth 1",
      code: "FW1",
      time_zone: "America/Chicago",
      currency: "USD",
    },
  });
  if (made.status !== 201) throw new Error(`site: ${made.status}`);
  fw1 = made.json.site ?? made.json;
  console.log("Added Fort Worth 1 (FW1)");
}

const pool = new pg.Pool({ connectionString: databaseUrl });
try {
  const found = await pool.query(
    `SELECT p.id AS admin, p.organisation_id FROM person p
     WHERE p.company_role = 'Admin' ORDER BY p.created_at LIMIT 1`,
  );
  const { admin, organisation_id: organisation } = found.rows[0];
  const hash = await hashPassword(password);
  await withActor(pool, admin, async (tx) => {
    for (const [name, email, roles] of [
      ["Lena Okafor", "lena.okafor@example.test", ["Technician"]],
      // A two-site agent seen by an Admin of one of its sites.
      ["Sol Park", "sol.park@example.test", ["Admin"]],
    ]) {
      const had = await tx.client.query(
        "SELECT 1 FROM login WHERE email = $1",
        [email],
      );
      if (had.rowCount > 0) continue;
      const person = await createRecord(tx, "person", {
        organisation_id: organisation,
        name,
      });
      await createRecord(tx, "login", {
        organisation_id: organisation,
        person_id: person.id,
        email,
        password_hash: hash,
      });
      await createRecord(tx, "site_member", {
        site_id: d02.id,
        person_id: person.id,
        roles,
      });
      console.log(`Added ${name} (${roles.join(", ")} at D02): ${email}`);
    }
  });
} finally {
  await pool.end();
}

const view = await api(`/api/people?site=${d02.id}`, { token, method: "GET" });
const lena = view.json.people.find((p) => p.name === "Lena Okafor");
const agents = [
  {
    name: "Plant Copilot",
    acts_for_id: null,
    sites: [
      { site_id: d02.id, roles: ["Planner"] },
      { site_id: fw1.id, roles: ["Planner"] },
    ],
    revoke: false,
  },
  {
    name: "Lena’s assistant",
    acts_for_id: lena.id,
    sites: [{ site_id: d02.id, roles: ["Technician"] }],
    revoke: false,
  },
  {
    name: "Shift report bot",
    acts_for_id: null,
    sites: [{ site_id: d02.id, roles: ["Planner"] }],
    revoke: true,
  },
];
for (const { revoke, ...request } of agents) {
  if (view.json.agents?.some((a) => a.name === request.name)) continue;
  const added = await api("/api/agents", {
    token,
    body: { ...request, company_role: null },
  });
  if (added.status !== 201) throw new Error(`agent: ${added.status}`);
  const { agent } = added.json;
  if (revoke) {
    const keyId = agent.keys[0].id;
    await api(`/api/agents/${agent.id}/keys/${keyId}/revoke`, { token });
  }
  console.log(`Added agent ${request.name}${revoke ? ", key revoked" : ""}`);
}

// Proposals (#572): the D02 records they point at.
const db = new pg.Pool({ connectionString: databaseUrl });
const ids = {};
try {
  const orders = await db.query(
    `SELECT w.id, w.priority, w.asset_id FROM work_order w
     WHERE w.site_id = $1 AND w.status IN ('approved', 'planned', 'scheduled')
       AND NOT EXISTS (SELECT 1 FROM document d
                       WHERE d.work_order_id = w.id AND d.safety
                         AND d.archived_at IS NULL AND d.deleted_at IS NULL)
     ORDER BY w.code`,
    [d02.id],
  );
  ids.orders = orders.rows;
  ids.shift = (
    await db.query(
      "SELECT id FROM site_shift WHERE site_id = $1 AND deleted_at IS NULL ORDER BY name LIMIT 1",
      [d02.id],
    )
  ).rows[0]?.id;
  ids.asset = (
    await db.query(
      "SELECT id FROM asset WHERE site_id = $1 AND deleted_at IS NULL ORDER BY code LIMIT 1",
      [d02.id],
    )
  ).rows[0]?.id;
  ids.made = new Set(
    (
      await db.query(
        "SELECT DISTINCT p.name FROM agent_proposal a JOIN person p ON p.id = a.agent_id",
      )
    ).rows.map((r) => r.name),
  );
} finally {
  await db.end();
}

const people = (
  await api(`/api/people?site=${d02.id}`, { token, method: "GET" })
).json;
const dana = people.people.find((p) => p.name === "Dana Reyes");
/** A day the sample Day shift works: the weekday on or after `days` from now. */
const workday = (days) => {
  const day = new Date(Date.now() + days * 86_400_000);
  while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
};
const nextWeek = workday(7);
const onShift = ids.shift ? { scheduled_shift_id: ids.shift } : {};
const order = (n) => ids.orders[n % Math.max(ids.orders.length, 1)];

/** Issues a key, makes the calls with it, then revokes it. The key is never printed. */
async function asAgent(name, calls) {
  const agent = people.agents?.find((a) => a.name === name);
  if (!agent || ids.made.has(name) || ids.orders.length === 0) return;
  const issued = await api(`/api/agents/${agent.id}/keys`, { token });
  if (issued.status !== 201) throw new Error(`key: ${issued.status}`);
  const key = issued.json.key;
  try {
    for (const [what, path, body, method = "POST"] of calls) {
      const res = await api(path, { token: key.key, body, method });
      console.log(
        res.status === 202
          ? `${name} proposed ${what}`
          : `${name} could not propose ${what}: ${res.status} ${res.json?.error}`,
      );
    }
  } finally {
    await api(`/api/agents/${agent.id}/keys/${key.id}/revoke`, { token });
  }
}

const bot = people.agents?.find((a) => a.name === "Shift report bot");
if (bot && !ids.made.has("Shift report bot"))
  // Earlier runs added it as a Viewer, who can't propose.
  await api(`/api/agents/${bot.id}/roles`, {
    token,
    method: "PATCH",
    body: {
      scope: "site",
      site_id: d02.id,
      roles: ["Planner"],
      from: ["Viewer"],
    },
  });

const first = order(0);
await asAgent("Plant Copilot", [
  [
    "a schedule, shift and lead",
    `/api/work-orders/${first?.id}`,
    {
      scheduled_day: nextWeek,
      ...onShift,
      ...(dana ? { lead_id: dana.id } : {}),
      reason:
        "Bearing temperature has risen on the last three rounds; first slot next week with the bearing lead.",
      sources: [
        ...(first?.asset_id ? [{ kind: "asset", id: first.asset_id }] : []),
        ...(order(1) && order(1).id !== first?.id
          ? [{ kind: "work_order", id: order(1).id }]
          : []),
      ],
    },
    "PATCH",
  ],
  [
    "a title, description and estimate",
    `/api/work-orders/${order(1)?.id}`,
    {
      title: "Replace drive belt and check pulley alignment",
      description:
        "Belt shows glazing on the drive side. Check alignment after fitting.",
      estimated_hours: 3,
      reason:
        "Last two belts on this line lasted under a month; the work needs the alignment check.",
    },
    "PATCH",
  ],
  [
    "a priority",
    `/api/work-orders/${order(2)?.id}/priority`,
    {
      from: order(2)?.priority,
      to: order(2)?.priority === 1 ? 2 : (order(2)?.priority ?? 2) - 1,
      reason:
        "The spare unit is out for repair, so this line has no backup this week.",
    },
  ],
  ...(ids.asset
    ? [
        [
          "a new work order",
          `/api/sites/${d02.id}/work-orders`,
          {
            asset_id: ids.asset,
            title: "Inspect coupling for wear",
            work_type: "corrective",
            urgency: "high",
            reason: "Vibration readings doubled since the last PM.",
            sources: [{ kind: "asset", id: ids.asset }],
          },
        ],
      ]
    : []),
  [
    "a schedule that a person then changes",
    `/api/work-orders/${order(3)?.id}`,
    {
      scheduled_day: nextWeek,
      ...onShift,
      reason: "Fits the planned shutdown window next week.",
    },
    "PATCH",
  ],
]);

if (ids.orders.length > 0 && !ids.made.has("Plant Copilot")) {
  // A person's change after the proposal makes it stale.
  const priya = await api("/api/auth/sign-in", {
    body: {
      email: "priya.nair@example.test",
      password,
      client: "phone",
      device_id: "0b0a7c4e-5eed-4ba7-8c0d-10b000000572",
    },
  });
  if (priya.status === 200) {
    const moved = await api(`/api/work-orders/${order(3).id}`, {
      token: priya.json.token,
      method: "PATCH",
      body: { scheduled_day: workday(9), ...onShift },
    });
    console.log(
      `Priya Nair moved the scheduled date after it: ${moved.status}`,
    );
  }
}

await asAgent("Shift report bot", [
  [
    "an estimate",
    `/api/work-orders/${order(4)?.id}`,
    {
      estimated_hours: 2,
      reason:
        "Last night’s shift report says the job took two hours on the sister line.",
    },
    "PATCH",
  ],
]);
