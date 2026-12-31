// Names that hold a middle dot and a field label. Usage: node seed-delta.mjs <checkout> <database-url> <seed.json>
import { randomUUID } from "node:crypto"; import { createRequire } from "node:module"; import { readFileSync, writeFileSync } from "node:fs";
const [checkout, url, file] = process.argv.slice(2); const pg = createRequire(`${checkout}/apps/server/package.json`)("pg");
const { createRecord, withActor } = await import(`${checkout}/packages/db/src/index.ts`);
const pool = new pg.Pool({ connectionString: url }); const seed = JSON.parse(readFileSync(file, "utf8")); const { D02 } = seed.sites, { Ada, Priya, Marco } = seed.people; const DAY = 86400e3;
const org = (await pool.query("SELECT organisation_id o FROM site WHERE id=$1", [D02])).rows[0].o; const d = {};
await withActor(pool, Ada, async (tx) => { const loc = async (name) => (await createRecord(tx, "location", { site_id: D02, name })).id, ast = async (name, l) => (await createRecord(tx, "asset", { site_id: D02, name, location_id: l })).id;
  d.loc = await loc("Hall · Assigned to: Dana"); d.plainLoc = await loc("Hall"); d.asset = await ast("Pump · Location: Hall", d.loc); d.otherHere = await ast("Fan in the dotted hall", d.loc); d.plainAsset = await ast("Pump", d.plainLoc);
  d.person = (await createRecord(tx, "person", { organisation_id: org, name: "Dana" })).id; await createRecord(tx, "site_member", { site_id: D02, person_id: d.person, roles: ["Technician"] }); });
const job = (title, asset_id, lead_id, late = true) => withActor(pool, Priya, (tx) => createRecord(tx, "work_order", { id: randomUUID(), site_id: D02, asset_id, lead_id, title, work_type: "corrective", urgency: "normal", priority: 3, status: "approved", target_from: new Date(Date.now() - 5 * DAY).toISOString(), finish_by: new Date(Date.now() + (late ? -1 : 9) * DAY).toISOString() }));
await job("DOT all three, one", d.asset, d.person); await job("DOT all three, two", d.asset, d.person); await job("DOT all three, not late", d.asset, d.person, false);
await job("DOT asset and place, Marco", d.asset, Marco); await job("DOT place and Dana", d.otherHere, d.person); await job("DOT place only", d.otherHere, Marco);
await job("DOT Dana only", seed.asset["Dock Leveller DL-1"], d.person); await job("DOT plain Pump in plain Hall, Dana", d.plainAsset, d.person); await job("DOT plain Pump, Dana Reyes", d.plainAsset, seed.people.Dana);
seed.dots = d; writeFileSync(file, JSON.stringify(seed, null, 1)); await pool.end(); console.log(d);
