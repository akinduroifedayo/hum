// Real restored Hums for the #1487 browser proof. See README.md.
//   node serve.mjs <server tree at dcc36be36> <web build before> <web build after>
// Makes an export from invented data, puts it through Hum's own restore loader
// into a clean database, then runs Hum's own server on copies of that database.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:https";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [tree, BEFORE, AFTER] = process.argv.slice(2);
delete process.env.DATABASE_URL; // only throwaway clusters
const app = join(tree, "apps/server");
const at = (path) => import(pathToFileURL(join(app, path)).href);
const pkg = createRequire(join(app, "package.json"));
const { createRecord, updateRecord, withActor } = await import(
  pathToFileURL(pkg.resolve("@hum/db")).href
);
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

const work = mkdtempSync(join(tmpdir(), "hum-1487-"));
// Made up for each run, for these throwaway databases only; never written here.
const secret = () => `Mill ${randomUUID()}`;
const PASSWORD = secret();
const keys = { mail: randomBytes(32).toString("base64"), ai: randomBytes(32).toString("base64") };

// The AI provider: a local HTTPS server that says yes to any key.
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", join(work, "tls.key"), "-out", join(work, "tls.crt")], { stdio: "ignore" });
const provider = createServer(
  { key: readFileSync(join(work, "tls.key")), cert: readFileSync(join(work, "tls.crt")) },
  (_, res) => res.end("{}"),
);
await new Promise((done) => provider.listen(0, "127.0.0.1", done));
const profile = (id, label, base_url) => ({ id, label, base_url, check_path: "/check", request_path: "/ask", no_training: true });
const base = `https://localhost:${provider.address().port}`;
const offered = {
  providers: [profile("other", "Other AI", base), profile("sample", "Sample AI", base)],
  local_servers: [profile("shed", "Shed", "http://127.0.0.1:9")],
};
const earlier = { ...offered, providers: [...offered.providers, profile("gone", "Gone AI", base)] };

const services = (pool, config = offered) => {
  const auth = createAuthService({ pool });
  const secretKey = Buffer.from(keys.mail, "base64");
  return {
    people: createPeopleService({ pool, auth, accountMail: { secretKey, publicUrl: "http://127.0.0.1" } }),
    agents: createAgentsService({ pool }),
    mail: createMailSetup({ pool, secretKey, sendTest: async () => null }),
    ai: createAiService({
      pool,
      config: parseAiConfig(config, { HUM_AI_SECRET_KEY: keys.ai }),
      fetch: async () => new Response(null, { status: 200 }),
    }),
  };
};
const ok = (value) => {
  assert.ok(!("error" in value) && value.ok !== false, JSON.stringify(value));
  return value;
};
const LONG = "Wilhelmina-Alexandrina Featherstonehaugh-Cholmondeley van der Bergh";
const ids = {};

async function seed(pool, admin, site, worker) {
  const { people, agents, mail, ai } = services(pool, earlier);
  const { rows } = await pool.query("SELECT id, organisation_id FROM site WHERE code='HOME'");
  const home = rows[0].id;
  const open = await withActor(pool, admin, async (tx) =>
    (await createRecord(tx, "site", { organisation_id: rows[0].organisation_id, code: "OPEN", name: "Open Yard", time_zone: "Pacific/Auckland", currency: "NZD" })).id,
  );
  const add = async (name, email, sites = [{ site_id: site, roles: ["Technician"] }], company_role = null) =>
    ok(await people.add(admin, { name, email: `${email}@example.test`, company_role, sites }));
  const join_ = async (...who) => {
    const added = await add(...who);
    assert.ok((await people.useLink(added.link.token, PASSWORD, "phone", randomUUID())).ok);
    return added.person.id;
  };
  ids.ines = (await add("Ines Mbeki", "ines")).person.id;
  ids.long = (await add(LONG, "wilhelmina.featherstonehaugh.cholmondeley")).person.id;
  ids.rex = await join_("Rex Lund", "rex");
  ids.sana = await join_("Sana Aziz", "sana", [{ site_id: site, roles: ["Admin"] }]);
  ids.tom = await join_("Tom Okoro", "tom");
  ids.cora = await join_("Cora Lindqvist", "cora", [], "Admin");
  const connect = async (name, site_id = site) =>
    ok(await agents.add(admin, { name, acts_for_id: null, company_role: null, sites: [{ site_id, roles: ["Planner"] }] })).agent.id;
  ids.gauge = await connect("Gauge");
  ids.watcher = await connect("Watcher");
  ok(await agents.setReadOnly(admin, ids.watcher, { on: true }));
  ids.longAgent = await connect("Vibration and lubrication condition monitoring for the north kiln");
  ids.homeAgent = await connect("Home counter", home);
  ids.openAgent = await connect("Yard gate", open);
  const smtp = { host: "mail.example.test", port: 587, security: "starttls", username: "mill", from_name: "Tinmill maintenance", from_address: "mill@example.test" };
  ok(await mail.save(admin, site, { ...smtp, password: secret() }));
  ok(await mail.save(admin, home, { ...smtp, host: "home-mail.example.test", username: "home", from_name: "Home Plant", password: secret() }));
  ok(await ai.setProvider(admin, site, true, { version: 0, mode: "own_key", profile_id: "sample", secret: secret() }));
  ok(await ai.setProvider(admin, home, true, { version: 0, mode: "own_key", profile_id: "gone", secret: secret() }));
  Object.assign(ids, { admin, ivo: worker, site, home, open });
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
// Three people have come back already, each through a real reset link.
const { people } = services(target.app);
for (const id of [ids.sana, ids.tom, ids.cora]) {
  const { link } = ok(await people.issueLink(personId, id, ids.site));
  assert.ok((await people.useLink(link.token, PASSWORD, "phone", randomUUID())).ok);
}
const url = new URL(target.url);
await Promise.all([target.app.end(), target.owner.end(), target.admin.end()]);

const config = join(work, "ai.json");
writeFileSync(config, JSON.stringify(offered));
const root = new URL(url);
root.username = "postgres";
root.pathname = "/postgres";
const db = new pg.Client({ connectionString: root.href });
await db.connect();
const names = (process.env.COPIES ?? "before,agents,links,passwords,mail,ai,sites,roles,fixes,narrow").split(",");
const running = {};
mkdirSync(join(import.meta.dirname, "logs"), { recursive: true });
let port = Number(process.env.FIRST_PORT ?? 6100);
for (const name of names) {
  await db.query(`CREATE DATABASE copy_${name} TEMPLATE target`);
  url.pathname = `/copy_${name}`;
  const mine = port++;
  const child = spawn(process.execPath, ["src/index.ts"], {
    cwd: app,
    stdio: ["ignore", "pipe", "inherit"],
    env: {
      ...process.env,
      PORT: String(mine),
      DATABASE_URL: url.href,
      HUM_MAIL_SECRET_KEY: keys.mail,
      HUM_PUBLIC_URL: `http://127.0.0.1:${mine}`,
      HUM_AI_CONFIG: config,
      HUM_AI_SECRET_KEY: keys.ai,
      HUM_WEB_DIR: name.startsWith("before") ? BEFORE : AFTER,
      NODE_EXTRA_CA_CERTS: join(work, "tls.crt"),
    },
  });
  process.once("exit", () => child.kill());
  await new Promise((done) => child.stdout.on("data", (text) => /listening/.test(text) && done()));
  running[name] = { url: `http://127.0.0.1:${mine}`, db: url.href };
}
writeFileSync(join(import.meta.dirname, "..", "servers3.json"), JSON.stringify({ ids, running, LONG, PASSWORD }, null, 1));
console.log("ready", Object.keys(running).join(" "));
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => process.exit(0));
setInterval(() => {}, 1 << 30);
