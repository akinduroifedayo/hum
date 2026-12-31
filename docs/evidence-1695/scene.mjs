// The same invented seal repair on one checkout, and its Similar past fixes panel in three states.
//   node docs/evidence-1695/scene.mjs <web address> <PostgreSQL port> <folder for the output>
// Run it from the root of a checkout, against a fresh `hum-verify start` (see README.md here).
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
const require = createRequire(`${process.cwd()}/apps/server/package.json`);
const pg = require("pg");
const { chromium } = require("playwright");
const [, , web, port, out] = process.argv;
const pool = new pg.Pool({ connectionString: `postgres://hum@127.0.0.1:${port}/hum_dev` });
const q = async (s, v) => (await pool.query(s, v)).rows;
const [{ id: site }] = await q("SELECT id FROM site WHERE code='D02'");
const [{ id: ada }] = await q("SELECT person_id AS id FROM login WHERE email='ada.admin@example.test'");
const [asset] = await q("SELECT id, location_id FROM asset WHERE name='Drive Motor M-304'");
const c = await pool.connect();
await c.query("BEGIN; SET LOCAL session_replication_role = replica");
await c.query("SELECT set_config('hum.actor',$1,true)", [ada]);
await c.query("DELETE FROM work_order_closeout WHERE id IN (SELECT id FROM work_order WHERE asset_id=$1)", [asset.id]);
await c.query("UPDATE work_order SET deleted_at=now() WHERE site_id=$1 AND status IN ('complete','closed')", [site]);
let n = 8820;
const job = async (daysAgo, title, status, problem, remedy, parts) => {
  const id = randomUUID(), at = new Date(Date.now() - daysAgo * 864e5);
  await c.query(`INSERT INTO work_order (id,site_id,code,asset_id,location_id,title,work_type,status,status_since,urgency,priority,target_from,finish_by,assignee_ids,created_by)
    VALUES ($1,$2,$3,$4,$5,$6,'breakdown',$7,$8,'normal',3,$8,$8,'[]',$9)`, [id, site, `WO-${++n}`, asset.id, asset.location_id, title, status, at, ada]);
  await c.query("INSERT INTO work_order_closeout (id,site_id,problem,remedy,parts_used) VALUES ($1,$2,$3,$4,$5)",
    [id, site, problem && JSON.stringify(problem), remedy && JSON.stringify({ key: "other", text: remedy }), JSON.stringify(parts)]);
  return id;
};
const leak = { key: "leaking", text: "Leaking" }, seal = [{ name: "Shaft seal", quantity: 1 }];
const ids = {
  seal: await job(90, "Oil under the motor", "closed", leak, "Replaced", seal),
  a: await job(30, "Loose guard", "closed", null, "Tightened", []),
  b: await job(20, "Noisy fan", "closed", { key: "noisy", text: "Noisy" }, "Cleaned", seal),
  c: await job(10, "Trips on start", "closed", null, "Adjusted", []),
  open: await job(0, "Motor leaking again", "in_progress", leak, null, []),
};
await c.query("COMMIT"); c.release();
const browser = await chromium.launch(); const ctx = await browser.newContext({ baseURL: web, viewport: { width: 1280, height: 1400 }, deviceScaleFactor: 2, colorScheme: "light" });
const page = await ctx.newPage(); await page.goto("/");
await page.locator('input[type=email]').fill("ada.admin@example.test"); await page.locator('input[type=password]').fill("sample dev password 155"); await page.keyboard.press("Enter");
await page.waitForFunction(() => !document.querySelector("input[type=password]"));
const api = (method, path, body) => page.evaluate(async ([method, path, body]) => {
  const r = await fetch(path, { method, headers: { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) });
  const t = await r.text(); if (!r.ok) throw new Error(`${path} ${r.status} ${t.slice(0, 300)}`); return JSON.parse(t); }, [method, path, body]);
const ai = await api("GET", `/api/sites/${site}/ai`);
await api("POST", `/api/sites/${site}/ai/provider`, { version: ai.version, mode: "local", profile_id: "stub" });
mkdirSync(out, { recursive: true });
const at = `/api/work-orders/${ids.open}/similar-fixes`;
// Ids and times differ between two installs, so they are taken out of what is compared.
const same = (value) => JSON.stringify(value, null, 1)
  .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (id) => Object.entries(ids).find(([, v]) => v === id)?.[0] ?? "id")
  .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time");
const seen = {};
const shoot = async (state) => {
  await page.goto(`/?work-order=${ids.open}&site=${site}`);
  await page.waitForSelector(".nq-similar ul li");
  await page.waitForTimeout(3300);
  await page.locator(".nq-similar").screenshot({ path: `${out}/${state}.png` });
  seen[state] = {
    panel: (await page.locator(".nq-similar").innerText()).replace(/\s+/g, " ").replace(/\d\d:\d\d/, "HH:MM"),
    list: await api("GET", at), summary: await api("GET", `${at}/summary`),
  };
  console.log(`[${state}] ${seen[state].panel}`);
};
const problem = (id, value) => pool.query(`BEGIN; SET LOCAL session_replication_role = replica;
  UPDATE work_order_closeout SET problem = '${JSON.stringify(value)}' WHERE id = '${id}'; COMMIT`);
await shoot("one-match");
await problem(ids.b, leak);
await shoot("two-matches");
const now = await api("GET", `/api/sites/${site}/ai`);
await api("POST", `/api/sites/${site}/ai/provider`, { version: now.version, mode: "off" });
await shoot("ai-off");
writeFileSync(`${out}/answers.json`, `${same(seen)}\n`);
await pool.end(); await browser.close();
