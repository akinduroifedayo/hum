// Two late jobs whose titles look the same: ordinary spaces, and U+00A0, around the dot.
import { randomUUID } from "node:crypto"; import { createRequire } from "node:module"; import { readFileSync } from "node:fs";
const [checkout, url, file] = process.argv.slice(2); const pg = createRequire(`${checkout}/apps/server/package.json`)("pg"); const { createRecord, withActor } = await import(`${checkout}/packages/db/src/index.ts`);
const pool = new pg.Pool({ connectionString: url }); const s = JSON.parse(readFileSync(file, "utf8"));
for (const title of ["Replace seal · North line", "Replace seal\u00a0·\u00a0North line"]) console.log(JSON.stringify(title), (await withActor(pool, s.people.Priya, (tx) => createRecord(tx, "work_order", { id: randomUUID(), site_id: s.sites.D02, asset_id: s.asset["Line 3"], lead_id: s.people.Dana, title, work_type: "corrective", urgency: "normal", priority: 3, status: "approved", target_from: new Date(Date.now() - 4e8).toISOString(), finish_by: new Date(Date.now() - 864e5).toISOString() }))).code);
await pool.end();
