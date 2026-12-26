// The quiet rules after a restore, together with settling it in the web (#1487).
//   HUM_PG_BIN=<folder with initdb and pg_ctl> node quiet-combined.mjs <hum tree> <web build> <file for this run's secrets>
// Fills a Hum with invented data, exports it, restores the package with Hum's
// own loader, and runs Hum's own server on the result with its real sweeps.
// Mail, push and AI go to fakes here, which keep recipient, kind and time only.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import { createRequire } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import tls from "node:tls";
import { pathToFileURL } from "node:url";

const [tree, WEB, SECRETS] = process.argv.slice(2);
delete process.env.DATABASE_URL; // only throwaway clusters
process.setMaxListeners(40);
const app = join(tree, "apps/server");
const at = (path) => import(pathToFileURL(join(app, path)).href);
const pkg = createRequire(join(app, "package.json"));
const { createRecord, withActor } = await import(pathToFileURL(pkg.resolve("@hum/db")).href);
const { addDays, localClock } = await import(pathToFileURL(pkg.resolve("@hum/session")).href);
const pg = pkg("pg");
const { createAgentsService } = await at("src/agents.ts");
const { createAiService, parseAiConfig } = await at("src/ai.ts");
const { createAuthService } = await at("src/auth.ts");
const { createMailSetup } = await at("src/mail-setup.ts");
const { createNotificationsService } = await at("src/notification-inbox.ts");
const { createNotificationMailer } = await at("src/notification-mail.ts");
const { dispatchEvents } = await at("src/notifications.ts");
const { hashPassword } = await at("src/passwords.ts");
const { createPeopleService } = await at("src/people.ts");
const { createPmsService } = await at("src/pms.ts");
const { createPushService } = await at("src/push.ts");
const { loadRestore } = await at("src/restore-load.ts");
const { checkRestore } = await at("src/restore-reader.ts");
const { sweepStockAlerts } = await at("src/stock-replenishment.ts");
const { restoreDatabase } = await at("test/restore-db.ts");
const { exported, limits, server } = await at("test/restore-fixture.ts");
const { noonZone, startSyncHarness } = await at("test/sync-harness.ts");

/** never: f. restores: a to e. Both when left out. */
const JOB = process.env.JOB;
const work = mkdtempSync(join(tmpdir(), "hum-1487-quiet-"));
const secret = () => `Mill ${randomUUID()}`;
const PASSWORD = secret();
const keys = { mail: randomBytes(32).toString("base64"), ai: randomBytes(32).toString("base64"), relay: randomUUID() };
const ok = (value) => { assert.ok(!("error" in value) && value.ok !== false, JSON.stringify(value)); return value; };

// ------------------------------------------------------------------ fakes
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", join(work, "tls.key"), "-out", join(work, "tls.crt")], { stdio: "ignore" });
const cert = { key: readFileSync(join(work, "tls.key")), cert: readFileSync(join(work, "tls.crt")) };
const listen = (s) => new Promise((done) => s.listen(0, "127.0.0.1", () => done(s.address().port)));
const fakes = { mail: [], push: [], ai: [] };
const NAMES = {}; // address or device token -> who
let now = null; // the running install, to look a push's kind up
const now_ = () => new Date().toISOString();
const kindOf = (subject) =>
  [[/minimum/i, "stock_below_minimum"], [/^Join /, "invitation"], [/^Reset /, "password_reset"], [/full export/i, "full_export"], [/test/i, "test"]].find(([re]) => re.test(subject))?.[1] ?? "other";
const header = (lines) => {
  const from = lines.findIndex((l) => /^subject:/i.test(l));
  let text = lines[from]?.replace(/^subject:\s*/i, "") ?? "";
  for (let i = from + 1; /^[ \t]/.test(lines[i] ?? ""); i++) text += lines[i];
  return text.replace(/\?=\s*=\?utf-8\?q\?/gi, "").replace(/=\?utf-8\?q\?(.*?)\?=/gi, (_, q) => q.replaceAll("_", " ").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(Number.parseInt(h, 16)))).replace(/=\?utf-8\?b\?(.*?)\?=/gi, (_, b) => Buffer.from(b, "base64").toString());
};
const smtp = (over) => (socket) => {
  socket.on("error", () => {});
  let data = null;
  let to = "";
  socket.write("220 fake.example.test\r\n");
  createInterface({ input: socket, crlfDelay: Infinity }).on("line", (line) => {
    if (data) {
      if (line !== ".") return void data.push(line);
      fakes.mail.push({ over, to: NAMES[to] ?? "someone else", kind: kindOf(header(data)), at: now_() });
      data = null;
      return void socket.write("250 taken\r\n");
    }
    if (line.startsWith("EHLO")) socket.write("250-fake.example.test\r\n250 AUTH PLAIN\r\n");
    else if (line.startsWith("AUTH")) socket.write("235 fine\r\n");
    else if (line.startsWith("RCPT TO:")) { to = line.match(/<(.*?)>/)[1]; socket.write("250 fine\r\n"); }
    else if (line === "DATA") { data = []; socket.write("354 go on\r\n"); }
    else if (line === "QUIT") socket.end("221 bye\r\n");
    else socket.write("250 fine\r\n");
  }).on("error", () => {});
};
const ports = {
  signedIn: await listen(tls.createServer(cert, smtp("Eastmill"))),
  open: await listen(net.createServer(smtp("Kiln End"))),
  relay: await listen(https.createServer(cert, async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    const { token, wake_id } = JSON.parse(body);
    const one = { to: NAMES[token] ?? "someone else", kind: "?", at: now_() };
    fakes.push.push(one);
    res.writeHead(200, { "x-hum-wake-receipt": "1" }).end("{}");
    one.kind = (await now.rows("SELECT n.kind FROM push_wake w JOIN notification n ON n.id=w.notification_id WHERE w.id=$1", [wake_id]))[0]?.kind ?? "unknown";
  })),
  ai: await listen(https.createServer(cert, (req, res) => { fakes.ai.push({ path: req.url, at: now_() }); res.end("{}"); })),
};
const profile = (id, label) => ({ id, label, base_url: `https://localhost:${ports.ai}`, check_path: "/check", request_path: "/ask", no_training: true });
const aiConfig = { providers: [profile("other", "Other AI"), profile("sample", "Sample AI")] };
writeFileSync(join(work, "ai.json"), JSON.stringify(aiConfig));

// ------------------------------------------------------------------ source
const start = new Date();
const zone = noonZone(start);
const today = localClock(start, zone).day;
const ids = {};
const PART = {}; // name -> { site, bin }
const publicUrl = "http://127.0.0.1:6400";
const services = (pool) => {
  const auth = createAuthService({ pool });
  const secretKey = Buffer.from(keys.mail, "base64");
  return {
    people: createPeopleService({ pool, auth, accountMail: { secretKey, publicUrl } }),
    agents: createAgentsService({ pool }),
    mail: createMailSetup({ pool, secretKey, sendTest: async () => null }),
    ai: createAiService({ pool, config: parseAiConfig(aiConfig, { HUM_AI_SECRET_KEY: keys.ai }), fetch: async () => new Response(null, { status: 200 }) }),
  };
};
/** What each part holds, and what the PM already due needs of it. Every minimum is 5, every maximum 10. */
const EAST = { "Low A": [2], "Low B": [2], "Low still": [2], "Quiet A": [8, 4], "Quiet B": [8, 4], "Quiet still": [8, 4], High: [9] };
const KILN = { "Kiln low": [2], "Kiln quiet": [8, 4] };

async function seed(h) {
  const { pool, admin } = h;
  const { people, agents, mail, ai } = services(pool);
  const oda = await h.person("Oda Brandt");
  const bo = await h.person("Bo Berg");
  const nia = await h.person("Nia Falk");
  const east = (await h.createSite("Eastmill", [oda, bo, nia], ["Storekeeper"], zone)).id;
  const kiln = (await h.createSite("Kiln End", [oda], ["Planner", "Storekeeper"], zone)).id;
  const nord = (await h.createSite("Nordhall Works", [oda], ["Technician"], zone)).id;
  // Oda also plans at Eastmill. Nia is a Technician who leads the crew: not one to tell of stock.
  await withActor(pool, admin, (tx) => tx.client.query("SELECT 1"));
  const roles = async (person, to, from) => ok(await people.changeRoles(admin, person, { scope: "site", site_id: east, roles: to, from }));
  await roles(oda, ["Planner", "Storekeeper"], ["Storekeeper"]);
  await roles(nia, ["Technician"], ["Storekeeper"]);
  Object.assign(ids, { admin, oda, bo, nia, east, kiln, nord });
  await withActor(pool, admin, async (tx) => {
    for (const [id, code] of [[east, "EAST"], [kiln, "KILN"], [nord, "NORD"]]) await tx.client.query("UPDATE site SET code=$2 WHERE id=$1", [id, code]);
  });
  const settings = { host: "localhost", port: ports.signedIn, security: "tls", username: "mill", from_name: "Eastmill maintenance", from_address: "mill@example.test" };
  ok(await mail.save(admin, east, { ...settings, password: secret() }));
  ok(await mail.save(admin, nord, { ...settings, username: "nord", from_name: "Nordhall", password: secret() }));
  // No sign-in, so nothing is lost with the package: this one stays on.
  ok(await mail.save(admin, kiln, { host: "127.0.0.1", port: ports.open, security: "none", from_name: "Kiln", from_address: "kiln@example.test" }));
  for (const at of [east, nord]) ok(await ai.setProvider(admin, at, true, { version: 0, mode: "own_key", profile_id: "sample", secret: secret() }));
  for (const name of ["Gauge", "Relic"]) ok(await agents.add(admin, { name, acts_for_id: null, company_role: null, sites: [{ site_id: east, roles: ["Technician"] }] }));
  for (const [name, email] of [["Ines Mbeki", "ines"], ["Una Roth", "una"]]) ok(await people.add(admin, { name, email: `${email}@example.test`, company_role: null, sites: [{ site_id: east, roles: ["Technician"] }] }));
  Object.assign(NAMES, { "ada@example.test": "Ada", "oda.brandt@example.test": "Oda", "bo.berg@example.test": "Bo", "nia.falk@example.test": "Nia", "ines@example.test": "Ines", "una@example.test": "Una", "synthetic-phone-of-oda-source": "Oda", "synthetic-phone-of-oda-first-restore": "Oda", "synthetic-phone-of-oda-second-restore": "Oda" });

  const { rows: [{ organisation_id }] } = await pool.query("SELECT organisation_id FROM site WHERE id=$1", [east]);
  const stock = (site, parts) => withActor(pool, admin, async (tx) => {
    const has = async (table, name, more = {}) => (await tx.client.query(`SELECT id FROM ${table} WHERE site_id=$1 AND name=$2`, [site, name])).rows[0]?.id ?? (await createRecord(tx, table, { site_id: site, name, ...more })).id;
    const room = await has("storeroom", "Seal store");
    const rack = await has("storeroom_bin", "Rack 1", { storeroom_id: room });
    for (const [name, [on_hand]] of Object.entries(parts)) {
      const part = (await createRecord(tx, "part", { organisation_id, site_id: site, name, stock_unit: "each" })).id;
      const bin = (await createRecord(tx, "part_bin", { site_id: site, storeroom_id: room, bin_id: rack, part_id: part, on_hand, reserved: 0, on_order: 0 })).id;
      await createRecord(tx, "part_stock_target", { site_id: site, part_id: part, storeroom_id: room, minimum: 5, maximum: 10 });
      PART[name] = { site, part, bin };
    }
  });
  await withActor(pool, admin, async (tx) => {
    for (const person_id of [oda, bo, nia]) await createRecord(tx, "person_notification_setting", { organisation_id, person_id, choices: { stock_below_minimum: { email: true, push: true } } });
    await tx.client.query(
      `WITH s AS (INSERT INTO auth_session(organisation_id,person_id,device_id,client,token_hash)
         SELECT organisation_id,id,'phone-of-oda-source','phone',encode(sha256('phone-of-oda-source'),'hex') FROM person WHERE id=$1 RETURNING id,organisation_id,person_id)
       INSERT INTO push_device(organisation_id,person_id,auth_session_id,platform,token) SELECT organisation_id,person_id,id,'ios','synthetic-phone-of-oda-source' FROM s`, [oda]);
  });
  // Told in the source, its mail and push still waiting to go out.
  await stock(east, { "Old news": [1] });
  await sweepStockAlerts(pool);
  const push = createPushService({ pool, notifications: createNotificationsService({ pool }), relay: { send: async () => true } });
  await dispatchEvents(pool, { batch: 1000, mailer: createNotificationMailer({ secretKey: Buffer.from(keys.mail, "base64"), publicUrl }), enqueuePush: push.enqueue });
  // What no sweep of the source has seen.
  await stock(east, EAST);
  await stock(kiln, KILN);
  const planned = createPmsService(pool, () => Date.now() - 72 * 60 * 60 * 1000);
  for (const [site, parts] of [[east, EAST], [kiln, KILN]]) {
    const { asset, crew } = await withActor(pool, admin, async (tx) => {
      const place = await createRecord(tx, "location", { site_id: site, name: "Line 3" });
      const shift = await createRecord(tx, "site_shift", { site_id: site, name: "Long", start_time: "11:00", end_time: "08:00", rotation_kind: "weekly", days_of_week: [1, 2, 3, 4, 5, 6, 7], effective_on: "2026-01-01" });
      return {
        asset: (await createRecord(tx, "asset", { site_id: site, location_id: place.id, name: "Mixer pump" })).id,
        crew: (await createRecord(tx, "site_crew", { site_id: site, name: "Long crew", shift_id: shift.id, member_ids: JSON.stringify([site === east ? nia : oda]) })).id,
      };
    });
    for (const [name, [, needs]] of Object.entries(parts))
      if (needs) ok(await planned.save(oda, site, null, { asset_id: asset, title: `Service: ${name}`, mode: "fixed", interval_days: 30, lead_days: 0, start_on: addDays(today, -31), default_crew_id: crew, parts: [{ part_id: PART[name].part, quantity: needs }] }));
  }
}

// ------------------------------------------------------------------ a running install
const ROUND = Number(process.env.ROUND_MS ?? 60_000);
let port = Number(process.env.FIRST_PORT ?? 6400);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function run(name, url) {
  const log = join(work, `${name}.log`);
  const trace = join(work, `${name}.trace`);
  const out = openSync(log, "a");
  const mine = port++;
  const child = spawn(process.execPath, ["--import", join(import.meta.dirname, "trace.mjs"), "src/index.ts"], {
    cwd: app,
    stdio: ["ignore", out, out],
    env: { ...process.env, PORT: String(mine), DATABASE_URL: url, HUM_TRACE: trace, HUM_MAIL_SECRET_KEY: keys.mail, HUM_PUBLIC_URL: `http://127.0.0.1:${mine}`, HUM_AI_CONFIG: join(work, "ai.json"), HUM_AI_SECRET_KEY: keys.ai, HUM_PUSH_RELAY_URL: `https://localhost:${ports.relay}`, HUM_PUSH_RELAY_KEY: keys.relay, HUM_WEB_DIR: WEB, NODE_EXTRA_CA_CERTS: join(work, "tls.crt") },
  });
  process.once("exit", () => child.kill());
  const db = new pg.Pool({ connectionString: url, max: 3 });
  const one = {
    name, url: `http://127.0.0.1:${mine}`, log, trace, since: new Date(0),
    rows: async (sql, args) => (await db.query(sql, args)).rows,
    /** Waits for `n` more rounds of every minute sweep, then for what they queue to go out. */
    rounds: async (n) => {
      const seen = () => {
        const by = {};
        for (const [, , sweep] of readFileSync(trace, "utf8").matchAll(/^(\S+) round (\w+)$/gm)) by[sweep] = (by[sweep] ?? 0) + 1;
        return by;
      };
      const before = seen();
      const end = Date.now() + n * ROUND + 30_000;
      for (; ; await pause(200)) {
        const after = seen();
        if (Object.keys(after).length >= 10 && Object.keys(after).every((k) => after[k] - (before[k] ?? 0) >= n)) break;
        assert.ok(Date.now() < end, `${n} rounds: ${JSON.stringify(after)}`);
      }
      await pause(ROUND < 60_000 ? 3000 : 9000);
      return Object.keys(seen()).length;
    },
    stop: async () => { const ended = new Promise((done) => child.once("exit", done)); child.kill("SIGTERM"); await ended; await db.end(); },
  };
  now = one;
  for (const end = Date.now() + 40_000; !readFileSync(log, "utf8").includes("listening on"); await pause(100)) assert.ok(Date.now() < end && child.exitCode === null, readFileSync(log, "utf8"));
  return one;
}
async function restore(zip, version = server) {
  const target = await restoreDatabase();
  const client = await target.owner.connect();
  const check = await checkRestore(zip, version, limits);
  assert.ok(check.ok, JSON.stringify(check));
  ok(await loadRestore({ client, check, admin: { personId: ids.admin, passwordHash: await hashPassword(PASSWORD) }, restoreId: randomUUID() }));
  client.release();
  const url = target.url;
  await Promise.all([target.app.end(), target.owner.end(), target.admin.end()]);
  return url;
}
const restoredAt = async (hum) => { hum.since = (await hum.rows("SELECT restored_at FROM restore_completion"))[0].restored_at; };

// ------------------------------------------------------------------ what is counted
/** Rows made since the restore about each part's low stock. */
async function told(hum, names = Object.keys(PART)) {
  const { rows } = { rows: await hum.rows(
    `SELECT p.name, a.open, a.resolved,
       (SELECT count(*)::int FROM hum_event WHERE kind='stock_below_minimum' AND record_id=ANY(a.ids) AND created_at>$1) AS events,
       (SELECT coalesce(string_agg(split_part(w.name,' ',1), ' ' ORDER BY w.name),'') FROM notification_item i JOIN hum_event v ON v.id=i.event_id JOIN person w ON w.id=i.person_id WHERE v.record_id=ANY(a.ids) AND i.created_at>$1) AS inbox,
       (SELECT coalesce(string_agg(split_part(w.name,' ',1), ' ' ORDER BY w.name),'') FROM mail_delivery d JOIN person w ON w.id=d.recipient_person_id WHERE d.record_id=ANY(a.ids) AND d.created_at>$1) AS mail,
       (SELECT coalesce(string_agg(split_part(w.name,' ',1), ' ' ORDER BY w.name),'') FROM push_wake k JOIN notification n ON n.id=k.notification_id JOIN person w ON w.id=k.person_id WHERE n.record_id=ANY(a.ids) AND k.created_at>$1) AS push
     FROM part_stock_target t JOIN part p ON p.id=t.part_id
     CROSS JOIN LATERAL (SELECT coalesce(array_agg(id),'{}') AS ids, count(*) FILTER (WHERE resolved_at IS NULL)::int AS open, count(resolved_at)::int AS resolved FROM part_stock_alert WHERE target_id=t.id) a
     ORDER BY t.created_at`, [hum.since]) };
  return Object.fromEntries(rows.filter((r) => names.includes(r.name)).map(({ name, ...r }) => [name, `${r.open} open, ${r.resolved} ended; events ${r.events}; inbox ${r.inbox || "-"}; mail ${r.mail || "-"}; push ${r.push || "-"}`]));
}
const line = (open, ended, events = 0, inbox = "-", mail = "-", push = "-") => `${open} open, ${ended} ended; events ${events}; inbox ${inbox}; mail ${mail}; push ${push}`;
const SILENT = line(1, 0);
const every = (names, value) => Object.fromEntries(names.map((name) => [name, value]));
/** Every event and inbox item since the restore, but for the due-work sweep's own marker, made already dispatched. */
const allRows = async (hum) => Object.fromEntries((await hum.rows("SELECT v.kind, count(DISTINCT v.id)::int AS events, count(i.id)::int AS items FROM hum_event v LEFT JOIN notification_item i ON i.event_id=v.id WHERE v.kind<>'work_due_sweep' AND (v.created_at>$1 OR i.created_at>$1) GROUP BY 1 ORDER BY 1", [hum.since])).map((r) => [r.kind, `${r.events} events, ${r.items} inbox`]));
const queued = async (hum) => (await hum.rows("SELECT (SELECT count(*) FROM mail_queue WHERE next_attempt_at IS NOT NULL)::int AS mail, (SELECT count(*) FROM push_wake WHERE sent_at IS NULL)::int AS push"))[0];
const tally = (list) => { const out = {}; for (const { over, to, kind } of list) { const key = [kind, "to", to, over && `over ${over}`].filter(Boolean).join(" "); out[key] = (out[key] ?? 0) + 1; } return Object.fromEntries(Object.entries(out).sort()); };
const mark = () => ({ mail: fakes.mail.length, push: fakes.push.length, ai: fakes.ai.length });
const sentSince = (from) => ({ mail: tally(fakes.mail.slice(from.mail)), push: tally(fakes.push.slice(from.push)) });
const NONE = { mail: {}, push: {} };

// ------------------------------------------------------------------ people at work
const caller = (hum, headers = {}) => async (path, body, method = body ? "POST" : "GET") => {
  const res = await fetch(hum.url + path, { method, headers: { origin: hum.url, ...headers, ...(body && { "content-type": "application/json" }) }, ...(body && { body: JSON.stringify(body) }) });
  const json = await res.json().catch(() => null);
  assert.ok(res.status < 300, `${method} ${path}: ${res.status} ${JSON.stringify(json)}`);
  return json;
};
const signIn = async (hum, email, password = PASSWORD) => {
  const { token } = await caller(hum)("/api/auth/sign-in", { email, password, client: "phone", device_id: randomUUID() });
  return caller(hum, { authorization: `Bearer ${token}` });
};
/** The storekeeper's own count and issue, through the routes their screens call. */
const count = async (hum, by, name, quantity) => {
  const { site, bin } = PART[name];
  const [{ version }] = await hum.rows("SELECT coalesce((field_versions->>'on_hand')::int,0) AS version FROM part_bin WHERE id=$1", [bin]);
  await by(`/api/sites/${site}/part-bins/${bin}/counts`, { id: randomUUID(), counted_at: new Date().toISOString(), balance_version: version, quantity: String(quantity), reason: "Shelf count" });
  const [{ on_hand }] = await hum.rows("SELECT on_hand::float8 FROM part_bin WHERE id=$1", [bin]);
  assert.equal(on_hand, quantity, `${name} counted`);
};
const issue = (_, by, name, quantity) => by(`/api/sites/${PART[name].site}/part-issues`, { id: randomUUID(), part_bin_id: PART[name].bin, quantity, cost_centre: "Line 3", reason: "Used on the line" });
/** Free stock after a fall of each: 2 of the restored one, 3 of the quiet order's (4 stay reserved). */
const falls = { "Low A": 18, "Low B": 18, "Low still": 18, "Quiet A": 13, "Quiet B": 13, "Quiet still": 13, "Kiln low": 18, "Kiln quiet": 13 };

// ------------------------------------------------------------------ the web
writeFileSync(SECRETS, JSON.stringify({ ids, running: {}, LONG: "", PASSWORD, old: {}, before: {} }));
process.env.SERVERS = SECRETS;
const { browser, check, open, results, running, until } = await import("./lib.mjs");
const REAL = "REAL";
const field = (b, name) => b.page.getByLabel(name, { exact: true });
const mailFields = async (b) => { const out = []; for (const name of ["Host", "Username", "Password", "From name"]) out.push(await field(b, name).inputValue()); return out.join("|"); };
const clip = (b) => b.page.evaluate(() => navigator.clipboard.readText());
async function resetFor(hum, b, name) {
  await b.list();
  await b.page.getByRole("button", { name: /^Open Passwords for everyone else/ }).click();
  await b.page.locator(".person-row", { hasText: name }).click();
  await b.h1.filter({ hasText: name }).waitFor();
  await b.page.evaluate(() => navigator.clipboard.writeText(""));
  await b.press("Copy password reset link");
  await until("a link", async () => /reset/.test(await clip(b)));
  const theirs = await browser.newContext();
  const page = await theirs.newPage();
  await page.goto(await clip(b));
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.getByRole("navigation").first().or(page.getByText("Choose a site", { exact: true }).first()).first().waitFor();
  await theirs.close();
  assert.ok(hum);
}
async function saveMail(b, site) {
  await b.list();
  await b.page.getByRole("button", { name: /^Open Mail/ }).click();
  await b.h1.filter({ hasText: "Mail service" }).waitFor();
  await until("the fields", async () => (await field(b, "Host").inputValue()) !== "");
  const filled = [await mailFields(b), (await b.main()).includes(`Applies to ${site} only`)];
  await field(b, "Password").fill(secret());
  await b.press("Save mail service");
  await until("mail on", async () => (await now.rows("SELECT 1 FROM site_mail_setting m JOIN site s ON s.id=m.site_id WHERE s.name=$1 AND m.password_ciphertext IS NOT NULL", [site])).length === 1);
  return filled;
}
async function saveAi(b) {
  await b.list();
  await b.page.getByRole("button", { name: /^Open AI/ }).click();
  await b.h1.filter({ hasText: "AI provider setup" }).waitFor();
  const at = (await b.main()).split(" AI ")[0];
  await b.page.locator('main input[type="password"]').first().fill(secret());
  await b.press("Save provider mode");
  await b.page.getByText(/AI now uses/).waitFor();
  return at;
}

const jobs = {};
/** The source itself, never restored. */
async function f(url) {
  const hum = await run("never", url);
  const from = mark();
  const before = await hum.rows("SELECT now() AS at");
  const sweeps = await hum.rounds(2);
  const names = Object.keys(PART);
  const EASTERN = line(1, 0, 1, "Bo Oda", "Bo Oda", "Oda");
  const HERE = line(1, 0, 1, "Oda", "Oda", "Oda");
  check(REAL, "f", `never restored, ${sweeps} minute sweeps, two rounds: each part low is told once (Old news was told before the server started)`, await told(hum), { ...every(names, EASTERN), High: line(0, 0), "Kiln low": HERE, "Kiln quiet": HERE });
  const sent = sentSince(from);
  check(REAL, "f", "the fakes got them, and what had been waiting", { mail: Object.fromEntries(Object.entries(sent.mail).filter(([k]) => /stock/.test(k))), push: Object.fromEntries(Object.entries(sent.push).filter(([k]) => /stock/.test(k))) }, { mail: { "stock_below_minimum to Bo over Eastmill": 7, "stock_below_minimum to Oda over Eastmill": 7, "stock_below_minimum to Oda over Kiln End": 2 }, push: { "stock_below_minimum to Oda": 9 } });
  const orders = await hum.rows("SELECT v.kind, count(*)::int AS n FROM hum_event v JOIN work_order w ON w.id=v.record_id WHERE v.created_at>$1::timestamptz - interval '1 minute' GROUP BY 1 ORDER BY 1", [before[0].at]);
  check(REAL, "f", "the PMs' orders tell too", orders.length > 0 && orders.every(({ n }) => n > 0), true);
  console.log(`     about the orders: ${JSON.stringify(orders)}`);
  await hum.stop();
}

/** After a restore, before anyone settles anything. */
async function quiet(hum, id, expected) {
  await restoredAt(hum);
  const from = { mail: fakes.mail.length, push: fakes.push.length };
  const sweeps = await hum.rounds(2);
  check(REAL, id, `after the restore, the start and two more rounds of all ${sweeps} minute sweeps: each alert is on record and nobody was told`, await told(hum), expected);
  check(REAL, id, "no event and no inbox item of any kind", await allRows(hum), {});
  check(REAL, id, "the fakes got nothing, and nothing waits", [sentSince(from), await queued(hum)], [NONE, { mail: 0, push: 0 }]);
}

async function first(zip) {
  const hum = await run("restored", await restore(zip));
  running.restored = { url: hum.url };
  const names = Object.keys(PART);
  await quiet(hum, "a", { ...every(names, SILENT), High: line(0, 0) });
  const orders = await hum.rows(`SELECT w.title, r.requested::float8 AS reserved FROM work_order w JOIN work_order_part_reservation r ON r.work_order_id=w.id WHERE w.pm_id IS NOT NULL ORDER BY 1`);
  check(REAL, "a", "each due PM has one order, with its part reserved", orders.map((o) => `${o.title} ${o.reserved}`), ["Service: Kiln quiet 4", "Service: Quiet A 4", "Service: Quiet B 4", "Service: Quiet still 4"]);
  const on = (await hum.rows("SELECT s.code, m.status FROM site_mail_setting m JOIN site s ON s.id=m.site_id ORDER BY 1").catch(() => []));
  if (on.length) console.log(`     mail by site: ${JSON.stringify(on)}`);

  // b. An Admin settles things, in the web.
  const from = mark();
  const b = await open("restored", "ada", { site: "Eastmill" });
  const ada = await signIn(hum, "ada@example.test");
  const left = async (h = ada) => { const { restored } = await h("/api/full-exports/restored"); return restored && { ...restored.remaining, mail: restored.sites.mail.map((x) => Object.keys(ids).find((k) => ids[k] === x)), ai: restored.sites.ai.map((x) => Object.keys(ids).find((k) => ids[k] === x)) }; };
  check(REAL, "b", "left off by the restore; Kiln End's mail needs no sign-in, so it stayed on", await left(), { agents: 2, invitations: 2, mail: ["east", "nord"], passwords: 3, ai: ["east", "nord"], webhooks: 0, automations: 0 });
  await resetFor(hum, b, "Oda Brandt");
  await resetFor(hum, b, "Bo Berg");
  const oda = await signIn(hum, "oda.brandt@example.test");
  await oda("/api/push/device", { platform: "ios", token: "synthetic-phone-of-oda-first-restore" });
  const low = async (site) => { const answer = await oda(`/api/sites/${site}/monitor/shortages`); return (answer.data ?? answer).shortages.filter((s) => s.kind === "low_stock").map((s) => `${s.part.name} ${s.available} of ${s.minimum}`).sort(); };
  check(REAL, "a", "Hum shows every shortage, the restored ones and the orders'", [await low(ids.east), await low(ids.kiln)], [["Low A 2 of 5", "Low B 2 of 5", "Low still 2 of 5", "Old news 1 of 5", "Quiet A 4 of 5", "Quiet B 4 of 5", "Quiet still 4 of 5"], ["Kiln low 2 of 5", "Kiln quiet 4 of 5"]]);
  check(REAL, "b", "Open Mail: the earlier settings, no password", await saveMail(b, "Eastmill"), ["localhost|mill||Eastmill maintenance", true]);
  check(REAL, "b", "Open AI, set up", await saveAi(b), "Eastmill");
  await b.list();
  await b.page.getByRole("button", { name: /^Open Agents/ }).click();
  await b.press("Switch on and issue new key");
  await b.page.getByText("You won’t see it again.").waitFor();
  await b.list();
  await b.page.getByRole("button", { name: /^Open Invitations/ }).click();
  await b.h1.filter({ hasText: "Ines Mbeki" }).waitFor();
  await b.page.getByRole("button", { name: /new link|new invit/i }).first().click();
  await until("Ines settled", async () => (await left()).invitations === 1);
  check(REAL, "b", "left after settling some of each", await left(), { agents: 1, invitations: 1, mail: ["nord"], passwords: 1, ai: ["nord"], webhooks: 0, automations: 0 });
  await b.list();
  await b.shot("after-settling-first-restore-1280");
  await b.press("Close this list");
  await b.h1.filter({ hasText: "Full export" }).waitFor();
  check(REAL, "b", "the list is closed", await left(), null);
  await hum.rounds(2);
  check(REAL, "b", "mail back on, a phone registered, two more rounds: still nobody told of any shortage", await told(hum), { ...every(names, SILENT), High: line(0, 0) });
  check(REAL, "b", "no event about any stock or order", Object.keys(await allRows(hum)).filter((k) => /stock|work|part|pm/.test(k)), []);
  const sent = sentSince(from);
  check(REAL, "b", "sent since the settling began: what those actions cause, and no backlog", [Object.keys(sent.mail).filter((k) => /stock|other|password/.test(k)), sent.push, await queued(hum)], [[], {}, { mail: 0, push: 0 }]);
  console.log(`     mail those actions sent: ${JSON.stringify(sent.mail)}; AI requests: ${JSON.stringify(fakes.ai.slice(from.ai).map((r) => r.path))}`);
  check(REAL, "b", "AI got its setup check alone", [...new Set(fakes.ai.slice(from.ai).map((r) => r.path))], ["/check"]);
  check(REAL, "b", "page errors", b.errors, []);

  // c. Recovery and a new fall: A with a sweep between, B and Kiln End's both between two sweeps. d. High falls.
  await hum.rounds(1); // just after a round, so what follows fits before the next
  const fromC = mark();
  const bo = await signIn(hum, "bo.berg@example.test");
  assert.ok(bo);
  const fresh = Object.keys(falls).filter((n) => !/still| A$/.test(n));
  const roundsBefore = () => readFileSync(hum.trace, "utf8").split("round sweepReplenishment").length;
  const r0 = roundsBefore();
  for (const name of ["Low A", "Quiet A"]) await count(hum, oda, name, 20);
  for (const name of fresh) { await count(hum, oda, name, 20); await issue(hum, oda, name, falls[name]); }
  await issue(hum, oda, "High", 5);
  check(REAL, "c", "B's and Kiln End's recovery and fall both came between two stock sweeps", roundsBefore() - r0, 0);
  await hum.rounds(1);
  const AGAIN = line(1, 1, 1, "Bo Oda", "Bo Oda", "Oda");
  const KILNS = line(1, 1, 1, "Oda", "Oda", "Oda");
  check(REAL, "c", "one round on: nobody is told of A's recovery; B's and Kiln End's falls are told once", await told(hum, ["Low A", "Quiet A", ...fresh]), { "Low A": line(0, 1), "Quiet A": line(0, 1), "Low B": AGAIN, "Quiet B": AGAIN, "Kiln low": KILNS, "Kiln quiet": KILNS });
  check(REAL, "d", "the part that was above its minimum tells at its first fall", await told(hum, ["High"]), { High: line(1, 0, 1, "Bo Oda", "Bo Oda", "Oda") });
  for (const name of ["Low A", "Quiet A"]) await issue(hum, oda, name, falls[name]);
  await hum.rounds(1);
  const after = { "Old news": SILENT, "Low still": SILENT, "Quiet still": SILENT, "Low A": AGAIN, "Quiet A": AGAIN, "Low B": AGAIN, "Quiet B": AGAIN, "Kiln low": KILNS, "Kiln quiet": KILNS, High: line(1, 0, 1, "Bo Oda", "Bo Oda", "Oda") };
  const order = Object.fromEntries(names.map((n) => [n, after[n]]));
  check(REAL, "c", "A falls after a sweep saw it recover: told once", await told(hum), order);
  const FAKES = { mail: { "stock_below_minimum to Bo over Eastmill": 5, "stock_below_minimum to Oda over Eastmill": 5, "stock_below_minimum to Oda over Kiln End": 2 }, push: { "stock_below_minimum to Oda": 7 } };
  check(REAL, "c", "the fakes recorded each: seven falls, one message a person and channel", sentSince(fromC), FAKES);
  await hum.rounds(2);
  check(REAL, "c", "two more rounds add nothing", [await told(hum), sentSince(fromC)], [order, FAKES]);
  const o = await open("restored", "oda.brandt", { site: "Eastmill" });
  await pause(1500);
  await o.shot("storekeeper-home-after-new-falls-1280");
  await o.ctx.close();

  // e. This install, exported by Hum itself.
  const asked = await ada("/api/full-exports", { site_id: null, after: null });
  assert.ok(asked);
  let done;
  await until("the export", async () => { done = (await hum.rows("SELECT id, state FROM full_export ORDER BY started_at DESC LIMIT 1"))[0]; assert.notEqual(done?.state, "failed"); return done?.state === "ready"; }, 90_000);
  await pause(7000);
  const again = join(work, "again.zip");
  const web = await b.ctx.request.get(`${hum.url}/api/full-exports/${done.id}/file`);
  assert.equal(web.status(), 200);
  writeFileSync(again, await web.body());
  await b.ctx.close();
  await hum.stop();
  return { again, order };
}

async function second({ again, order }) {
  const hum = await run("again", await restore(again));
  running.again = { url: hum.url };
  // The records come back as they were: silent ones silent, told ones told, and neither is told now.
  const kept = Object.fromEntries(Object.entries(order).map(([name, was]) => [name, `${was.split(";")[0]}; events 0; inbox -; mail -; push -`]));
  await quiet(hum, "e", kept);
  const b = await open("again", "ada", { site: "Eastmill" });
  await b.list();
  check(REAL, "e", "the list has what is left from both restores", await b.lines(), ["Agents and integrations, 2", "Invitations, 2", "Mail, 2 sites", "Passwords for everyone else, 3", "AI"]);
  const { restored } = await (await signIn(hum, "ada@example.test"))("/api/full-exports/restored");
  check(REAL, "e", "its mail and AI are for Eastmill, off again, and Nordhall, never settled", [restored.sites.mail, restored.sites.ai], [[ids.east, ids.nord], [ids.east, ids.nord]]);
  await b.shot("after-second-restore-1280");
  await resetFor(hum, b, "Oda Brandt");
  await resetFor(hum, b, "Bo Berg");
  const from = mark();
  check(REAL, "e", "Open Mail goes to Eastmill, off since this restore", await saveMail(b, "Eastmill"), ["localhost|mill||Eastmill maintenance", true]);
  await b.list();
  await b.page.getByRole("button", { name: /^Open Mail/ }).click();
  await until("Nordhall's fields", async () => (await field(b, "Host").inputValue()) !== "");
  check(REAL, "e", "then to Nordhall Works, off since the first one, still filled in", [await mailFields(b), (await b.main()).includes("Applies to Nordhall Works only")], ["localhost|nord||Nordhall", true]);
  check(REAL, "e", "Open AI: the listed site already open, Nordhall Works, then Eastmill", [await saveAi(b), await saveAi(b)], ["Nordhall Works", "Eastmill"]);
  await b.list();
  check(REAL, "e", "left now", await b.lines(), ["Agents and integrations, 2", "Invitations, 2", "Mail", "Passwords for everyone else, 1"]);
  const oda = await signIn(hum, "oda.brandt@example.test");
  await oda("/api/push/device", { platform: "ios", token: "synthetic-phone-of-oda-second-restore" });
  await hum.rounds(1);
  check(REAL, "e", "mail back on: no backlog", [await told(hum), sentSince(from), await queued(hum)], [kept, NONE, { mail: 0, push: 0 }]);
  // Low still falls between two sweeps; Quiet still and Low A after one saw them recover.
  for (const name of ["Low still", "Quiet still", "Low A"]) await count(hum, oda, name, 20);
  await issue(hum, oda, "Low still", falls["Low still"]);
  await hum.rounds(1);
  const one = (ended) => line(1, ended, 1, "Bo Oda", "Bo Oda", "Oda");
  check(REAL, "e", "recoveries tell nobody; the fall between two sweeps tells once", await told(hum, ["Low still", "Quiet still", "Low A"]), { "Low A": line(0, 2), "Low still": one(1), "Quiet still": line(0, 1) });
  for (const name of ["Quiet still", "Low A"]) await issue(hum, oda, name, falls[name]);
  await hum.rounds(3);
  const last = { ...kept, "Low still": one(1), "Quiet still": one(1), "Low A": one(2) };
  check(REAL, "e", "three rounds on: each of the three told once, silent and told alike; the others not", await told(hum), last);
  check(REAL, "e", "the fakes recorded them", sentSince(from), { mail: { "stock_below_minimum to Bo over Eastmill": 3, "stock_below_minimum to Oda over Eastmill": 3 }, push: { "stock_below_minimum to Oda": 3 } });
  check(REAL, "e", "page errors", b.errors, []);
  await hum.stop();
}

try {
  const h = await startSyncHarness();
  server.migrations = (await h.pool.query("SELECT name FROM schema_migration ORDER BY 1")).rows.map((r) => r.name);
  await seed(h);
  const zip = join(work, "export.zip");
  await exported(h.pool, h.admin, zip).catch(async (error) => { console.log(JSON.stringify(await checkRestore(zip, server, limits)).slice(0, 600)); throw error; });
  const waiting = (await h.pool.query("SELECT (SELECT count(*) FROM mail_queue WHERE next_attempt_at IS NOT NULL)::int AS mail, (SELECT count(*) FROM push_wake WHERE sent_at IS NULL)::int AS push")).rows[0];
  check(REAL, "source", "waiting to go out at the export: two stock mails, two invitations, one stock push", waiting, { mail: 4, push: 1 });
  if (JOB !== "restores") await f(h.appPool.options.connectionString);
  if (JOB !== "never") await second(await first(zip));
} catch (error) {
  check("-", "run", "stopped early", String(error.stack ?? error).slice(0, 900), "to finish");
}
await browser.close();
const failed = results.filter((r) => !r.pass).length;
console.log(`${results.length - failed} passed, ${failed} failed`);
writeFileSync(join(import.meta.dirname, `results-${JOB ?? "all"}.json`), `${JSON.stringify(results, null, 1)}\n`);
writeFileSync(join(import.meta.dirname, `fakes-${JOB ?? "all"}.json`), `${JSON.stringify(fakes, null, 1)}\n`);
process.exit(failed ? 1 : 0);
