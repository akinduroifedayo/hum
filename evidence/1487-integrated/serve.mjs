// Real restored Hums for the #1487 proof of the merged tree. See README.md.
//   node serve.mjs <hum tree> <web build before> <web build after> <file for this run's secrets>
// Fills a Hum with invented data, exports it, puts the package through Hum's
// own restore loader into a clean database, then runs Hum's own server on
// copies of that database, each with its outgoing connections written down.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [tree, BEFORE, AFTER, SECRETS] = process.argv.slice(2);
delete process.env.DATABASE_URL; // only throwaway clusters
const app = join(tree, "apps/server");
const at = (path) => import(pathToFileURL(join(app, path)).href);
const pkg = createRequire(join(app, "package.json"));
const { createRecord, removeRecord, withActor } = await import(pathToFileURL(pkg.resolve("@hum/db")).href);
const pg = pkg("pg");
const { createAgentsService } = await at("src/agents.ts");
const { createAiService, parseAiConfig } = await at("src/ai.ts");
const { createAuthService } = await at("src/auth.ts");
const { createMailSetup } = await at("src/mail-setup.ts");
const { hashPassword } = await at("src/passwords.ts");
const { createPeopleService } = await at("src/people.ts");
const { loadRestore } = await at("src/restore-load.ts");
const { checkRestore } = await at("src/restore-reader.ts");
const { restoreDatabase } = await at("test/restore-db.ts");
const { fixture, limits, server } = await at("test/restore-fixture.ts");
const { importsAt } = await at("test/restore-imports.ts");

process.setMaxListeners(30);
const work = mkdtempSync(join(tmpdir(), "hum-1487-integrated-"));
// Made up for each run, for these throwaway databases only; never printed.
const secret = () => `Mill ${randomUUID()}`;
const PASSWORD = secret();
const old = { mail: secret(), ownKey: secret(), agentKey: secret(), token: secret() };
const keys = { mail: randomBytes(32).toString("base64"), ai: randomBytes(32).toString("base64") };

// Stand-ins that say yes: an outside AI provider, a local model, a push relay.
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", join(work, "tls.key"), "-out", join(work, "tls.crt")], { stdio: "ignore" });
const yes = (_, res) => res.end("{}");
const listen = (s) => new Promise((done) => s.listen(0, "127.0.0.1", () => done(s.address().port)));
const tls = { key: readFileSync(join(work, "tls.key")), cert: readFileSync(join(work, "tls.crt")) };
const ports = {
  provider: await listen(https.createServer(tls, yes)),
  relay: await listen(https.createServer(tls, yes)),
};
const profile = (id, label, base_url) => ({ id, label, base_url, check_path: "/check", request_path: "/ask", no_training: true });
const base = `https://localhost:${ports.provider}`;
/** One fake local model for each copy. It keeps path, time and whether an authorization header came, never its value. */
async function fakeModel() {
  const fake = { requests: [], failing: false };
  fake.port = await listen(http.createServer((req, res) => {
    fake.requests.push({ path: req.url, at: new Date().toISOString(), authorization: "authorization" in req.headers });
    res.statusCode = fake.failing ? 500 : 200;
    res.end("{}");
  }));
  return fake;
}
const offeredBy = (local) => ({
  providers: [profile("other", "Other AI", base), profile("sample", "Sample AI", base)],
  agents: [profile("helper", "Mill helper", base)],
  local_servers: ["Barn", "Shed"].map((name) => profile(name.toLowerCase(), `${name} server`, `http://127.0.0.1:${local}`)),
});
const services = (pool) => {
  const auth = createAuthService({ pool });
  const secretKey = Buffer.from(keys.mail, "base64");
  return {
    auth,
    people: createPeopleService({ pool, auth, accountMail: { secretKey, publicUrl: "http://127.0.0.1" } }),
    agents: createAgentsService({ pool }),
    mail: createMailSetup({ pool, secretKey, sendTest: async () => null }),
    ai: createAiService({ pool, config: parseAiConfig(offeredBy(9), { HUM_AI_SECRET_KEY: keys.ai }), fetch: async () => new Response(null, { status: 200 }) }),
  };
};
const ok = (value) => {
  assert.ok(!("error" in value) && value.ok !== false, JSON.stringify(value));
  return value;
};
const LONG = "Northern Aggregates and Lime Kiln Maintenance Yard at Featherstonehaugh";
const ids = {};
const before = {};

async function seed(pool, admin, tinmill, ivo) {
  const { people, agents, mail, ai } = services(pool);
  const { rows } = await pool.query("SELECT id, organisation_id FROM site WHERE code='HOME'");
  const home = rows[0].id;
  const site = (code, name, time_zone = "Europe/Berlin") =>
    withActor(pool, admin, async (tx) => (await createRecord(tx, "site", { organisation_id: rows[0].organisation_id, code, name, time_zone, currency: "EUR" })).id);
  // By site code: A00 (hidden later), HOME (nothing left), NORD, SHED, Tinmill (S…), YARD (nothing left).
  const hidden = await site("A00", "Hidden Quarry");
  const nord = await site("NORD", "Nordhall Works");
  const shed = await site("SHED", "Shed Row");
  const yard = await site("YARD", LONG, "Pacific/Auckland");
  Object.assign(ids, { admin, ivo, home, hidden, nord, shed, tinmill, yard });
  const add = async (name, email, sites, company_role = null) =>
    ok(await people.add(admin, { name, email: `${email}@example.test`, company_role, sites }));
  const joined = async (name, email, sites, company) => {
    const added = await add(name, email, sites, company);
    ok(await people.useLink(added.link.token, PASSWORD, "phone", randomUUID()));
    return added.person.id;
  };
  const here = (...roles) => [{ site_id: tinmill, roles }];
  ids.cora = await joined("Cora Lindqvist", "cora", [], "Admin");
  ids.sana = await joined("Sana Aziz", "sana", here("Admin"));
  ids.pia = await joined("Pia Holt", "pia", here("Planner"));
  ids.tom = await joined("Tom Okoro", "tom", here("Technician"));
  ids.rex = await joined("Rex Lund", "rex", here("Technician"));
  const guest = ok(await people.inviteGuest(admin, tinmill, { name: "Gus Fjord", email: "gus@example.test", ends_on: "2027-03-01" }));
  ok(await people.useLink(guest.link.token, PASSWORD, "phone", randomUUID()));
  ids.gus = guest.guest?.id ?? guest.person?.id ?? (await pool.query("SELECT person_id FROM site_guest")).rows[0].person_id;

  const smtp = { host: "mail.example.test", port: 587, security: "starttls", username: "mill", from_name: "Tinmill maintenance", from_address: "mill@example.test" };
  for (const [at, over] of [[tinmill, {}], [nord, { host: "nord-mail.example.test", username: "nord", from_name: "Nordhall" }], [hidden, { host: "hidden-mail.example.test", username: "quarry", from_name: "Quarry" }]])
    ok(await mail.save(admin, at, { ...smtp, ...over, password: old.mail }));
  const set = async (at, mode, profile_id, key) => {
    ok(await ai.setProvider(admin, at, true, { version: 0, mode, profile_id, secret: key }));
    ok(await ai.setFeature(admin, at, "ask_hum", true));
  };
  await set(tinmill, "own_key", "sample", old.ownKey);
  await set(nord, "own_agent", "helper", old.agentKey);
  await set(shed, "local", "shed", old.token);
  await set(hidden, "own_key", "sample", old.ownKey);

  // What must be dead after the restore, each shown to work before it.
  const bot = ok(await agents.add(admin, { name: "Gauge", acts_for_id: null, company_role: null, sites: [{ site_id: tinmill, roles: ["Admin"] }] }));
  ids.gauge = bot.agent.id;
  const { app: hum, call, run, list, look } = await importsAt(pool, tinmill);
  // An asset with two PMs that have a history, for the sweep that asks AI about intervals.
  await withActor(pool, admin, async (tx) => {
    await createRecord(tx, "location", { site_id: shed, name: "Shed Floor", code: "SF" });
    await tx.client.query("SET LOCAL session_replication_role=replica");
    await tx.client.query(
      `WITH a AS (INSERT INTO asset(site_id,location_id,name,code)
         SELECT site_id,id,'Pump','P1' FROM location WHERE site_id=$1 RETURNING id,site_id,location_id),
       p AS (INSERT INTO pm(site_id,asset_id,title,interval_days,start_on,lead_days,code)
         SELECT site_id,id,title,30,current_date-100,1,title FROM a, unnest(ARRAY['PM1','PM2']) title RETURNING id,site_id,title),
       v AS (INSERT INTO pm_version(site_id,pm_id,number,snapshot,created_by_name)
         SELECT site_id,id,1,'{"interval_days":30}','Mo Reed' FROM p RETURNING id,pm_id),
       w AS (INSERT INTO work_order(site_id,code,asset_id,location_id,title,work_type,urgency,priority,target_from,finish_by,status,pm_id,pm_version_id,pm_version,pm_cycle_index,pm_due_on,pm_tolerance_days,pm_cycle_ended)
         SELECT a.site_id,p.title||'-'||n,a.id,a.location_id,p.title||' '||n,'preventive','normal',3,now(),now(),'closed',p.id,v.id,1,n,current_date-100+30*n,3,true
         FROM a,p JOIN v ON v.pm_id=p.id, generate_series(1,3) n RETURNING id,title,site_id)
       INSERT INTO pm_cycle_outcome(pm_id,site_id,cycle_index,due_on,ended_on,work_order_id,outcome)
         SELECT p.id,p.site_id,n,current_date-100+30*n,current_date-100+30*n,w.id,'on_time'
         FROM p, generate_series(1,3) n, w WHERE w.title=p.title||' '||n`,
      [shed],
    );
  });
  before.agentKey = bot.key.key;
  before.invite = (await add("Ines Mbeki", "ines", here("Technician"))).link.token;
  before.reset = ok(await people.issueLink(admin, ids.rex, tinmill)).link.token;
  const signIn = async (client) => {
    const done = await services(pool).auth.signIn({ email: "tom@example.test", password: PASSWORD, client, device_id: randomUUID() });
    return ok(done).token;
  };
  before.phone = await signIn("phone");
  before.web = await signIn("web");
  const status = async (path, headers) => (await hum.request(`http://hum.test${path}`, { headers })).status;
  before.worked = {
    agentKey: await status(`/api/sites/${tinmill}/work-orders`, { authorization: `Bearer ${before.agentKey}` }),
    phone: await status("/api/session", { authorization: `Bearer ${before.phone}` }),
    web: await status("/api/session", { cookie: `hum_session=${before.web}` }),
    invite: (await call(`/api/links/${before.invite}`)).state,
    reset: (await call(`/api/links/${before.reset}`)).state,
  };
  // One import, which could be undone here.
  await run("ID,Name\nL1,Mill Hall\nL2,Kiln Row\n");
  [before.batch] = await list();
  before.undo = await look(before.batch.id);
  // A phone that gets pushes, and mail still waiting to go out.
  await pool.query(
    `INSERT INTO push_device(organisation_id,person_id,auth_session_id,platform,token)
     SELECT organisation_id,person_id,id,'ios','synthetic-device-token-1487' FROM auth_session WHERE person_id=$1 AND client='phone' LIMIT 1`, [ids.tom]);
  before.waiting = Number((await pool.query("SELECT count(*) FROM mail_queue WHERE next_attempt_at IS NOT NULL")).rows[0].count);
}

const zip = join(work, "export.zip");
const personId = await fixture(zip, seed);
const target = await restoreDatabase();
const client = await target.owner.connect();
const check = await checkRestore(zip, server, limits);
assert.ok(check.ok, JSON.stringify(check));
const loaded = await loadRestore({ client, check, admin: { personId, passwordHash: await hashPassword(PASSWORD) }, restoreId: randomUUID() });
assert.ok(loaded.ok, JSON.stringify(loaded));
client.release();
const url = new URL(target.url);
await Promise.all([target.app.end(), target.owner.end(), target.admin.end()]);

const root = new URL(url);
root.username = "postgres";
root.pathname = "/postgres";
const db = new pg.Client({ connectionString: root.href });
await db.connect();
// `quiet` is the restore and nothing after it.
await db.query("CREATE DATABASE copy_quiet TEMPLATE target");
const on = async (run) => {
  const pool = new pg.Pool({ connectionString: target.url });
  try { return await run(pool); } finally { await pool.end(); }
};
// Everyone who signs in below has come back through a real reset link.
await on(async (pool) => {
  const { people } = services(pool);
  for (const id of [ids.cora, ids.sana, ids.pia, ids.tom, ids.gus]) {
    const { link } = ok(await people.issueLink(personId, id, ids.tinmill));
    ok(await people.useLink(link.token, PASSWORD, "phone", randomUUID()));
  }
});
// SEEDED: Hum has no way to hide a site yet, so its row is marked here.
await on((pool) => withActor(pool, personId, (tx) => removeRecord(tx, "site", ids.hidden)));

const names = (process.env.COPIES ?? "before,look,two,local,close,roles,quiet,access").split(",");
const running = {};
const control = {};
// For the drivers: a copy's recorded requests, a fake that fails, a real restart.
const controlPort = await listen(http.createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, "http://x");
  const one = control[searchParams.get("copy")];
  if (pathname === "/restart") await one.restart();
  if (pathname === "/fail") one.fake.failing = searchParams.get("on") === "1";
  res.end(JSON.stringify(one.fake.requests));
}));
let port = Number(process.env.FIRST_PORT ?? 6200);
await Promise.all(names.map(async (name) => {
  const mine = port++;
  if (name !== "quiet") await (names.queue = (names.queue ?? Promise.resolve()).then(() => db.query(`CREATE DATABASE copy_${name} TEMPLATE target`)));
  const own = new URL(url);
  own.pathname = `/copy_${name}`;
  const log = join(work, `${name}.log`);
  const trace = join(work, `${name}.trace`);
  const out = openSync(log, "a");
  const fake = await fakeModel();
  const config = join(work, `${name}.ai.json`);
  writeFileSync(config, JSON.stringify(offeredBy(fake.port)));
  const start = () => spawn(process.execPath, ["--import", join(import.meta.dirname, "trace.mjs"), "src/index.ts"], {
    cwd: app,
    stdio: ["ignore", out, out],
    env: {
      ...process.env,
      PORT: String(mine),
      DATABASE_URL: own.href,
      HUM_TRACE: trace,
      HUM_MAIL_SECRET_KEY: keys.mail,
      HUM_PUBLIC_URL: `http://127.0.0.1:${mine}`,
      HUM_AI_CONFIG: config,
      HUM_AI_SECRET_KEY: keys.ai,
      HUM_PUSH_RELAY_URL: `https://localhost:${ports.relay}`,
      HUM_PUSH_RELAY_KEY: randomUUID(),
      HUM_WEB_DIR: name === "before" ? BEFORE : AFTER,
      NODE_EXTRA_CA_CERTS: join(work, "tls.crt"),
    },
  });
  let child = start();
  process.once("exit", () => child.kill());
  const ready = async (times) => {
    const listening = () => readFileSync(log, "utf8").split("listening on").length - 1;
    for (const end = Date.now() + 40_000; listening() < times; await new Promise((r) => setTimeout(r, 100)))
      assert.ok(Date.now() < end && child.exitCode === null, `${name}: ${readFileSync(log, "utf8")}`);
  };
  await ready(1);
  let starts = 1;
  control[name] = {
    fake,
    restart: async () => {
      const ended = new Promise((done) => child.once("exit", done));
      child.kill("SIGTERM");
      await ended;
      child = start();
      await ready(++starts);
    },
  };
  running[name] = { local: fake.port, url: `http://127.0.0.1:${mine}`, db: own.href, log, trace };
}));
writeFileSync(SECRETS, JSON.stringify({ ids, running, LONG, PASSWORD, old, before, ports, controlPort, dbPort: url.port }));
console.log("ready", Object.keys(running).join(" "));
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => process.exit(0));
setInterval(() => {}, 1 << 30);
