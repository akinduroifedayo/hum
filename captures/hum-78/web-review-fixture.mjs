import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const repo = process.cwd();
const require = createRequire(repo + "/package.json");
const { Pool } = require("pg");
const { createRecord, updateRecord, withActor } = await import(
  pathToFileURL(repo + "/packages/db/src/index.ts").href
);
const { hashPassword } = await import(
  pathToFileURL(repo + "/apps/server/src/passwords.ts").href
);
const db = new Pool({ connectionString: "postgres://hum@127.0.0.1:54513/hum_dev" });
const server = "http://127.0.0.1:40513";

async function request(path, body, token) {
  const reply = await fetch(server + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
  assert(reply.ok, path + " HTTP " + reply.status);
  return await reply.json();
}

try {
  const site = (await db.query("SELECT id, organisation_id FROM site WHERE code = 'FRP'")).rows[0];
  assert(site);
  const qa = (await db.query("SELECT id FROM person WHERE organisation_id = $1 AND name = $2", [site.organisation_id, "Foundation QA"])).rows[0];
  assert(qa);

  async function actor(name, role, email) {
    const password = randomBytes(32).toString("base64url");
    const passwordHash = await hashPassword(password);
    const profile = await withActor(db, qa.id, async (tx) => {
      const person = await createRecord(tx, "person", { organisation_id: site.organisation_id, name, company_role: role });
      await createRecord(tx, "login", { organisation_id: site.organisation_id, person_id: person.id, email, password_hash: passwordHash });
      return person;
    });
    const session = await request("/api/auth/sign-in", { email, password, client: "phone", device_id: randomUUID() });
    assert(session.token);
    return { id: profile.id, token: session.token };
  }
  const admin = await actor("Avery Server", "Admin", "avery-server@example.invalid");
  const planner = await actor("Jordan Device", "Planner", "jordan-device@example.invalid");

  const location = await withActor(db, admin.id, (tx) =>
    createRecord(tx, "location", { site_id: site.id, name: "Review Test Bay" })
  );
  const fixtures = [
    { name: "Mixer conflict 01", kind: "conflict" },
    { name: "Mixer conflict 02", kind: "conflict" },
    { name: "Mixer conflict 03", kind: "conflict" },
    { name: "Retired Review Pump 01", kind: "late" },
    { name: "Retired Review Pump 02", kind: "late" },
  ];
  for (const { name, kind } of fixtures) {
    const asset = await withActor(db, admin.id, (tx) =>
      createRecord(tx, "asset", { site_id: site.id, location_id: location.id, name })
    );
    const field = kind === "late" ? "make" : "model";
    const base = (await db.query("SELECT field_versions FROM asset WHERE id = $1", [asset.id])).rows[0].field_versions[field] ?? 0;
    if (kind === "conflict") {
      await withActor(db, admin.id, (tx) =>
        updateRecord(tx, "asset", asset.id, { model: "Server Model S8" })
      );
    } else {
      await request("/api/assets/" + asset.id + "/retire", { reason: "Fixture decommissioned", children: "move_up", child_ids: [] }, admin.token);
    }
    const answer = await request("/api/sync/push", {
      changes: [{
        change_id: randomUUID(),
        site_id: site.id,
        made_at: new Date().toISOString(),
        table: "asset",
        record_id: asset.id,
        op: "update",
        fields: { [field]: kind === "late" ? "Device make P5" : "Device Model D6" },
        base: { [field]: base },
      }],
    }, planner.token);
    const receipt = answer.receipts[0];
    assert.equal(receipt.outcome, kind);
    console.log(name + " · " + receipt.outcome);
  }
} finally {
  await db.end();
}
