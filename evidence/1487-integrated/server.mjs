// What the real restored server does and refuses, with no browser (#1487).
//   SERVERS=<file from serve.mjs> node server.mjs
// `quiet` is the restore and nothing after it: nobody has settled anything.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const s = JSON.parse(readFileSync(process.env.SERVERS, "utf8"));
const { ids, running, PASSWORD, old, before, ports, dbPort } = s;
const pg = createRequire(join(process.env.HUM_TREE ?? "/home/user/hum", "apps/server/package.json"))("pg");
const results = [];
function check(level, id, what, observed, expected) {
  let pass = true;
  try { assert.deepEqual(observed, expected); } catch { pass = false; }
  results.push({ level, check: id, what, pass, observed, expected });
  console.log(`${pass ? "PASS" : "FAIL"} ${level} ${id} ${what}: ${JSON.stringify(observed)}`);
  if (!pass) console.log(`     expected ${JSON.stringify(expected)}`);
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const REAL = "REAL";
const caller = (copy, headers = {}) => async (path, body, method = body ? "POST" : "GET") => {
  const { url } = running[copy];
  const res = await fetch(url + path, {
    method,
    headers: { origin: url, ...headers, ...(body && { "content-type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
};
const signIn = async (copy, who, client = "phone") => {
  const res = await caller(copy)("/api/auth/sign-in", { email: `${who}@example.test`, password: PASSWORD, client, device_id: randomUUID() });
  assert.equal(res.status, 200, `${who} signs in: ${res.text.slice(0, 200)}`);
  return caller(copy, { authorization: `Bearer ${res.json.token}` });
};
/** What this server looked up or connected to, its own database left out. */
const outgoing = (copy, known = { ...ports, local: running[copy].local }) => [...new Set(readFileSync(running[copy].trace, "utf8").split("\n")
  .map((line) => line.split(" ").slice(1).join(" "))
  .filter((line) => /^connect|^lookup [a-z]/.test(line) && !line.endsWith(`:${dbPort}`) && line !== "lookup localhost"))]
  .map((line) => Object.entries(known).reduce((l, [name, port]) => l.replace(`:${port}`, `:<${name}>`), line));
const rows = async (copy, sql, args) => {
  const db = new pg.Client({ connectionString: running[copy].db });
  await db.connect();
  try { return (await db.query(sql, args)).rows; } finally { await db.end(); }
};

async function quiet() {
  const started = Date.now();
  const dead = async (path, headers) => { const { status, json } = await caller("quiet", headers)(path); return [status, json?.error]; };
  check(REAL, "5", "before the export, on the source: each of these worked", before.worked, { agentKey: 200, phone: 200, web: 200, invite: "ok", reset: "ok" });
  check(REAL, "5", "after the restore: old agent key, phone session, web session", [
    (await dead(`/api/sites/${ids.tinmill}/work-orders`, { authorization: `Bearer ${before.agentKey}` }))[0],
    (await dead("/api/session", { authorization: `Bearer ${before.phone}` }))[0],
    (await dead("/api/session", { cookie: `hum_session=${before.web}` }))[0],
  ], [401, 401, 401]);
  check(REAL, "5", "old invite link, old reset link", await Promise.all(["invite", "reset"].map(async (k) => (await caller("quiet")(`/api/links/${before[k]}`)).json.state)), ["used_or_unknown", "used_or_unknown"]);
  const use = async (token) => (await caller("quiet")(`/api/links/${token}`, { password: `New ${randomUUID()}`, client: "phone", device_id: randomUUID() })).status >= 400;
  check(REAL, "5", "and neither sets a password", [await use(before.invite), await use(before.reset)], [true, true]);
  check(REAL, "5", "an old password signs nobody in but the restoring Admin", (await caller("quiet")("/api/auth/sign-in", { email: "tom@example.test", password: PASSWORD, client: "phone", device_id: randomUUID() })).status >= 400, true);

  const ada = await signIn("quiet", "ada");
  const list = (await ada("/api/full-exports/restored")).json.restored;
  check(REAL, "5", "the overview names the sites of mail and AI by site code (the quarry isn't hidden yet in this copy)", [list.sites, list.remaining.mail, list.remaining.ai], [{ mail: [ids.hidden, ids.nord, ids.tinmill], ai: [ids.hidden, ids.nord, ids.tinmill, ids.shed] }, 3, 4]);

  // Import: what exists is the batch with its headers and old numbers.
  const root = `/api/sites/${ids.tinmill}/imports`;
  const { status, json: batches } = await ada(root);
  const batch = batches.imports[0];
  check(REAL, "5", "the restored import is listed", [status, batch.id === before.batch.id], [200, true]);
  check(REAL, "5", "it could be undone before the export; now it can't, and Hum refuses it", [before.undo.state, (await ada(`${root}/${batch.id}/undo`)).json.state, ...(await Promise.all([before.undo.digest, "x"].map(async (digest) => { const r = await ada(`${root}/${batch.id}/undo`, { digest }); return [r.status, r.json.undo?.state]; })))], ["ready", "restored", [409, "restored"], [409, "restored"]]);
  // A new file with the same columns, matched and previewed at each AI state.
  const file = Buffer.from("ID,Name\nL9,Press Hall\n").toString("base64");
  const preview = async (site) => (await ada(`/api/sites/${site}/imports/preview`, { file_name: "again.csv", file, mapping: { kind: "location", columns: [null, "name"], identify: 0 } })).status;
  check(REAL, "5", "import previews work at sites with AI off", [await preview(ids.tinmill), await preview(ids.nord)], [200, 200]);

  // Ask Hum is switched on at all three, so only the mode can stop it.
  const ask = async (site) => {
    const scope = { source: "backlog", filters: { asset: null, location: null, priority: null, assignee: null }, from: null };
    const r = await ada(`/api/sites/${site}/ask`, { scope, access: null, questions: ["How many are open?"] });
    return r.json?.state ?? `${r.status} ${r.json?.error}`;
  };
  const modes = async (site) => { const v = (await ada(`/api/sites/${site}/ai`)).json; return [v.mode, v.features.ask_hum, v.saved?.secret ?? null]; };
  check(REAL, "5", "AI mode, Ask Hum's switch and key: own key, own agent", [await modes(ids.tinmill), await modes(ids.nord)], [["off", true, null], ["off", true, null]]);
  check(REAL, "5", "Ask Hum at the own-key and own-agent sites", [await ask(ids.tinmill), await ask(ids.nord)], ["ai_off", "ai_off"]);

  // The sweeps run at the start and every minute: wait for a second round.
  await pause(Math.max(0, 66_000 - (Date.now() - started)));
  check(REAL, "5", "mail that waited in the source, and here", [before.waiting > 0, (await rows("quiet", "SELECT FROM mail_queue WHERE next_attempt_at IS NOT NULL")).length], [true, 0]);
  check(REAL, "5", "phones that could get a push", (await rows("quiet", "SELECT FROM push_device")).length, 0);
  check(REAL, "5", "in over a minute, with two rounds of every sweep and the requests above, this server looked up or connected to", outgoing("quiet"), []);
  // A local model that lost its token stays chosen, and Hum sends it nothing.
  const shed = (await ada(`/api/sites/${ids.shed}/ai`)).json;
  check(REAL, "7", "the local model's settings as the server answers them", [shed.mode, shed.resume_mode, shed.status, shed.saved], ["local", null, { kind: "unavailable", reason: "unreachable", provider: { id: "shed", label: "Shed server" } }, null]);
  check(REAL, "7", "Ask Hum there, and still nothing looked up or connected to", [await ask(ids.shed), outgoing("quiet")], ["ai_off", []]);
  const ai = (await ada(`/api/sites/${ids.tinmill}/ai`)).json;
  // Only a browser may set a provider up.
  const web = await fetch(`${running.quiet.url}/api/auth/sign-in`, { method: "POST", headers: { origin: running.quiet.url, "content-type": "application/json" }, body: JSON.stringify({ email: "ada@example.test", password: PASSWORD, client: "web", device_id: randomUUID() }) });
  const browser = caller("quiet", { cookie: web.headers.get("set-cookie").split(";")[0] });
  const set = await browser(`/api/sites/${ids.tinmill}/ai/provider`, { version: ai.version, mode: "own_key", profile_id: "sample", secret: randomUUID() });
  check(REAL, "5", "control: once an Admin sets AI up again, the provider is reached", [set.status, outgoing("quiet").some((l) => /provider/.test(l))], [200, true]);
}

async function access() {
  const people = { "company Admin": "ada", "Admin of one site": "sana", Planner: "pia", Technician: "tom", "contractor guest": "gus" };
  const calls = Object.fromEntries(await Promise.all(Object.entries(people).map(async ([name, who]) => [name, await signIn("access", who)])));
  const issued = await calls["company Admin"](`/api/agents/${ids.gauge}/keys`, {}, "POST");
  assert.ok(issued.status < 300, issued.text.slice(0, 200));
  calls["agent key, Admin at that site"] = caller("access", { authorization: `Bearer ${issued.json.key.key}` });
  calls["signed out"] = caller("access");
  const id = (await calls["company Admin"]("/api/full-exports/restored")).json.restored.id;
  const table = {};
  // Close last, and only the company Admin's may work.
  for (const [name, call] of Object.entries(calls).reverse())
    table[name] = [
      (await call("/api/full-exports/restored")).status,
      (await call(`/api/sites/${ids.tinmill}/off-since-restore`)).status,
      (await call(`/api/sites/${ids.nord}/off-since-restore`)).status,
      (await call("/api/full-exports/restored/close", { id })).status,
    ];
  check(REAL, "access", "overview, off at Tinmill, off at Nordhall, Close", table, {
    "signed out": [401, 401, 401, 401],
    "agent key, Admin at that site": [403, 403, 403, 403],
    "contractor guest": [404, 404, 404, 404],
    Technician: [404, 403, 404, 404],
    Planner: [404, 403, 404, 404],
    "Admin of one site": [404, 200, 404, 404],
    "company Admin": [200, 200, 200, 200],
  });
  const ada = calls["company Admin"];
  check(REAL, "access", "Close: malformed id, unknown id", [(await ada("/api/full-exports/restored/close", { id: "x" })).status, (await ada("/api/full-exports/restored/close", { id: randomUUID() })).status], [400, 404]);
}

async function leaks() {
  const ada = await signIn("look", "ada");
  const { sites } = (await ada("/api/full-exports/restored")).json.restored;
  check("REAL (site hidden by the test, SEEDED)", "2", "once the quarry is hidden, the real server names it no more", sites, { mail: [ids.nord, ids.tinmill], ai: [ids.nord, ids.tinmill, ids.shed] });
  const answers = [(await ada("/api/full-exports/restored")).text, ...(await Promise.all(["tinmill", "nord", "shed", "home", "yard"].map(async (k) => (await ada(`/api/sites/${ids[k]}/off-since-restore`)).text)))].join("\n");
  const hashes = [...(await rows("look", "SELECT key_hash AS h FROM agent_key UNION SELECT link_hash FROM login WHERE link_hash IS NOT NULL UNION SELECT password_hash FROM login WHERE password_hash IS NOT NULL UNION SELECT token_hash FROM auth_session")).map((r) => r.h)];
  const never = { ...old, PASSWORD, agentKey: before.agentKey, invite: before.invite, reset: before.reset, phone: before.phone, web: before.web };
  const found = (text) => [...Object.entries(never).filter(([, v]) => text.includes(v)).map(([k]) => k), ...hashes.filter((h) => text.includes(h)).map(() => "a hash")];
  check(REAL, "leaks", "secrets and hashes looked for", [Object.keys(never).length, hashes.length > 3], [9, true]);
  check(REAL, "leaks", "in the overview and five sites' answers", found(answers), []);
  check(REAL, "leaks", "words like password, key, token, hash or link as field names there", [...answers.matchAll(/"([a-z_]*(?:password|secret|token|hash|link|key|last4)[a-z_]*)":/g)].map((m) => m[1]).filter((k) => k !== "passwords"), []);
  check(REAL, "leaks", "in the logs of every server of this run", Object.keys(running).flatMap((copy) => found(readFileSync(running[copy].log, "utf8"))), []);
}

await Promise.all([quiet, access, leaks].map((job) => job().catch((e) => check("-", job.name, "stopped early", String(e.stack).slice(0, 400), "to finish"))));
const failed = results.filter((r) => !r.pass).length;
console.log(`${results.length - failed} passed, ${failed} failed`);
writeFileSync(join(import.meta.dirname, "server.results.json"), `${JSON.stringify(results, null, 1)}\n`);
process.exit(failed ? 1 : 0);
