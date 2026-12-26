// Invented data, saved through Hum's own server where it has a way to.
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { REPO, say, sync } from "./lib.mjs";

const lists = (setting) =>
  Object.fromEntries(Object.entries(setting.lists).map(([type, three]) => [type,
    Object.fromEntries(Object.entries(three).map(([which, list]) => [which,
      list.map((e) => ({ key: e.key, name: e.name, retired: e.retired_at !== null }))]))]));

export async function seed(db, hum) {
  say("$ node scripts/dev-fixture.mjs   (the repo's sample company, as hum_app)");
  say(execFileSync("node", ["scripts/dev-fixture.mjs"], {
    cwd: REPO, encoding: "utf8",
    env: { ...process.env, HUM_URL: hum.base, DATABASE_URL: db.url("hum_app") },
  }).trim());
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const site = (await one("SELECT id FROM site WHERE code = 'D02'")).id;
  const line = await one("SELECT id FROM location WHERE name = 'Line 3'");
  const motor = await one("SELECT id FROM asset WHERE name = 'Drive Motor M-304'");
  const fan = await one("SELECT id FROM asset WHERE name = 'Cooling Fan F-304'");
  const wo = (await one("SELECT id FROM work_order WHERE title = 'Replace bearing on M-304'")).id;

  // Close-out lists: Hum's defaults saved at one site, the site's own at another.
  const other = (await hum.api("ada.admin", "POST", "/api/sites", { name: "Example Plant 03", code: "D03", time_zone: "UTC", currency: "USD" }));
  const otherId = other.site?.id ?? other.id;
  for (const [id, custom] of [[otherId, false], [site, true]]) {
    const at = `/api/sites/${id}/close-out-settings`;
    const read = await hum.api("ada.admin", "GET", at);
    const body = { version: read.version, rules: read.rules, lists: lists(read) };
    if (custom) body.lists.corrective.remedy.push({ key: null, name: "Fitted a new guard", retired: false });
    await hum.api("ada.admin", "PUT", at, body);
  }

  // Time categories with multipliers.
  const labour = (await hum.api("ada.admin", "GET", `/api/sites/${site}/labour`)).setting;
  await hum.api("ada.admin", "PUT", `/api/sites/${site}/labour`, {
    version: labour.version, labour_cost_open: true,
    categories: [
      ...labour.categories.map((c) => ({ key: c.key, name: c.name, multiplier: c.multiplier, retired: false })),
      { key: null, name: "Weekend call-out", multiplier: "2.25", retired: false },
    ],
  });

  // A route whose stops carry checklists.
  const step = (kind, title, extra = {}) => ({ section: "", kind, title, required: true, reading_min: null, reading_max: null, reading_unit: null, ...extra });
  await hum.api("priya.nair", "POST", `/api/sites/${site}/routes`, {
    location_id: line.id, title: "Line 3 weekly round", interval_days: 7, start_on: "2027-01-04", lead_days: 2,
    checkpoints: [
      { asset_id: motor.id, checklist: [step("pass_fail", "Guard in place"), step("reading", "Bearing temperature", { reading_min: 10, reading_max: 80, reading_unit: "C" })] },
      { asset_id: fan.id, checklist: [step("note", "Anything unusual")] },
    ],
  });

  // An AI close-out draft, from a recording sent as a phone sends it. The
  // provider is the repo's own development fake.
  await hum.api("ada.admin", "PATCH", `/api/sites/${site}/ai/features`, { feature: "structured_close_out", on: true });
  await hum.api("dana.reyes", "POST", `/api/work-orders/${wo}/start`, { from: "scheduled" });
  const bytes = randomBytes(6000);
  const media = randomUUID();
  const pushed = await hum.api("dana.reyes", "POST", "/api/sync/push", { changes: [{
    change_id: randomUUID(), table: "media", record_id: media, site_id: site, op: "create",
    fields: { work_order_id: wo, kind: "recording", mime_type: "audio/mp4", byte_size: bytes.length, part_size: 65536, part_count: 1, duration_ms: 42000, digest: sync.mediaDigest([sync.sha256(bytes)]) },
    base: {}, made_at: new Date().toISOString(),
  }] });
  if (pushed.receipts[0].outcome !== "applied") throw new Error(JSON.stringify(pushed));
  await hum.api("dana.reyes", "PUT", `/api/media/${media}/parts/0`, new Uint8Array(bytes), { "x-hum-part-sha256": Buffer.from(sync.sha256(bytes)).toString("hex") });
  for (let i = 0; ; i++) {
    const draft = await one("SELECT state, proposal FROM closeout_draft WHERE id = $1", [wo]);
    if (draft?.state === "ready") { say(`AI draft ready: ${JSON.stringify(draft.proposal)}`); break; }
    if (i > 100) throw new Error(`no draft: ${JSON.stringify(draft)}`);
    await new Promise((r) => setTimeout(r, 100));
  }

  // The close-out a technician types: problem, cause, remedy, parts and note.
  const saved = await hum.api("dana.reyes", "PATCH", `/api/work-orders/${wo}/close-out`, {
    problem: { key: "leaking", text: "Leaking" }, cause: { key: "other", text: "Hose rubbed on the guard" },
    remedy: { key: "replaced", text: "Replaced part" }, parts_used: [{ name: "6 mm push-in fitting", quantity: 2 }], note: "Tested at 6 bar",
  });
  say(`close-out saved: ${JSON.stringify(saved.closeout)}`);
}
