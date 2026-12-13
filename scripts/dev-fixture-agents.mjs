#!/usr/bin/env node

// Outside agents (#571), on top of `dev-fixture.mjs`: a second site, the
// person an agent acts for, an Admin at D02 only, and three agents. Their
// keys are thrown away unread: issue a new one on the agent page to try one.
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
    sites: [{ site_id: d02.id, roles: ["Viewer"] }],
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
  // The answer's key is never printed or kept.
  const { agent } = added.json;
  if (revoke) {
    const keyId = agent.keys[0].id;
    await api(`/api/agents/${agent.id}/keys/${keyId}/revoke`, { token });
  }
  console.log(`Added agent ${request.name}${revoke ? ", key revoked" : ""}`);
}
