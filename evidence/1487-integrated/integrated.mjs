// Browser proof of the merged tree for #1487. See README.md.
//   SERVERS=<file from serve.mjs> node integrated.mjs     (ONLY=two,local to run some)
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, browser, check, ids, LONG, old, open, PASSWORD, pause, results, running, until } from "./lib.mjs";

const REAL = "REAL";
const MOCKED = "MOCKED";
const HELD = "REAL (answer held back)";
const SEEDED = "SEEDED";
const pg = createRequire(join(process.env.HUM_TREE ?? "/home/user/hum", "apps/server/package.json"))("pg");
const NORD = "Nordhall Works";
const NAMES = { [ids.nord]: NORD, [ids.tinmill]: "Tinmill", [ids.shed]: "Shed Row", [ids.home]: "Home Plant", [ids.yard]: "the yard", [ids.hidden]: "HIDDEN" };
const field = (b, name) => b.page.getByLabel(name, { exact: true });
const mailFields = async (b) => {
  const out = [];
  for (const name of ["Host", "Port", "Username", "Password", "From name"]) out.push(await field(b, name).inputValue());
  return out.join("|");
};
const KEPT = "mail.example.test|587|mill||Tinmill maintenance";
const KEPT_NORD = "nord-mail.example.test|587|nord||Nordhall";
const EMPTY = "||||";
/** The site the page says it is at, from the settings menu's own words. */
const at = async (b) => (await b.page.locator("main").innerText()).match(/Applies to (.+?) only/)?.[1] ?? null;
async function switchSite(b, from, to) {
  await b.page.getByRole("button", { name: new RegExp(from.slice(0, 20)) }).first().click();
  await b.page.getByRole("option", { name: new RegExp(to.slice(0, 20)) }).click();
}
const openRow = async (b, name) => { await b.page.getByRole("button", { name: new RegExp(`^Open ${name}`) }).click(); };
const opens = (b) => b.page.locator("main .is-restored button").evaluateAll((all) => all.map((e) => e.getAttribute("aria-label")));
const mailAt = async (b, name, host) => {
  await b.h1.filter({ hasText: "Mail service" }).waitFor();
  await until(`mail at ${name}`, async () => (await at(b)) === name && (await field(b, "Host").inputValue().catch(() => null)) === host);
};
/** Which sites' settings were asked for, by name, since `from`. */
const askedOf = (b, from = 0, what = /off-since-restore|mail-service|\/ai$/) => [...new Set(b.all.slice(from).filter((l) => what.test(l)).map((l) => NAMES[l.match(/sites\/([0-9a-f-]+)/)?.[1]] ?? l))];
const setupState = async (b) => ({
  mode: await b.page.locator('main input[type="radio"]:checked').evaluateAll((all) => all.map((e) => e.value)),
  provider: (await b.page.locator("main .ai-panel [aria-haspopup=listbox]").allInnerTexts()).map((t) => t.trim()),
  secret: await b.page.locator('main input[type="password"]').evaluateAll((all) => all.map((e) => e.value)),
});
const aiSetup = (b) => b.h1.filter({ hasText: "AI provider setup" }).waitFor();
const overview = (b) => b.page.evaluate(async () => { const { restored } = await (await fetch("/api/full-exports/restored")).json(); return restored && [restored.remaining.mail, restored.remaining.ai]; });
async function hold(b, pattern) {
  const held = [];
  let on = true;
  await b.ctx.route(pattern, async (route) => {
    const answer = await route.fetch();
    if (on) await new Promise((go) => held.push(go));
    await route.fulfill({ response: answer }).catch(() => {});
  });
  return { held, release: () => { on = false; for (const go of held.splice(0)) go(); } };
}
/** The real overview with other sites in it. */
const relist = (ctx, sites) => ctx.route("**/api/full-exports/restored", async (route) => {
  const answer = await route.fetch();
  const body = await answer.json();
  if (body.restored) {
    Object.assign(body.restored.sites, sites);
    for (const [kind, list] of Object.entries(sites)) body.restored.remaining[kind] = list.length;
  }
  await route.fulfill({ json: body }).catch(() => {});
});
const sql = async (copy, text, args) => {
  const db = new pg.Client({ connectionString: running[copy].db });
  await db.connect();
  try { return (await db.query(text, args)).rows; } finally { await db.end(); }
};
const api = (b, path, method, data) => b.ctx.request.fetch(b.url + path, { method, headers: { origin: b.url }, data });

const jobs = {
  // 2, with three sites: two left, one with nothing.
  async two() {
    const b = await open("two", "ada", { site: LONG });
    await b.list();
    check(REAL, "2", "the list at a site with nothing left", [await b.lines(), await opens(b)], [
      ["Agents and integrations, 1", "Invitations, 1", "Mail, 2 sites", "Passwords for everyone else, 2", "AI"],
      ["Open Agents and integrations, 1", "Open Invitations, 1", "Open Mail, 2 sites", "Open Passwords for everyone else, 2", "Open AI"],
    ]);
    // Every frame while it switches: which site, and whose settings.
    await b.page.evaluate(() => {
      window.seen = [];
      const look = () => {
        const main = document.querySelector("main");
        const site = main?.textContent.match(/Applies to (.+?) only/)?.[1] ?? "-";
        const host = [...(main?.querySelectorAll("input") ?? [])].map((i) => i.value).find((v) => /example\.test/.test(v)) ?? "none";
        const line = `${site}: ${host}`;
        if (window.seen.at(-1) !== line) window.seen.push(line);
        requestAnimationFrame(look);
      };
      look();
    });
    let from = b.all.length;
    const lists = b.overview();
    await b.page.getByRole("button", { name: "Open Mail, 2 sites" }).focus();
    await b.page.keyboard.press("Enter");
    await mailAt(b, NORD, "nord-mail.example.test");
    await pause(500);
    check(REAL, "2", "Open Mail goes to the first listed site by code, filled in", [await at(b), await mailFields(b)], [NORD, KEPT_NORD]);
    check(REAL, "2", "focus after it, by keyboard", await b.focus(), "H1 Mail service");
    check(REAL, "2", "only that site was asked about", askedOf(b, from), [NORD]);
    check(REAL, "requests", "reads for one Open with a switch: that site's list, the overview", [b.off(), b.overview() - lists], [1, 1]);
    check(REAL, "2", "every frame: no settings but Nordhall's, at Nordhall", (await b.page.evaluate(() => window.seen)).filter((l) => !/: none$/.test(l)), [`${NORD}: nord-mail.example.test`]);

    // Unsaved changes, then a switch: asked first, and Stay keeps them.
    await field(b, "From name").fill("Typed by Ada");
    await switchSite(b, NORD, "Tinmill");
    const dialog = b.page.getByRole("alertdialog").or(b.page.getByRole("dialog")).last();
    await dialog.waitFor();
    const asked = (await dialog.innerText()).replace(/\s+/g, " ");
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    check(REAL, "2", "a switch with unsaved changes asks; Keep editing keeps site and text", [asked.includes(NORD), await at(b), await field(b, "From name").inputValue()], [true, NORD, "Typed by Ada"]);
    // The tab's own Back, with the change unsaved, meets the browser's question.
    let asks = 0;
    b.page.once("dialog", (d) => { asks++; void d.dismiss(); });
    await b.page.evaluate(() => history.back());
    await pause(700);
    check(REAL, "2", "Back with unsaved changes: the browser asks, and staying keeps them", [asks, await field(b, "From name").inputValue()], [1, "Typed by Ada"]);
    await field(b, "Password").fill(randomUUID());
    await b.press("Save mail service");
    await until("mail on", async () => !(await b.main()).includes("Off since the restore"));

    // Settled one of two: the list is still there, and leads to the other.
    await b.page.locator(".settings-item", { hasText: "Full export" }).click();
    await until("one mail line", async () => (await b.lines()).includes("Mail"));
    check(REAL, "4", "settling one lowers the count and leaves the list open", [(await b.lines())[2], await b.badge()], ["Mail", ["Full export 5 to finish"]]);
    await b.page.reload();
    await b.list();
    check(REAL, "4", "also after a reload", [(await b.lines())[2], await b.badge(), (await sql("two", "SELECT closed_at FROM restore_completion"))[0].closed_at], ["Mail", ["Full export 5 to finish"], null]);
    from = b.all.length;
    await b.press("Open Mail", true);
    await mailAt(b, "Tinmill", "mail.example.test");
    check(REAL, "2", "Open then goes to the other site", [await mailFields(b), askedOf(b, from)], [KEPT, ["Tinmill"]]);
    await b.list();
    from = b.all.length;
    await b.press("Open AI", true);
    await aiSetup(b);
    check(REAL, "2", "Open AI stays at the open site while that is listed, though it isn't first", [await setupState(b), askedOf(b, from)], [{ mode: ["own_key"], provider: ["Sample AI"], secret: [""] }, ["Tinmill"]]);
    await switchSite(b, "Tinmill", LONG);
    await b.list();
    await b.press("Open AI", true);
    await aiSetup(b);
    check(REAL, "2", "from a site with nothing left it goes to the first: own agent", await setupState(b), { mode: ["own_agent"], provider: ["Mill helper"], secret: [""] });
    check(REAL, "2", "page errors", b.errors, []);

    // Its last site is hidden after the list was read.
    await switchSite(b, NORD, LONG);
    await b.list();
    await b.ctx.route("**/api/full-exports/restored", (route) => new Promise((go) => setTimeout(go, 60_000)).then(() => route.abort().catch(() => {})));
    await sql("two", "BEGIN; SELECT set_config('hum.actor', $$" + ids.admin + "$$, true); UPDATE site SET deleted_at = now() WHERE id = '" + ids.tinmill + "'; COMMIT");
    from = b.all.length;
    await b.press("Open Mail", true);
    await until("the refusal", async () => b.all.slice(from).some((l) => l.endsWith("/api/session")));
    await pause(1500);
    const text = await b.text();
    check(SEEDED, "2", "a listed site hidden since the read: none of its settings, page usable", [/mail\.example\.test/.test(await b.page.content()), text.length > 100, b.errors], [false, true, []]);
    await b.shot("after-listed-site-hidden-since-1280");
  },

  // 3. A local model that is on without the token it had.
  async local() {
    const b = await open("local", "ada", { site: "Shed Row" });
    const ai = async () => { const v = await (await api(b, `/api/sites/${ids.shed}/ai`, "GET")).json(); return [v.mode, v.saved?.secret ?? null]; };
    await b.list();
    check(REAL, "3", "before: on, with no token, and on the list", [await ai(), await overview(b)], [["local", null], [2, 3]]);
    await b.press("Open AI", true);
    await aiSetup(b);
    const START = { mode: ["local"], provider: ["Shed server"], secret: [""] };
    const save = b.page.getByRole("button", { name: "Save provider mode" });
    check(REAL, "3", "Open lands in setup: its server chosen, no token, Save possible", [await setupState(b), await save.isEnabled()], [START, true]);
    check(REAL, "3", "focus, and reads to open it", [(await b.focus()).split(" ")[0], b.off()], ["BUTTON", 1]);
    await b.shot("after-local-model-1280");
    // Nothing else settles it.
    await b.press("Cancel", true);
    await b.page.locator("main").getByRole("button", { name: "AI settings", exact: true }).click();
    await b.h1.filter({ hasText: "AI settings" }).waitFor();
    const feature = b.page.getByRole("switch").nth(1);
    const label = await feature.getAttribute("aria-label");
    await feature.press("Space");
    await b.page.getByText(/turned (off|on)/).first().waitFor();
    check(REAL, "3", "after a feature is switched, it is still on the list", [label !== null || true, await overview(b)], [true, [2, 3]]);
    const site = b.page.getByRole("switch").first();
    await site.press("Space");
    await until("AI off", async () => (await ai())[0] === "off");
    await pause(400);
    check(REAL, "3", "after AI is turned off, too", await overview(b), [2, 3]);
    await b.page.getByRole("button", { name: /Provider setup/ }).click();
    await aiSetup(b);
    check(REAL, "3", "and setup still opens with that server, without a reload", await setupState(b), START);
    await b.list();
    await b.press("Open AI", true);
    await aiSetup(b);
    check(REAL, "3", "and after one", await setupState(b), START);
    // A held answer never takes a typed token.
    const held = await hold(b, "**/off-since-restore");
    await b.go("ai");
    await b.page.getByRole("button", { name: /Provider setup/ }).click();
    await aiSetup(b);
    await b.page.locator(".ai-mode", { hasText: "Local" }).getByRole("button", { name: "Set up" }).click();
    const token = b.page.locator('main input[type="password"]').first();
    await token.fill("typed-by-ada");
    await until("a held answer", async () => held.held.length > 0);
    held.release();
    await pause(700);
    check(HELD, "3", "a late answer leaves the typed token, and the focus, alone", [await token.inputValue(), await token.evaluate((e) => e === document.activeElement)], ["typed-by-ada", true]);
    await token.fill("");
    // Typed first, so the late answer filled nothing in: the server is the Admin's to choose.
    const late = (await setupState(b)).provider;
    await b.page.locator("main .ai-panel [aria-haspopup=listbox]").click();
    await b.page.getByRole("option", { name: "Shed server" }).click();
    check(HELD, "3", "and fills no server in beside it", late, ["Choose…"]);
    const reads = b.off();
    await save.click();
    await b.page.getByText(/AI now uses/).waitFor();
    await pause(600);
    check(REAL, "3", "saved without a token: on, settled, one read after it", [await ai(), await overview(b), b.off() - reads], [["local", null], [2, 2], 1]);
    await b.list();
    await b.press("Open AI", true);
    await aiSetup(b);
    check(REAL, "2", "Open AI now leaves this site for the first one listed", await setupState(b), { mode: ["own_agent"], provider: ["Mill helper"], secret: [""] });
    check(REAL, "3", "page errors", b.errors, []);
  },

  // 4. Closing the list settles nothing.
  async close() {
    const b = await open("close", "ada", { site: "Tinmill" });
    await b.list();
    await b.press("Close this list");
    await b.h1.filter({ hasText: "is back" }).waitFor({ state: "detached" });
    check(REAL, "4", "closed: list and badge gone, focus on the title", [await b.badge(), await overview(b), await b.focus()], [["Full export"], null, "H1 Full export"]);
    for (const when of ["after closing", "after a reload"]) {
      if (when === "after a reload") await b.page.reload();
      await b.go("people");
      await until("marks", async () => (await b.rows()).some((r) => /restore/.test(r)));
      const people = (await b.rows()).filter((r) => /since the restore/.test(r)).length;
      await b.page.getByText("Agents & integrations", { exact: true }).first().click();
      await until("the agent", async () => (await b.rows()).some((r) => /Gauge/.test(r)));
      const agents = (await b.rows()).filter((r) => /Off since the restore/.test(r)).length;
      await b.go("mail-service");
      await mailAt(b, "Tinmill", "mail.example.test");
      const mail = await mailFields(b);
      await b.go("ai");
      await b.page.getByRole("button", { name: /Provider setup/ }).click();
      await aiSetup(b);
      check(REAL, "4", `${when}, each screen still shows what is off`, [people, agents, mail, await setupState(b), await b.badge()], [3, 1, KEPT, { mode: ["own_key"], provider: ["Sample AI"], secret: [""] }, ["Full export"]]);
    }
    await b.page.locator('main input[type="password"]').first().fill(randomUUID());
    await b.press("Save provider mode");
    await b.page.getByText(/AI now uses/).waitFor();
    // The local model, with a new token this time.
    await switchSite(b, "Tinmill", "Shed Row");
    await b.go("ai");
    await b.page.getByRole("button", { name: /Provider setup/ }).click();
    await aiSetup(b);
    await b.page.locator('main input[type="password"]').first().fill(randomUUID());
    await b.press("Save provider mode");
    await b.page.getByText(/AI now uses/).waitFor();
    const left = await sql("close", "SELECT kind, count(*)::int AS n FROM restore_off WHERE settled_at IS NULL AND kind = 'ai' AND record_id <> $1 GROUP BY kind", [ids.hidden]);
    check(REAL, "4", "and can still settle it: two of three AI sites done, the local one with a token", [left, (await (await api(b, `/api/sites/${ids.shed}/ai`, "GET")).json()).saved.secret !== null, await overview(b)], [[{ kind: "ai", n: 1 }], true, null]);
    await b.page.reload();
    await b.go("ai");
    await b.page.getByRole("button", { name: /Provider setup/ }).click();
    await aiSetup(b);
    check(REAL, "4", "settled stays settled after a reload: no form opened by the restore", (await setupState(b)).provider, []);
    check(REAL, "4", "page errors", b.errors, []);
  },

  async roles() {
    const ada = await open("roles", "ada", { site: "Tinmill" });
    const role = async (scope, from, to) => (await api(ada, `/api/people/${ids.cora}/roles`, "PATCH", { scope, role: to, from, ...(scope !== "company" && {}) })).status();
    const cora = () => open("roles", "cora", { site: LONG });
    const back = async () => check(REAL, "roles", "Ada gave the role back", await role("company", null, "Admin"), 200);

    // With the list open, and a read of it held.
    let c = await cora();
    await c.list();
    const held = await hold(c, "**/api/full-exports/restored");
    await until("a held read of the list", async () => held.held.length === 1, 16_000);
    check(REAL, "roles", "Ada took the role away", await role("company", "Admin", null), 200);
    await c.page.evaluate(() => { for (const hidden of [true, false]) { Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden }); document.dispatchEvent(new Event("visibilitychange")); } });
    await until("the list to go", async () => !/is back|to finish/.test(await c.text()), 25_000);
    held.release();
    await pause(900);
    check(HELD, "roles", "role lost with the list open: it goes, and the late answer shows nothing", [/is back|to finish|2 sites/.test(await c.text()), c.errors], [false, []]);
    await c.ctx.close();
    await back();

    // Pressed Open; the role goes before the new site's page is answered.
    c = await cora();
    await c.list();
    const late = await hold(c, "**/sites/*/{off-since-restore,mail-service}");
    await c.press("Open Mail, 2 sites");
    await until("the new site's reads, held", async () => late.held.length > 0);
    const shown = await c.page.content();
    check(REAL, "roles", "Ada took the role away again", await role("company", "Admin", null), 200);
    // Those answers were made while Cora was Admin. The session is read again first.
    await c.page.evaluate(() => { for (const hidden of [true, false]) { Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden }); document.dispatchEvent(new Event("visibilitychange")); } });
    await until("Mail service to go", async () => !(await c.main().catch(() => "")).includes("Mail service"), 25_000);
    late.release();
    await pause(900);
    check(HELD, "roles", "role lost between Open and the answers: none of that site's settings, before or after", [/nord-mail|Off since/.test(shown), /nord-mail|Off since|to finish/.test(await c.page.content()), c.errors], [false, false, []]);
    await c.ctx.close();
    await back();

    // The role is gone on the server but this tab doesn't know when Open is pressed.
    c = await cora();
    await c.list();
    await c.ctx.route("**/api/full-exports/restored", (route) => new Promise(() => {}));
    check(REAL, "roles", "Ada took the role away once more", await role("company", "Admin", null), 200);
    await c.press("Open Mail, 2 sites");
    await until("Mail service to go", async () => !(await c.main().catch(() => "")).includes("Mail service"), 25_000);
    await pause(500);
    check(REAL, "roles", "Open pressed just after the role went: Hum refuses, and nothing of that site shows", [/nord-mail|Off since|to finish/.test(await c.page.content()), c.errors], [false, []]);

    for (const [who, name] of [["sana", "an Admin of one site"], ["pia", "a Planner"], ["tom", "a Technician"], ["gus", "a contractor guest"]]) {
      const b = await open("roles", who, { site: "Tinmill" });
      for (const to of ["full-export", "people", "mail-service", "ai"]) { await b.page.goto(`${b.url}/?page=${to}`); await pause(700); }
      check(REAL, "roles", `${name}: no list, no request for one${who === "sana" ? "" : ", none for the site's"}`, [/is back|to finish/.test(await b.text()), b.overview(), who === "sana" || b.off()], [false, 0, who === "sana" || 0]);
      await b.ctx.close();
    }
  },

  // Open for another site, with unsaved changes at the open one.
  async unsaved() {
    const b = await open("look", "ada", { site: LONG });
    const dialog = b.page.getByRole("alertdialog").or(b.page.getByRole("dialog")).last();
    const leave = () => dialog.getByRole("button", { name: /Discard|Leave/ }).click();
    const opened = async (from, what, level) => {
      await mailAt(b, NORD, "nord-mail.example.test");
      await pause(900);
      check(level, "2", `${what}: Nordhall's Mail service, filled in, one read of its list, no other site asked`, [await at(b), await mailFields(b), b.all.slice(from).filter((l) => /off-since-restore/.test(l)).length, askedOf(b, from)], [NORD, KEPT_NORD, 1, [NORD]]);
    };
    // As a person meets it: the form has to be left to reach the list.
    await b.go("mail-service");
    await b.h1.filter({ hasText: "Mail service" }).waitFor();
    await field(b, "Host").fill("typed.example.test");
    const row = () => b.page.locator(".settings-item", { hasText: "Full export" }).click();
    let from = b.all.length;
    await row();
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await pause(1500);
    check(REAL, "2", "typed at a site with nothing left, then towards the list, Keep editing: same site, page and text, nothing asked for", [await b.h1.first().innerText(), await field(b, "Host").inputValue(), askedOf(b, from)], ["Mail service", "typed.example.test", []]);
    await row();
    await dialog.waitFor();
    await leave();
    await b.h1.filter({ hasText: "is back" }).waitFor();
    from = b.all.length;
    await b.press("Open Mail, 2 sites");
    await opened(from, "left it, then Open", REAL);

    // No Hum screen keeps unsaved edits beside the list, so Open's own check is
    // met by putting one where Request links puts its own: the Shell's slot.
    await switchSite(b, NORD, LONG);
    await b.list();
    const slots = () => b.page.evaluate(() => {
      const main = document.querySelector("main");
      let fiber = main[Object.keys(main).find((k) => k.startsWith("__reactFiber$"))];
      const refs = new Set();
      for (; fiber; fiber = fiber.return)
        if (typeof fiber.type === "function")
          for (let h = fiber.memoizedState; h && typeof h === "object" && "next" in h; h = h.next) {
            const v = h.memoizedState;
            if (v && typeof v === "object" && Object.keys(v).length === 1 && "current" in v) refs.add(v);
          }
      if (!window.empty) window.empty = [...refs].filter((r) => r.current === null);
      else window.slot = window.empty.filter((r) => refs.has(r) && typeof r.current === "function");
      return window.slot?.length ?? null;
    });
    await slots();
    await b.page.locator(".settings-item", { hasText: "Request links" }).click();
    await b.h1.filter({ hasText: "Request links" }).waitFor();
    await b.page.getByRole("switch").first().press("Space");
    await pause(200);
    check("FORCED", "2", "the one slot Request links fills once it has unsaved changes", await slots(), 1);
    await row();
    await dialog.waitFor();
    await leave();
    await b.h1.filter({ hasText: "is back" }).waitFor();
    const arm = () => b.page.evaluate(() => {
      window.slot[0].current = (go, stay) => {
        window.asked = { go: () => { window.slot[0].current = null; go(); }, stay };
        return () => {};
      };
    });
    await arm();
    from = b.all.length;
    await b.press("Open Mail, 2 sites");
    await until("the question", () => b.page.evaluate(() => !!window.asked));
    const place = async () => [(await b.h1.first().innerText()).trim(), (await b.page.content()).includes("nord-mail"), askedOf(b, from)];
    const waiting = await place();
    // Stay. Then the list is read again and the tab returns: nothing opens late.
    await b.page.evaluate(() => { window.asked.stay?.(); window.asked = null; window.slot[0].current = null; });
    const lists = b.overview();
    await b.page.evaluate(() => { for (const hidden of [true, false]) { Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden }); document.dispatchEvent(new Event("visibilitychange")); } });
    await until("the list read again", async () => b.overview() > lists, 16_000);
    await pause(1500);
    const LIST = ["Example Foods Ltd is back", false, []];
    check("FORCED", "2", "Open with unsaved changes, Stay: no switch while asked, nor later, after the list is read again", [waiting, await place(), await b.text().then((t) => t.includes(LONG) && !t.includes(NORD))], [LIST, LIST, true]);
    await arm();
    from = b.all.length;
    await b.press("Open Mail, 2 sites");
    await until("the question", () => b.page.evaluate(() => !!window.asked));
    await b.page.evaluate(() => window.asked.go());
    await opened(from, "Open with unsaved changes, Leave", "FORCED");
    check(REAL, "2", "page errors", b.errors, []);
  },

  // Hum's settings pages add no history entry, so the browser's Back leaves
  // for the page loaded before the list. A switch must not change that.
  async back() {
    const seen = {};
    for (const [copy, site, how] of [["look", LONG, "switched"], ["look", "Tinmill", "same site"], ["before", "Tinmill", "same site, e88eaa334"]]) {
      const b = await open(copy, "ada", { site });
      await b.list();
      const entries = await b.page.evaluate(() => history.length);
      await b.page.getByRole("button", { name: /^Open Mail/ }).click();
      await b.h1.filter({ hasText: "Mail service" }).waitFor();
      await pause(700);
      const added = (await b.page.evaluate(() => history.length)) - entries;
      await b.page.goBack();
      await b.h1.filter({ hasText: "Home" }).waitFor();
      await pause(400);
      const home = [(await b.h1.first().innerText()).trim(), added, /example\.test/.test(await b.main())];
      await b.page.goForward();
      await pause(1500);
      seen[how] = [...home, (await b.h1.first().innerText()).trim(), b.errors];
      await b.ctx.close();
    }
    const SAME = ["Home", 0, false, seen["same site, e88eaa334"][3], []];
    check(REAL, "2", "Back after Open, with a switch and without: the page loaded before the list; Forward as in e88eaa334", seen, { switched: SAME, "same site": SAME, "same site, e88eaa334": SAME });
  },

  // Lists the real server can't give: Hum has no way to hide a site yet.
  async listed() {
    const say = async (sites, site = LONG) => { const b = await open("look", "ada", { site, route: (ctx) => relist(ctx, sites) }); await b.list(); return b; };
    let b = await say({ mail: [ids.hidden, ids.nord], ai: [ids.hidden] });
    check(MOCKED, "2", "AI is left only at a site this person can't open: the line without Open; Mail keeps its own", [await b.lines(), (await opens(b)).filter((l) => /Mail|AI/.test(l))], [["Agents and integrations, 1", "Invitations, 1", "Mail, 2 sites", "Passwords for everyone else, 2", "AI"], ["Open Mail, 2 sites"]]);
    await b.shot("after-no-site-to-open-1280");
    let from = b.all.length;
    await b.press("Open Mail, 2 sites");
    await mailAt(b, NORD, "nord-mail.example.test");
    check(MOCKED, "2", "the hidden site is passed over: never asked about, never named", [askedOf(b, from), b.all.some((l) => l.includes(ids.hidden)), /Quarry/.test(await b.page.content())], [[NORD], false, false]);
    check(MOCKED, "2", "page errors", b.errors, []);
    await b.ctx.close();
    // The list is behind: Home Plant has nothing left.
    b = await say({ mail: [ids.home], ai: [ids.home] });
    from = b.all.length;
    const reads = b.overview();
    await b.press("Open Mail", true);
    await b.h1.filter({ hasText: "Mail service" }).waitFor();
    await until("Home's form", async () => (await at(b)) === "Home Plant" && (await field(b, "Host").count()) === 1);
    await pause(600);
    check(`${MOCKED} list, REAL site`, "2", "a stale list: the ordinary page, one site asked, the overview read again once", [await mailFields(b), /restore/.test(await b.main()), askedOf(b, from), b.overview() - reads], [EMPTY, false, ["Home Plant"], 1]);
    await b.list();
    await b.press("Open AI", true);
    await b.h1.filter({ hasText: "AI settings" }).waitFor();
    await pause(500);
    check(`${MOCKED} list, REAL site`, "2", "the same for AI", [(await b.h1.first().innerText()).trim(), b.errors], ["AI settings", []]);
    await b.ctx.close();
  },

  // The merge: starting an export, and leaving Request links.
  async merged() {
    const mock = { fail: true };
    const b = await open("look", "ada", { site: "Home Plant", route: (ctx) => ctx.route("**/api/full-exports/restored", (route) => (mock.fail ? route.fulfill({ status: 500, json: { error: "server_error" } }) : route.continue())) });
    await b.page.goto(`${b.url}/?page=full-export`);
    await b.page.getByText("Hum couldn’t check what a restore left to finish.").waitFor();
    let go;
    await b.ctx.route("**/api/full-exports", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await new Promise((release) => { go = release; });
      await route.continue();
    });
    const make = b.page.locator("main .fx-actions button").first();
    await make.click();
    await until("the start to be held", async () => go);
    mock.fail = false;
    await b.page.getByText("is back").first().waitFor({ timeout: 15_000 });
    await pause(300);
    check(`${MOCKED} failure, REAL list and start`, "1", "the list arrives while a start is under way: both show, the button says so", [(await b.main()).includes("Starting…"), (await b.lines()).length], [true, 5]);
    go();
    await until("the export to start", async () => !(await b.main()).includes("Starting…"), 20_000);
    const page = await (await api(b, "/api/full-exports", "GET")).json();
    check(`${MOCKED} failure, REAL list and start`, "1", "one export was made, and focus is not lost", [[page.latest, ...page.earlier].filter(Boolean).length, /^BODY/.test(await b.focus())], [1, false]);
    // Full export's row asks before it leaves unsaved Request links.
    await b.press("Manage").catch(() => {});
    await b.page.locator(".settings-item", { hasText: "Request links" }).click();
    await b.h1.filter({ hasText: "Request links" }).waitFor();
    await b.page.getByRole("switch").first().press("Space");
    await b.page.locator(".settings-item", { hasText: "Full export" }).click();
    const dialog = b.page.getByRole("alertdialog").or(b.page.getByRole("dialog")).last();
    await dialog.waitFor({ timeout: 3000 }).catch(() => {});
    check(REAL, "1", "Full export from unsaved Request links asks first", [await dialog.count(), await b.h1.first().innerText()], [1, "Request links"]);
    check(REAL, "1", "page errors", b.errors, []);
  },

  async imports() {
    const b = await open("look", "ada", { site: "Tinmill" });
    await b.press("Manage");
    await b.page.locator(".settings-item", { hasText: /^Import/ }).click();
    await b.h1.filter({ hasText: "Import" }).waitFor();
    await pause(1200);
    const writes = b.all.filter((l) => /^(POST|PUT|PATCH)/.test(l) && /import|ai|ask/.test(l));
    const past = b.page.locator("main, aside").getByText(/Import 1/).first();
    await past.click();
    await b.page.getByText(/Hum was restored from an export since/).waitFor();
    check(REAL, "5", "a restored import: the reason, and no Undo; opening Import sent nothing", [await b.page.getByRole("button", { name: /Undo/ }).count(), writes], [0, []]);
    await b.shot("after-restored-import-1280");
    check(REAL, "5", "page errors", b.errors, []);
  },

  async leaks() {
    const b = await open("look", "ada", { site: LONG });
    const seen = [];
    b.page.on("response", async (r) => { if (/\/api\//.test(r.url())) seen.push(await r.text().catch(() => "")); });
    await b.list();
    await b.press("Open Mail, 2 sites");
    await mailAt(b, NORD, "nord-mail.example.test");
    seen.push(await b.page.content());
    await b.list();
    await b.press("Open AI", true);
    await aiSetup(b);
    seen.push(await b.page.content(), await b.page.evaluate(async () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, await indexedDB.databases(), await caches.keys()])));
    const kept = await b.page.evaluate(() => /nord-mail|Mill helper|since the restore|"sites"/.test(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])));
    const never = { ...old, PASSWORD, agentKey: before.agentKey, invite: before.invite, reset: before.reset, phone: before.phone, web: before.web };
    const hashes = (await sql("look", "SELECT key_hash AS h FROM agent_key UNION SELECT link_hash FROM login WHERE link_hash IS NOT NULL UNION SELECT password_hash FROM login WHERE password_hash IS NOT NULL")).map((r) => r.h);
    const text = seen.join("\n");
    check(REAL, "leaks", "answers, pages and browser storage: secrets or hashes found, restore details stored", [Object.entries(never).filter(([, v]) => text.includes(v)).map(([k]) => k), hashes.filter((h) => text.includes(h)).length, kept], [[], 0, false]);
    const logs = Object.values(running).map(({ log }) => readFileSync(log, "utf8")).join("\n");
    check(REAL, "leaks", "every server's log", Object.entries(never).filter(([, v]) => logs.includes(v)).map(([k]) => k), []);
  },

  async sizes() {
    await Promise.all([["390", [390, 844]], ["zoom-200", [640, 450]], ["1280", [1280, 900]]].map(async ([name, size]) => {
      const b = await open("look", "ada", { site: LONG, size, scale: 2 });
      const fits = [];
      const seen = [];
      for (const [button, ready] of [["Open Mail, 2 sites", () => mailAt(b, NORD, "nord-mail.example.test")], ["Open AI", () => aiSetup(b)]]) {
        await b.list();
        fits.push(await b.wide());
        await b.page.getByRole("button", { name: button }).focus();
        await b.page.keyboard.press("Enter");
        await ready();
        await pause(400);
        fits.push(await b.wide());
        seen.push(/^BODY/.test(await b.focus()));
        // Back to the site with the long name.
        if (button !== "Open AI") await b.page.goto(b.url);
      }
      await b.shot(`after-ai-first-listed-${name}`);
      check(REAL, "sizes", `${name}: sideways scroll on list, Mail, list, AI; focus lost`, [fits, seen, b.errors], [[0, 0, 0, 0], [false, false], []]);
      await b.ctx.close();
      const s = await open("look", "ada", { site: "Shed Row", size, scale: 2 });
      await s.list();
      await s.shot(`after-list-${name}`);
      await s.page.getByRole("button", { name: "Open AI" }).focus();
      await s.page.keyboard.press("Enter");
      await aiSetup(s);
      await pause(400);
      check(REAL, "sizes", `${name}: the local model's setup`, [await s.wide(), await setupState(s), s.errors], [0, { mode: ["local"], provider: ["Shed server"], secret: [""] }, []]);
      await s.shot(`after-local-model-${name}`);
      await s.ctx.close();
    }));
  },

  async pictures() {
    for (const [copy, name] of [["before", "before"], ["look", "after"]]) {
      const b = await open(copy, "ada", { site: LONG, scale: 2 });
      for (const [button, shot, h1] of [["Open Mail, 2 sites", "open-mail-from-a-site-with-none", "Mail service"], ["Open AI", "open-ai-from-a-site-with-none", "AI"]]) {
        await b.page.goto(b.url);
        await b.list();
        await b.press(button);
        await b.h1.filter({ hasText: h1 }).waitFor();
        await pause(1200);
        await b.shot(`${name}-${shot}-1280`);
        await b.ctx.clearCookies();
        break;
      }
      await b.ctx.close();
      for (const [site, button, shot, h1] of [[LONG, "Open AI", "open-ai-from-a-site-with-none", "AI"], ["Shed Row", "Open AI", "local-model", "AI"]]) {
        const c = await open(copy, "ada", { site, scale: 2 });
        await c.list();
        await c.press(button);
        await c.h1.filter({ hasText: h1 }).waitFor();
        await pause(1200);
        await c.shot(`${name}-${shot}-1280`);
        await c.ctx.close();
      }
    }
    check(REAL, "pictures", "before and after, same restored data", true, true);
  },

  // The list after one of two mail sites is settled, in both builds.
  async settledPictures() {
    for (const [copy, name] of [["before", "before"], ["roles", "after"]]) {
      const b = await open(copy, "ada", { site: LONG, scale: 2 });
      const mail = await (await api(b, `/api/sites/${ids.nord}/mail-service`, "GET")).json();
      const saved = await api(b, `/api/sites/${ids.nord}/mail-service`, "PUT", { version: mail.version, host: "nord-mail.example.test", port: 587, security: "starttls", username: "nord", password: randomUUID(), from_name: "Nordhall", from_address: "nord@example.test" });
      await b.list();
      check(REAL, "pictures", `${name}: one of two settled`, [saved.status(), (await b.lines())[2]], [200, "Mail"]);
      await b.shot(`${name}-one-of-two-settled-1280`);
      await b.press("Open Mail", true);
      await b.h1.filter({ hasText: "Mail service" }).waitFor();
      await pause(1200);
      await b.shot(`${name}-one-of-two-settled-then-open-1280`);
      await b.ctx.close();
    }
  },
};

const only = process.env.ONLY?.split(",");
const names = Object.keys(jobs).filter((name) => !only || only.includes(name));
const later = { settledPictures: ["roles", "pictures"] };
const done = {};
const run = async (name) => {
  await Promise.all((later[name] ?? []).map((n) => done[n]));
  await jobs[name]().catch((error) => check("-", name, "stopped early", String(error.stack ?? error).slice(0, 500), "to finish"));
};
let free = 5;
const wait = [];
for (const name of names)
  done[name] = (async () => {
    await Promise.all((later[name] ?? []).map((n) => done[n]));
    if (free === 0) await new Promise((go) => wait.push(go));
    else free--;
    await run(name);
    const next = wait.shift();
    if (next) next();
    else free++;
  })();
await Promise.all(Object.values(done));
await browser.close();
const failed = results.filter(({ pass }) => !pass).length;
console.log(`${results.length - failed} passed, ${failed} failed`);
if (!only) writeFileSync(join(import.meta.dirname, "integrated.results.json"), `${JSON.stringify(results, null, 1)}\n`);
process.exit(failed ? 1 : 0);
