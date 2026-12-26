// Item 7: a local model that lost its token gets nothing until an Admin sets it
// up again (#1487). See README.md.
//   SERVERS=<file from COPIES=wait,token,switch,before node serve.mjs …> node local-model.mjs
// The model is a local fake for each copy that writes down every request.
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { browser, check, ids, LONG, open, pause, results, running, until } from "./lib.mjs";

const REAL = "REAL";
const { controlPort, dbPort, ports } = JSON.parse(readFileSync(process.env.SERVERS, "utf8"));
const pg = createRequire(join(process.env.HUM_TREE ?? "/home/user/hum", "apps/server/package.json"))("pg");
const control = async (what, copy, more = "") => (await fetch(`http://127.0.0.1:${controlPort}/${what}?copy=${copy}${more}`)).json();
const log = async (copy, from = 0) => (await control("log", copy)).slice(from).map(({ path, authorization }) => `${path}${authorization ? " with authorization" : ""}`);
const owner = async (copy, run) => {
  const url = new URL(running[copy].db);
  url.username = "postgres";
  const db = new pg.Client({ connectionString: url.href });
  await db.connect();
  try { return await run((text, args) => db.query(text, args).then((r) => r.rows)); } finally { await db.end(); }
};
/** What this copy's server looked up or connected to, its own database left out. */
const outgoing = (copy) => [...new Set(readFileSync(running[copy].trace, "utf8").split("\n").map((l) => l.split(" ").slice(1).join(" ")).filter((l) => /^connect|^lookup [a-z]/.test(l) && !l.endsWith(`:${dbPort}`) && l !== "lookup localhost"))]
  .map((l) => l.replace(`:${running[copy].local}`, ":<local model>").replace(`:${ports.provider}`, ":<provider>").replace(`:${ports.relay}`, ":<relay>"));
const api = async (b, path, data, method = data ? "POST" : "GET") => {
  const res = await b.ctx.request.fetch(b.url + path, { method, headers: { origin: b.url }, data });
  return { status: res.status(), json: await res.json().catch(() => null) };
};
const setupState = async (b) => ({
  mode: await b.page.locator('main input[type="radio"]:checked').evaluateAll((all) => all.map((e) => e.value)),
  provider: (await b.page.locator("main .ai-panel [aria-haspopup=listbox]").allInnerTexts()).map((t) => t.trim()),
  secret: await b.page.locator('main input[type="password"]').evaluateAll((all) => all.map((e) => e.value)),
});
const START = { mode: ["local"], provider: ["Shed server"], secret: [""] };
const aiSetup = (b) => b.h1.filter({ hasText: "AI provider setup" }).waitFor();
const save = (b) => b.page.getByRole("button", { name: "Save provider mode" });
const settings = async (b, site = ids.shed) => (await api(b, `/api/sites/${site}/ai`)).json;
const left = async (b) => { const { restored } = (await api(b, "/api/full-exports/restored")).json; return restored && [restored.remaining.ai, restored.sites.ai.length]; };
const marked = async (b) => (await api(b, `/api/sites/${ids.shed}/off-since-restore`)).json.off.ai;
const DRAFT = { request: "Pumps by downtime", earlier: [], chart: null, picked: { measure: null, asset_type: null } };
const draft = (b, site = ids.shed) => api(b, `/api/sites/${site}/report-drafts/ask`, DRAFT);

/** Each thing in Hum that asks AI, and what it answers when there is none. */
async function useEverything(b, site, order, asset) {
  const at = `/api/sites/${site}`;
  const monday = new Date(Date.now() - ((new Date().getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
  const scope = { source: "backlog", filters: { asset: null, location: null, priority: null, assignee: null }, from: null };
  const out = {};
  const say = ({ status, json }) => json?.state ?? json?.reason ?? json?.available ?? json?.ai_on ?? json?.reading ?? json?.error ?? JSON.stringify(json);
  out["Ask Hum"] = say(await api(b, `${at}/ask`, { scope, access: null, questions: ["How many are open?"] }));
  out["report draft"] = say(await draft(b, site));
  out["backlog question"] = say(await api(b, `${at}/backlog/follow-up`, { question: "Which are urgent?" }));
  out["week draft"] = [say(await api(b, `${at}/weeks/${monday}/draft`)), say(await api(b, `${at}/weeks/${monday}/draft`, {}))];
  out["PM drafts"] = say(await api(b, `${at}/pm-drafts`));
  out["nameplate reading"] = say(await api(b, `${at}/nameplate-reads/availability`));
  if (asset) out["PM draft from words"] = say(await api(b, `${at}/pm-drafts`, { asset_id: asset, description: "Grease the pump every month" }));
  if (order) out["similar fixes"] = [say(await api(b, `/api/work-orders/${order}/similar-fixes/summary`)), say(await api(b, `/api/work-orders/${order}/similar-fixes/summary`, {}))];
  return out;
}

async function planLook(copy) {
  // Time and a finished cycle make a PM due for an AI look. The restore marks the old ones as looked at.
  return owner(copy, async (query) => {
    await query("BEGIN; SET LOCAL session_replication_role=replica; DELETE FROM pm_interval_look; COMMIT");
  });
}
const looked = (copy) => owner(copy, (query) => query("SELECT count(*)::int AS n FROM pm_interval_look").then(([{ n }]) => n));

const jobs = {
  async wait() {
    const copy = "wait";
    const { order, asset } = await owner(copy, async (query) => ({
      order: (await query("SELECT id FROM work_order WHERE site_id=$1 ORDER BY code LIMIT 1", [ids.shed]))[0].id,
      asset: (await query("SELECT id FROM asset WHERE site_id=$1", [ids.shed]))[0].id,
    }));
    const b = await open(copy, "ada", { site: "Shed Row" });
    const view = await settings(b);
    check(REAL, "7", "the site's settings, as the server answers them", [view.mode, view.resume_mode, view.status, view.saved], ["local", null, { kind: "unavailable", reason: "unreachable", provider: { id: "shed", label: "Shed server" } }, null]);

    // By API, everywhere.
    const OFF = { "Ask Hum": "ai_off", "report draft": "ai_off", "backlog question": "ai_off", "week draft": [false, "role_refused"], "PM drafts": false, "nameplate reading": false };
    check(REAL, "7", "AI features by API at the local-model site", await useEverything(b, ids.shed, order, asset), { ...OFF, "PM draft from words": "ai_off", "similar fixes": [false, false] });
    check(REAL, "7", "and at the own-key and own-agent sites", [await useEverything(b, ids.tinmill), await useEverything(b, ids.nord)], [OFF, OFF]);
    // A week draft is a Planner's to ask for, so Pia gets the role here too.
    await api(b, `/api/people/${ids.pia}/roles`, { scope: "site", site_id: ids.shed, roles: ["Planner"], from: [] }, "PATCH");
    const pia = await open(copy, "pia", { site: "Shed Row" });
    check(REAL, "7", "a Planner's week draft there and at the own-key site", [(await useEverything(pia, ids.shed))["week draft"], (await useEverything(pia, ids.tinmill))["week draft"]], [[false, "ai_off"], [false, "ai_off"]]);
    await pia.ctx.close();
    // Import matching: reading the columns, then a preview with them matched.
    const file = Buffer.from("ID,Name\nL9,Press Hall\n").toString("base64");
    const preview = (site, mapping) => api(b, `/api/sites/${site}/imports/preview`, { file_name: "again.csv", file, ...(mapping && { mapping }) });
    check(REAL, "7", "import matching runs at all three", (await Promise.all([ids.shed, ids.tinmill, ids.nord].map((site) => preview(site, { kind: "location", columns: [null, "name"], identify: 0 })))).map((r) => r.status), [200, 200, 200]);

    // In the browser: the settings, the switches, Ask Hum.
    await b.go("ai");
    await b.page.getByRole("button", { name: /Provider setup/ }).waitFor();
    const main = await b.main();
    check(REAL, "7", "the overview: what it says, no Try again, features send nothing", [main.includes("AI provider must be set up again"), /AI is on|couldn’t be reached|Try again/.test(main), main.match(/Sends nothing while the provider is unavailable/g)?.length > 5, /Sends (the|request|asset|question)/.test(main)], [true, false, true, false]);
    await b.shot("after-local-model-overview-1280");
    const features = b.page.getByRole("switch");
    for (const word of ["off", "on"]) {
      await features.nth(1).press("Space");
      await b.page.getByText(new RegExp(`turned ${word}`)).first().waitFor();
      await pause(300);
    }
    await features.first().press("Space");
    await until("AI off", async () => (await settings(b)).mode === "off");
    await pause(500);
    const off = await settings(b);
    await features.first().press("Space");
    await aiSetup(b);
    check(REAL, "7", "a feature off and on, then AI off, then on: On opens setup and saves nothing; still on the list", [off.resume_mode, (await settings(b)).mode, await setupState(b), await left(b)], ["local", "off", START, [3, 3]]);
    await b.page.getByRole("button", { name: "Ask Hum" }).first().click();
    await pause(800);
    const box = b.page.getByPlaceholder("Ask about these jobs");
    const typed = (await box.count()) === 1 && (await box.isEnabled());
    if (typed) { await box.fill("How many are open?"); await b.page.keyboard.press("Enter"); await pause(800); }
    check(REAL, "7", "Ask Hum opened in the browser: a question could be sent", typed, false);
    await b.page.keyboard.press("Escape");
    // Back to the mode the restore left, so what follows is the restored state.
    await owner(copy, (query) => query(`BEGIN; SET LOCAL session_replication_role=replica; UPDATE site_ai_setting SET mode='local', resume_mode=NULL WHERE site_id='${ids.shed}'; COMMIT`));

    // The server restarts with a PM due for its AI look, and a minute's sweeps pass.
    check(REAL, "7", "requests at the model before the restart, at every site", [await log(copy), outgoing(copy)], [[], []]);
    await planLook(copy);
    await control("restart", copy);
    await until("the first sweep's look", async () => (await looked(copy)) === 2, 20_000);
    await planLook(copy);
    await until("the next minute's look", async () => (await looked(copy)) === 2, 75_000);
    check(REAL, "7", "after a restart and two sweeps that each reached two PMs waiting for AI", [await log(copy), outgoing(copy)], [[], []]);

    // Open, then a check that fails.
    await b.list();
    await b.press("Open AI", true);
    await aiSetup(b);
    check(REAL, "7", "Open lands in setup: server chosen, no token, Save, Cancel and Off possible", [await setupState(b), await save(b).isEnabled(), await b.page.getByRole("button", { name: "Cancel", exact: true }).isEnabled(), await b.page.getByRole("radio", { name: /^Off/ }).isEnabled()], [START, true, true, true]);
    await b.page.getByRole("button", { name: "Cancel", exact: true }).click();
    await pause(200);
    const cancelled = await setupState(b);
    await b.page.locator(".ai-mode", { hasText: "Local model" }).getByRole("button", { name: "Set up" }).click();
    check(REAL, "7", "Cancel closes it with nothing chosen, and it opens again", [cancelled.provider, (await setupState(b)).mode, await log(copy)], [[], ["local"], []]);
    await b.list();
    await b.press("Open AI", true);
    await aiSetup(b);
    await control("fail", copy, "&on=1");
    await save(b).click();
    await b.page.getByRole("alert").first().waitFor();
    await pause(500);
    await draft(b);
    check(REAL, "7", "a failed check: one request, the check; the count, the marker and the lost token stay; a feature then sends nothing", [await log(copy), await left(b), (await marked(b))?.provider.id, (await settings(b)).saved], [["/check"], [3, 3], "shed", null]);
    await b.shot("after-local-model-check-failed-1280");
    await control("fail", copy, "&on=0");
    await b.page.getByRole("button", { name: "Try again" }).click();
    await b.page.getByText(/AI now uses/).waitFor();
    const during = await log(copy, 1);
    check(REAL, "7", "Save without a token: one request, the check, with no authorization; marker gone, count down by one", [during, await marked(b), await left(b)], [["/check"], null, [2, 2]]);
    const saved = await settings(b);
    check(REAL, "7", "the site now", [saved.mode, saved.status.kind, saved.saved], ["local", "ready", { mode: "local", profile: { id: "shed", label: "Shed server" }, secret: null }]);
    const from = (await log(copy)).length;
    await draft(b);
    check(REAL, "7", "then one feature makes one real request", await log(copy, from), ["/ask"]);
    check(REAL, "7", "the recorder kept path, time and whether an authorization header came, no more", Object.keys((await control("log", copy))[0]), ["path", "at", "authorization"]);
    await b.list();
    await b.press("Open AI", true);
    await aiSetup(b);
    check(REAL, "7", "Open then goes to the next listed site", [await setupState(b), (await b.main()).startsWith("Nordhall Works")], [{ mode: ["own_agent"], provider: ["Mill helper"], secret: [""] }, true]);
    check(REAL, "7", "the outside provider was never reached", outgoing(copy).filter((l) => /provider/.test(l)), []);
    check(REAL, "7", "page errors", b.errors, []);
  },

  async token() {
    const copy = "token";
    const b = await open(copy, "ada", { site: "Shed Row" });
    await b.list();
    await b.press("Open AI", true);
    await aiSetup(b);
    check(REAL, "7", "with a token: setup before it, no request yet", [await setupState(b), await log(copy)], [START, []]);
    await b.page.locator('main input[type="password"]').first().fill(randomUUID());
    await b.page.getByText(/AI now uses/).waitFor({ state: "detached" });
    await save(b).click();
    await b.page.getByText(/AI now uses/).waitFor();
    const during = await log(copy);
    check(REAL, "7", "Save with a token: one request, the check, with authorization; marker gone, count down by one", [during, await marked(b), await left(b), (await settings(b)).saved.secret !== null], [["/check with authorization"], null, [2, 2], true]);
    const from = (await log(copy)).length;
    await draft(b);
    check(REAL, "7", "then one feature makes one real request, with it", await log(copy, from), ["/ask with authorization"]);
    await b.list();
    await b.press("Open AI", true);
    await aiSetup(b);
    check(REAL, "7", "Open then goes to the next listed site", (await setupState(b)).mode, ["own_agent"]);
    check(REAL, "7", "page errors", b.errors, []);
  },

  // The local site as the next one, reached by a switch.
  async switch() {
    const copy = "switch";
    const b = await open(copy, "ada", { site: LONG });
    for (const [site, mode, profile_id] of [[ids.nord, "own_agent", "helper"], [ids.tinmill, "own_key", "sample"]]) {
      const { version } = await settings(b, site);
      const done = await api(b, `/api/sites/${site}/ai/provider`, { version, mode, profile_id, secret: randomUUID() });
      if (done.status !== 200) throw new Error(`setup ${done.status}`);
    }
    for (const [name, size] of [["1280", [1280, 900]], ["390", [390, 844]]]) {
      const c = await open(copy, "ada", { site: LONG, size, scale: 2 });
      await c.list();
      await c.press("Open AI", true);
      await aiSetup(c);
      await pause(400);
      check(REAL, "7", `${name}: Open from another site switches and lands in setup, server chosen, no request`, [await setupState(c), (await c.main()).includes("Shed Row") || name === "390", await c.wide(), await log(copy), c.errors], [START, true, 0, [], []]);
      await c.shot(`after-open-local-model-${name}`);
      if (name === "390") {
        await save(c).click();
        await c.page.getByText(/AI now uses/).waitFor();
        check(REAL, "7", "saved there: AI has left the list", [(await left(c)), (await log(copy))[0]], [[0, 0], "/check"]);
      }
      await c.ctx.close();
    }
    // e88eaa334's build, the same press from the same restored site.
    for (const [name, size] of [["1280", [1280, 900]], ["390", [390, 844]]]) {
      const c = await open("before", "ada", { site: "Shed Row", size, scale: 2 });
      await c.list();
      await c.press("Open AI", true);
      await c.h1.filter({ hasText: "AI" }).waitFor();
      await pause(900);
      await c.shot(`before-open-local-model-${name}`);
      await c.ctx.close();
    }
  },

  // An install that no longer offers that server.
  async gone() {
    const b = await open("before", "ada", { site: "Shed Row" }); // signs in; the page below is the new build's copy
    await b.ctx.close();
    const c = await open("token2" in running ? "token2" : "switch", "ada", { site: "Shed Row", route: (ctx) => ctx.route(`**/api/sites/${ids.shed}/ai`, async (route) => {
      const body = await (await route.fetch()).json();
      Object.assign(body, { mode: "local", saved: null, status: { kind: "unavailable", reason: "profile_removed", provider: { id: "shed", label: "Shed server" } } });
      body.catalog.local_servers = body.catalog.local_servers.filter(({ id }) => id !== "shed");
      await route.fulfill({ json: body });
    }) });
    await c.ctx.route("**/off-since-restore", async (route) => {
      const body = await (await route.fetch()).json();
      body.off.ai = { mode: "local", provider: { id: "shed", label: "Shed server" } };
      await route.fulfill({ json: body });
    });
    await c.go("ai");
    await c.page.getByText("Provider in use").waitFor();
    await c.page.getByRole("button", { name: /Provider setup/ }).waitFor();
    const words = await c.main();
    await c.page.getByRole("button", { name: /Provider setup/ }).click();
    await aiSetup(c);
    const none = await setupState(c);
    await c.page.locator(".ai-mode", { hasText: "Local model" }).getByRole("button", { name: "Set up" }).click();
    const open_ = await setupState(c);
    await c.page.locator("main .ai-panel [aria-haspopup=listbox]").click();
    await c.page.getByRole("option", { name: "Barn server" }).click();
    check("MOCKED", "7", "a server no longer offered: nothing filled in, the form works with another", [words.includes("no longer offered"), none.provider, open_.provider, (await setupState(c)).provider, await save(c).isEnabled()], [true, [], ["Choose…"], ["Barn server"], true]);
    check("MOCKED", "7", "page errors", c.errors, []);
  },
};

const only = process.env.ONLY?.split(",");
const run = (name) => (only && !only.includes(name) ? null : jobs[name]().catch((e) => check("-", name, "stopped early", String(e.stack ?? e).slice(0, 600), "to finish")));
await Promise.all([run("wait"), run("token"), (async () => { await run("switch"); await run("gone"); })()]);
await browser.close();
const failed = results.filter(({ pass }) => !pass).length;
console.log(`${results.length - failed} passed, ${failed} failed`);
if (!only) writeFileSync(join(import.meta.dirname, "local-model.results.json"), `${JSON.stringify(results, null, 1)}\n`);
process.exit(failed ? 1 : 0);
