#!/usr/bin/env node

// Outside agents (#571), on top of `dev-fixture.mjs`: a second site, the
// person an agent acts for, an Admin at D02 only, and three agents. Their
// keys are thrown away unread: issue a new one on the agent page to try one.
// Then proposals for D02 (#572), each made with a key issued for it, kept in
// memory and revoked when done. Then direct-write grants and read-only (#573).
// Then asset, location and triage proposals and grants (#575).
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";

const { createRecord, updateRecord, withActor } = await import(
  "../packages/db/src/index.ts"
);
const { hashPassword } = await import("../apps/server/src/passwords.ts");

const server = process.env.HUM_URL ?? "http://localhost:4000";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://hum@127.0.0.1:54329/hum_dev";
const password = "sample dev password 155";

async function api(path, { token, body, method = "POST", requestId } = {}) {
  const res = await fetch(`${server}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(requestId ? { "x-hum-request-id": requestId } : {}),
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
      const res = await api(path, {
        token: key.key,
        body,
        method,
        requestId: randomUUID(),
      });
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

// Direct-write grants and read-only (#573). Plant Copilot gets two grants at
// D02 and none at FW1, writes under them at D02 and proposes at FW1, so Sol
// Park (Admin at D02 only) sees its D02 activity and not the FW1 entry.
// Parts Sync is read-only with a proposal still waiting.
const latest = (
  await api(`/api/people?site=${d02.id}`, { token, method: "GET" })
).json;
const agentNamed = (name) => latest.agents?.find((a) => a.name === name);
const detailOf = async (agent) =>
  (await api(`/api/agents/${agent.id}`, { token, method: "GET" })).json;

/** Like `asAgent`, for a run that may write directly. The key is never printed. */
async function withKey(agent, calls) {
  const issued = await api(`/api/agents/${agent.id}/keys`, { token });
  if (issued.status !== 201) throw new Error(`key: ${issued.status}`);
  const key = issued.json.key;
  try {
    for (const [what, path, body, method = "POST"] of calls) {
      const res = await api(path, {
        token: key.key,
        body,
        method,
        requestId: randomUUID(),
      });
      console.log(
        res.json?.written
          ? `${agent.name} wrote ${what} under grant`
          : res.status === 202
            ? `${agent.name} proposed ${what}`
            : `${agent.name} could not change ${what}: ${res.status} ${res.json?.error}`,
      );
    }
  } finally {
    await api(`/api/agents/${agent.id}/keys/${key.id}/revoke`, { token });
  }
}

const copilot = agentNamed("Plant Copilot");
const copilotDetail = copilot ? await detailOf(copilot) : null;
const hadGrants =
  copilotDetail?.grants?.some((g) => g.grants.length > 0) ?? true;
if (copilot && !hadGrants && ids.orders.length > 0) {
  const fw1Order = await (async () => {
    const pool = new pg.Pool({ connectionString: databaseUrl });
    try {
      const admin = (
        await pool.query(
          "SELECT id FROM person WHERE company_role = 'Admin' ORDER BY created_at LIMIT 1",
        )
      ).rows[0].id;
      return await withActor(pool, admin, async (tx) => {
        const found = await tx.client.query(
          "SELECT id FROM work_order WHERE site_id = $1 AND title = $2",
          [fw1.id, "Check conveyor guard fixings"],
        );
        if (found.rowCount > 0) return found.rows[0].id;
        const hall = await createRecord(tx, "location", {
          site_id: fw1.id,
          name: "Assembly Hall",
          parent_id: null,
        });
        const conveyor = await createRecord(tx, "asset", {
          site_id: fw1.id,
          name: "Infeed Conveyor C-12",
          location_id: hall.id,
          parent_id: null,
        });
        const now = new Date();
        const made = await createRecord(tx, "work_order", {
          site_id: fw1.id,
          asset_id: conveyor.id,
          location_id: hall.id,
          title: "Check conveyor guard fixings",
          work_type: "corrective",
          estimated_hours: 1,
          status: "approved",
          urgency: "normal",
          priority: 3,
          target_from: now,
          finish_by: new Date(now.getTime() + 7 * 86_400_000),
        });
        await updateRecord(tx, "work_order", made.id, { status: "planned" });
        return made.id;
      });
    } finally {
      await pool.end();
    }
  })();

  for (const action of ["planWorkOrders", "editWorkOrders"]) {
    const given = await api(`/api/agents/${copilot.id}/grants`, {
      token,
      method: "PUT",
      body: { site_id: d02.id, action, on: true },
    });
    console.log(`Gave Plant Copilot ${action} at D02: ${given.status}`);
  }

  const target = order(5);
  await withKey(copilot, [
    [
      "an estimate and schedule",
      `/api/work-orders/${target.id}`,
      {
        estimated_hours: 4,
        scheduled_day: workday(3),
        ...onShift,
        reason: "The overhaul kit arrives on Monday; four hours with the kit.",
      },
      "PATCH",
    ],
    [
      "an estimate at FW1",
      `/api/work-orders/${fw1Order}`,
      {
        estimated_hours: 1.5,
        reason: "Two guards need new fixings, not one.",
      },
      "PATCH",
    ],
  ]);

  // A person changes one written field; the other keeps its grant line.
  const priya = await api("/api/auth/sign-in", {
    body: {
      email: "priya.nair@example.test",
      password,
      client: "phone",
      device_id: "0b0a7c4e-5eed-4ba7-8c0d-10b000000573",
    },
  });
  if (priya.status === 200) {
    const changed = await api(`/api/work-orders/${target.id}`, {
      token: priya.json.token,
      method: "PATCH",
      body: { estimated_hours: 5 },
    });
    console.log(`Priya Nair changed the written estimate: ${changed.status}`);
  }
}

// Parts Sync: a Planner here (the Design sample is a Storekeeper, who can't
// propose), so its waiting proposal shows the paused note.
if (!agentNamed("Parts Sync") && ids.orders.length > 0) {
  const added = await api("/api/agents", {
    token,
    body: {
      name: "Parts Sync",
      acts_for_id: null,
      sites: [{ site_id: d02.id, roles: ["Planner"] }],
      company_role: null,
    },
  });
  if (added.status !== 201) throw new Error(`agent: ${added.status}`);
  const parts = added.json.agent;
  console.log("Added agent Parts Sync");
  await withKey(parts, [
    [
      "an estimate",
      `/api/work-orders/${order(6).id}`,
      {
        estimated_hours: 1,
        reason: "The spare bearings are already kitted in the store.",
      },
      "PATCH",
    ],
  ]);
  const paused = await api(`/api/agents/${parts.id}/read-only`, {
    token,
    method: "PUT",
    body: { on: true },
  });
  console.log(`Switched Parts Sync to read-only: ${paused.status}`);
}

// Assets, locations and requests (#575). Plant Copilot proposes one of each
// new kind and each triage decision at D02, then gets the two grants and
// writes an asset and a location change directly. Priya Nair decides one
// request by hand while its triage proposal waits, so that one closes.
const ran575 = await (async () => {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    const found = await pool.query(
      "SELECT 1 FROM agent_proposal WHERE kind = 'triage' LIMIT 1",
    );
    if (found.rowCount > 0) return null;
    const locations = (
      await pool.query(
        `SELECT id FROM location WHERE site_id = $1 AND deleted_at IS NULL
         ORDER BY code LIMIT 2`,
        [d02.id],
      )
    ).rows.map((r) => r.id);
    const asset = (
      await pool.query(
        `SELECT id, location_id FROM asset WHERE site_id = $1
           AND deleted_at IS NULL AND state <> 'retired'
         ORDER BY code LIMIT 2`,
        [d02.id],
      )
    ).rows;
    if (locations.length < 2 || asset.length < 2) return null;
    // Five requests sent by the public form, nobody signed in.
    const hash = () => createHash("sha256").update(randomUUID()).digest("hex");
    const requests = [];
    for (const description of [
      "Guard on the labeller is loose and rattles at speed",
      "Oil drip under the capper gearbox",
      "Same oil drip under the capper, getting worse",
      "Light flickers over the packing bench",
      "Floor drain by the washdown bay is slow",
    ]) {
      const id = randomUUID();
      await withActor(pool, `request:${id}`, (tx) =>
        createRecord(tx, "request", {
          id,
          site_id: d02.id,
          asset_id: asset[0].id,
          location_id: asset[0].location_id,
          description,
          token_hash: hash(),
          device_hash: hash(),
          ip_hash: hash(),
        }),
      );
      requests.push(id);
    }
    return { locations, assets: asset.map((a) => a.id), requests };
  } finally {
    await pool.end();
  }
})();

if (copilot && ran575 && ids.orders.length > 0) {
  const { locations, assets, requests } = ran575;
  const [approve, merge, reject, decidedByHand, granted] = requests;
  const why = (reason) => ({ reason });
  await withKey(copilot, [
    [
      "a new asset",
      `/api/sites/${d02.id}/assets`,
      {
        id: randomUUID(),
        name: "Labeller L-4",
        location_id: locations[0],
        make: "Krones",
        ...why("The new labeller was fitted on Line 2 last week."),
      },
    ],
    [
      "an asset's nameplate",
      `/api/assets/${assets[0]}`,
      {
        make: "SKF",
        serial_number: "SN-40211",
        ...why("The nameplate photo from the last round shows a new serial."),
      },
      "PATCH",
    ],
    [
      "a new location",
      `/api/sites/${d02.id}/locations`,
      {
        id: randomUUID(),
        name: "Washdown Bay",
        parent_id: locations[0],
        ...why("Requests keep naming the washdown bay, which has no location."),
      },
    ],
    [
      "a location's name",
      `/api/locations/${locations[0]}`,
      {
        name: "Packing Hall North",
        ...why("The plant map renamed it at the last layout change."),
      },
      "PATCH",
    ],
    [
      "a request approve",
      `/api/requests/${approve}/decision`,
      {
        kind: "approve",
        title: "Refit labeller guard",
        work_type: "corrective",
        urgency: "high",
        ...why("A loose guard at speed is a safety risk."),
      },
    ],
    [
      "a request merge",
      `/api/requests/${merge}/decision`,
      {
        kind: "merge",
        work_order_id: order(0).id,
        ...why("The open work order already covers this machine."),
      },
    ],
    [
      "a request reject",
      `/api/requests/${reject}/decision`,
      {
        kind: "reject",
        requester_reason: "The lighting contractor has this on their list.",
        ...why("Building lighting is not on the maintenance plan."),
      },
    ],
    [
      "a request approve a person then decides",
      `/api/requests/${decidedByHand}/decision`,
      {
        kind: "approve",
        title: "Clear washdown floor drain",
        work_type: "corrective",
        ...why("Standing water by the washdown bay is a slip risk."),
      },
    ],
  ]);

  // A person decides one request by hand: its waiting proposal closes.
  const priya = await api("/api/auth/sign-in", {
    body: {
      email: "priya.nair@example.test",
      password,
      client: "phone",
      device_id: "0b0a7c4e-5eed-4ba7-8c0d-10b000000575",
    },
  });
  if (priya.status === 200) {
    const decided = await api(`/api/requests/${decidedByHand}/decision`, {
      token: priya.json.token,
      body: {
        kind: "approve",
        work_order_id: randomUUID(),
        title: "Clear washdown floor drain",
        work_type: "corrective",
        urgency: "normal",
      },
    });
    console.log(`Priya Nair approved a request by hand: ${decided.status}`);
  }

  for (const action of ["editAssetsAndLocations", "triageRequests"]) {
    const given = await api(`/api/agents/${copilot.id}/grants`, {
      token,
      method: "PUT",
      body: { site_id: d02.id, action, on: true },
    });
    console.log(`Gave Plant Copilot ${action} at D02: ${given.status}`);
  }
  await withKey(copilot, [
    [
      "an asset's model",
      `/api/assets/${assets[1]}`,
      {
        model: "Series 4 rebuild",
        ...why("The rebuild report lists the new model number."),
      },
      "PATCH",
    ],
    [
      "a location's name",
      `/api/locations/${locations[1]}`,
      {
        name: "Goods In",
        ...why("The plant map names it Goods In since the layout change."),
      },
      "PATCH",
    ],
    [
      "a request reject",
      `/api/requests/${granted}/decision`,
      {
        kind: "reject",
        requester_reason: "This was fixed on the night shift.",
        ...why("The night shift log shows the drain cleared."),
      },
    ],
  ]);
}
