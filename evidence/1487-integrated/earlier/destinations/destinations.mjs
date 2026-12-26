// Browser proof for #1487's destinations. See README.md.
//   node destinations.mjs            (ONLY=agents,mail to run some)
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { browser, check, ids, LONG, open, PASSWORD, pause, results, running, until } from "./lib.mjs";

const REAL = "REAL";
const MOCKED = "MOCKED";
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Europe/Berlin" }).format(new Date());
const YARD_DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Pacific/Auckland" }).format(new Date());
const offAgent = (name) => `${name} · Service account · acts for nobody · Planner · Off since the restore on ${DAY}`;
const NORTH = "Vibration and lubrication condition monitoring for the north kiln";
const access = (b) => b.page.getByRole("button", { name: /^Access/ });
/** What the lists' Access filter offers, and what it is set to. */
async function filters(b) {
  const fold = b.page.locator(".people-tray button", { hasText: /^Filter/ }).first();
  if ((await fold.getAttribute("aria-expanded")) !== "true") await fold.click();
  if (!(await access(b).count())) return null;
  await access(b).click();
  const offered = (await b.page.locator('[role="menuitemradio"], [role="option"]').allInnerTexts()).map((t) => t.trim());
  await b.page.keyboard.press("Escape");
  return offered;
}
const field = (b, name) => b.page.getByLabel(name, { exact: true });
const mailFields = async (b) => {
  const out = {};
  for (const name of ["Host", "Port", "Username", "Password", "From name", "From address"]) out[name] = await field(b, name).inputValue();
  return out;
};
const KEPT = { Host: "mail.example.test", Port: "587", Username: "mill", Password: "", "From name": "Tinmill maintenance", "From address": "mill@example.test" };
const EMPTY = { Host: "", Port: "", Username: "", Password: "", "From name": "", "From address": "" };
const HOME = { ...KEPT, Host: "home-mail.example.test", Username: "home", "From name": "Home Plant" };
async function switchSite(b, from, to) {
  await b.page.getByRole("button", { name: new RegExp(from) }).first().click();
  await b.page.getByRole("option", { name: new RegExp(to) }).click();
}
/** Holds the real answers about what is off until `release`. */
async function holding(b, pattern = "**/off-since-restore") {
  const held = [];
  let holding = true;
  await b.ctx.route(pattern, async (route) => {
    const answer = await route.fetch();
    if (holding) await new Promise((go) => held.push(go));
    await route.fulfill({ response: answer }).catch(() => {});
  });
  return { held, release: () => { holding = false; for (const go of held.splice(0)) go(); } };
}
/** Tells the page its tab was hidden and is back, as a browser would. */
const tabReturns = (b) =>
  b.page.evaluate(() => {
    for (const hidden of [true, false]) {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
      document.dispatchEvent(new Event("visibilitychange"));
    }
  });
const hideSecrets = (b) =>
  b.page.evaluate(() => {
    for (const el of document.querySelectorAll("code, output, input, .key-value, .link-value, p, span, div"))
      if (el.children.length === 0) {
        if (/^…[\w-]{4} ·|^…[\w-]{4}$/.test(el.textContent)) el.textContent = "(covered)";
        else if (/hum_sa_|\/invite\/|\/reset\//.test(el.textContent)) el.textContent = "(covered for this picture)";
        if (el.value && /#|^hum_/.test(el.value)) el.value = "(covered for this picture)";
      }
  });
const START = ["Agents and integrations, 5", "Invitations, 2", "Mail, 2 sites", "Passwords for everyone else, 2", "AI"];

const jobs = {
  async agents() {
    const b = await open("agents");
    await b.list();
    check(REAL, "1", "the overview before", [await b.lines(), await b.badge()], [START, ["Full export 5 to finish"]]);
    await b.press("Open Agents and integrations, 5");
    await until("the filtered list", async () => (await b.rows()).length === 3);
    check(REAL, "1", "Open lands on the ones still off", await b.rows(), [offAgent("Gauge"), offAgent(NORTH), offAgent("Watcher")]);
    check(REAL, "1", "focus after Open", await b.focus(), `BUTTON ${offAgent("Gauge")}`);
    check(REAL, "4", "the agents' Access filter offers", await filters(b), ["All", "Off since the restore"]);
    const before = await b.main();
    check(REAL, "1", "its sheet", {
      marker: before.includes(`Off since the restore on ${DAY}`),
      switchOn: before.includes("Switch on and issue new key"),
      issueNew: before.includes("Issue new key"),
      readsAsReadOnly: /Read-only|Paused/.test(before),
    }, { marker: true, switchOn: true, issueNew: false, readsAsReadOnly: false });
    check(REAL, "requests", "reads of the site's list to open it", b.off(), 1);
    await b.press("Switch on and issue new key");
    await b.page.getByText("You won’t see it again.").waitFor();
    await until("the row to go", async () => (await b.rows()).length === 2);
    const text = await b.main();
    check(REAL, "4", "settled: it left the filter, its sheet stays", [await b.rows(), await b.h1.last().innerText()], [[offAgent(NORTH), offAgent("Watcher")], "Gauge"]);
    check(REAL, "1", "settled: the once-only key still shows, the marker is gone", [/hum_sa_[\w-]{20,}/.test(await b.page.content()), text.includes("Off since the restore")], [true, false]);
    await pause(700);
    check(REAL, "requests", "reads after a save that settles one", b.off(), 2);
    check(REAL, "1", "the key is still there after that read", /hum_sa_[\w-]{20,}/.test(await b.page.content()), true);
    const box = await b.page.getByText("You won’t see it again.").boundingBox();
    check(REAL, "1", "the key is in view, with focus on its Copy", [box.y > 100 && box.y < 800, await b.focus()], [true, "BUTTON Copy"]);
    await hideSecrets(b);
    await b.shot("after-agent-settled-key-stays-1280");
    // Watcher was read-only before the restore: that is somebody's choice.
    await b.page.locator(".person-row", { hasText: "Watcher" }).click();
    await b.h1.filter({ hasText: "Watcher" }).waitFor();
    check(REAL, "1", "an agent someone made read-only before the restore still says so", /Read-only/.test(await b.main()), true);
    await b.list();
    check(REAL, "1", "the overview after", (await b.lines())[0], "Agents and integrations, 4");
    await b.go("people");
    check(REAL, "4", "People has its own options, and no agent one", (await filters(b)).slice(-2), ["Link off since the restore", "No password since the restore"]);
    check(REAL, "1", "page errors", b.errors, []);
  },

  async links() {
    const b = await open("links");
    await b.list();
    await b.press("Open Invitations, 2");
    await until("the filtered list", async () => (await b.rows()).length === 2);
    const row = (name) => `${name} · Technician · Link off since the restore on ${DAY}`;
    check(REAL, "2", "Open lands on these", await b.rows(), [row("Ines Mbeki"), row(LONG)]);
    check(REAL, "2", "the row reads", (await b.page.locator(".person-row").first().innerText()).split("\n").filter(Boolean), ["IM", "Ines Mbeki", "Technician", `Link off since the restore on ${DAY}`, "Invited"]);
    check(REAL, "2", "the sheet reads", new RegExp(`Invited.*Link off since the restore on ${DAY}.*Make new link`).test(await b.main()), true);
    check(REAL, "requests", "reads to open it", b.off(), 1);
    await b.press("Make new link", true);
    await until("the row to go", async () => (await b.rows()).length === 1);
    await pause(700);
    const link = await b.page.evaluate(() => navigator.clipboard.readText());
    check(REAL, "2", "a real link was copied", /^http:\/\/127\.0\.0\.1:\d+\/invite\/[A-Z0-9-]{19}$/.test(link), true);
    check(REAL, "4", "settled: it left the filter, sheet and link stay", [await b.rows(), await b.h1.last().innerText(), (await b.page.content()).includes(link.split(/[/#=]/).at(-1))], [[row(LONG)], "Ines Mbeki", true]);
    check(REAL, "requests", "reads after settling it", b.off(), 2);
    check(REAL, "2", "focus after Make new link", await b.focus(), "BUTTON Copy invite link");
    await hideSecrets(b);
    await b.shot("after-invitation-settled-link-stays-1280");
    // The second one, by keyboard, then nothing of this kind is left.
    await b.page.locator(".person-row").first().focus();
    await b.page.keyboard.press("Enter");
    await b.h1.filter({ hasText: LONG }).waitFor();
    const make = b.page.getByRole("button", { name: "Make new link", exact: true });
    await make.focus();
    await b.page.keyboard.press("Enter");
    await until("the list to empty", async () => (await b.rows()).length === 0);
    check(REAL, "4", "the chosen filter stays offered while empty", (await filters(b)).includes("Link off since the restore"), true);
    await b.page.getByRole("button", { name: /Clear/ }).first().click();
    await until("everyone", async () => (await b.rows()).length === 9);
    check(REAL, "4", "cleared: it is offered no more", (await filters(b)).filter((o) => /restore/.test(o)), ["No password since the restore"]);
    await b.list();
    check(REAL, "2", "the overview and badge after both", [await b.lines(), await b.badge()], [START.filter((l) => !/Invit/.test(l)), ["Full export 4 to finish"]]);
    check(REAL, "2", "page errors", b.errors, []);
  },

  async passwords() {
    const b = await open("passwords");
    await b.list();
    await b.press("Open Passwords for everyone else, 2");
    await until("the filtered list", async () => (await b.rows()).length === 2);
    check(REAL, "3", "Open lands on these", await b.rows(), ["Ivo West · Admin · No password since the restore", "Rex Lund · Technician · No password since the restore"]);
    await b.page.locator(".person-row", { hasText: "Rex Lund" }).click();
    await b.h1.filter({ hasText: "Rex Lund" }).waitFor();
    await until("the sheet", async () => /Copy password reset link/.test(await b.main()));
    await b.press("Copy password reset link");
    await until("a link", async () => /#|token|reset/.test(await b.page.evaluate(() => navigator.clipboard.readText())));
    await pause(900);
    const main = await b.main();
    check(REAL, "3", "a reset link settles nothing", [(await b.rows()).length, main.includes("No password since the restore"), /Invited|invite link/i.test(main), b.off()], [2, true, false, 1]);
    // Rex uses it, in a browser of their own.
    const link = await b.page.evaluate(() => navigator.clipboard.readText());
    const rex = await browser.newContext();
    const his = await rex.newPage();
    await his.goto(link);
    await his.locator('input[type="password"]').fill(`Rex ${randomUUID()}`);
    await his.locator('button[type="submit"]').first().click();
    await his.getByRole("navigation").first().waitFor({ timeout: 9000 });
    await tabReturns(b);
    await until("the marker to go", async () => (await b.rows()).length === 1);
    check(REAL, "3", "the marker goes when they set a password; the sheet stays", [await b.rows(), await b.h1.last().innerText(), (await b.main()).includes("No password since")], [["Ivo West · Admin · No password since the restore"], "Rex Lund", false]);
    check(REAL, "requests", "reads when the tab returns", b.off(), 2);
    await b.list();
    check(REAL, "3", "the overview after", (await b.lines())[3], "Passwords for everyone else, 1");
    check(REAL, "3", "page errors", b.errors, []);
  },

  async mail() {
    const b = await open("mail");
    await b.list();
    await b.press("Open Mail, 2 sites");
    await until("the fields", async () => (await field(b, "Host").inputValue()) !== "");
    check(REAL, "5", "Open lands on every field but the password", await mailFields(b), KEPT);
    check(REAL, "5", "focus after Open", await b.focus(), "H1 Mail service");
    check(REAL, "5", "the status line", (await b.main()).includes(`Off since the restore on ${DAY} · Type the password, then save. Invites and password resets use copied links until then.`), true);
    const save = b.page.getByRole("button", { name: "Save mail service" });
    check(REAL, "5", "prefilled fields are nobody's edit: no unsaved bar yet", await save.count(), 0);
    await field(b, "From name").fill("Tinmill");
    const shut = await save.isDisabled();
    const why = (await b.main()).includes("Enter the password too, or clear the username.");
    await field(b, "Password").fill(randomUUID());
    check(REAL, "5", "Save: shut and why, then open once a password is typed", [shut, why, await save.isEnabled()], [true, true, true]);
    check(REAL, "requests", "reads to open it", b.off(), 1);
    await save.click();
    await until("mail on", async () => !(await b.main()).includes("Off since the restore"));
    await pause(700);
    check(REAL, "5", "saved: on, with the same settings", [await field(b, "Host").inputValue(), /\bOff\b ·/.test(await b.main())], [KEPT.Host, false]);
    check(REAL, "requests", "reads after the save", b.off(), 2);
    await b.shot("after-mail-settled-1280");
    await b.list();
    check(REAL, "5", "the overview after", (await b.lines())[2], "Mail");
    // The same at another site, with its real answer held back.
    const hold = await holding(b);
    await b.go("mail-service");
    await switchSite(b, "Tinmill", "Home Plant");
    await until("Home's own read to wait", async () => hold.held.length > 1);
    await until("the form", async () => (await field(b, "Host").count()) === 1);
    await field(b, "Host").fill("typed.example.test");
    await field(b, "From name").focus();
    hold.release();
    await until("the late answer", async () => (await field(b, "Username").inputValue()) === "home");
    check(`${REAL} (answer held back)`, "5", "a late answer leaves the typed field alone and fills the rest", await mailFields(b), { ...HOME, Host: "typed.example.test" });
    check(`${REAL} (answer held back)`, "5", "and takes no focus", await b.page.evaluate(() => document.activeElement.value), "Home Plant");
    check(REAL, "5", "page errors", b.errors, []);
  },

  async ai() {
    const b = await open("ai");
    await b.list();
    await b.press("Open AI");
    await b.h1.filter({ hasText: "AI provider setup" }).waitFor();
    const main = await b.main();
    check(REAL, "6", "Open lands in provider setup: mode, provider, no key", [
      await b.page.getByRole("radio", { name: /Own key/ }).isChecked(),
      /Sample AI/.test(main),
      await b.page.locator('input[type="password"]').first().inputValue(),
    ], [true, true, ""]);
    check(REAL, "requests", "reads to open it", b.off(), 1);
    await b.press("Save provider mode");
    await pause(500);
    check(REAL, "6", "it can't be saved without a key", (await b.h1.first().innerText()).trim(), "AI provider setup");
    await b.press("Cancel", true);
    check(REAL, "6", "Cancel closes the form as today: Off chosen, focus kept on the page", [await b.page.getByRole("radio", { name: /^Off/ }).isChecked(), /^BUTTON Set up/.test(await b.focus())], [true, true]);
    await b.page.locator("main").getByRole("button", { name: "AI settings", exact: true }).click();
    await b.h1.filter({ hasText: "AI settings" }).waitFor();
    check(REAL, "6", "the overview behind it says Off, with no new words", [/Discard/.test(await b.text()), /\bOff\b/.test(await b.main()), /restore/.test(await b.main())], [false, true, false]);
    await b.shot("after-ai-overview-off-1280");
    await b.list();
    await b.press("Open AI");
    await b.h1.filter({ hasText: "AI provider setup" }).waitFor();
    await b.page.locator('input[type="password"]').first().fill(randomUUID());
    const reads = b.off();
    await b.press("Save provider mode");
    await b.page.getByText("AI now uses Own key for Tinmill.").waitFor();
    await pause(700);
    check(REAL, "requests", "reads after AI is saved switched on", b.off() - reads, 1);
    await b.shot("after-ai-settled-1280");
    const left = () => b.page.evaluate(async () => (await (await fetch("/api/full-exports/restored")).json()).restored.remaining.ai);
    check(REAL, "6", "sites left in the overview after (2 before)", await left(), 1);
    await b.list();
    // Home Plant's provider is no longer offered by this server.
    await switchSite(b, "Tinmill", "Home Plant");
    await b.press("Open AI", true);
    await b.h1.filter({ hasText: "AI" }).waitFor();
    await pause(700);
    check(REAL, "6", "a provider no longer offered: nothing chosen, the page works", [
      await b.page.getByRole("radio", { name: /Own key/ }).isChecked(),
      await b.page.getByRole("radio", { name: /^Off/ }).isChecked(),
      /Gone AI/.test(await b.main()),
    ], [false, true, false]);
    await b.shot("after-ai-provider-gone-1280");
    check(REAL, "6", "page errors", b.errors, []);
  },

  async sites() {
    const b = await open("sites", "ada", { site: "Open Yard" });
    await b.list();
    // Known limit: the counts are the company's, the lists are one site's.
    for (const [name, title] of [["Invitations, 2", "People"], ["Passwords for everyone else, 2", "People"]]) {
      await b.press(`Open ${name}`);
      await until("the list", async () => (await b.rows()).length > 0);
      await pause(600);
      check(REAL, "limit", `Open ${name} where the site has none: everyone, unfiltered`, [(await b.rows()).some((r) => /restore/.test(r)), await b.page.locator(".people-tray button", { hasText: /^Filter/ }).first().innerText()], [false, "Filter"]);
      await b.list();
    }
    await b.press("Open Mail, 2 sites");
    await b.h1.filter({ hasText: "Mail service" }).waitFor();
    await pause(600);
    await until("Home Plant's settings", async () => (await field(b, "Host").inputValue().catch(() => "")) === HOME.Host);
    check(REAL, "limit", "Open Mail where the site has none: the first listed site's settings", [await mailFields(b), (await b.main()).includes("Applies to Home Plant only")], [HOME, true]);
    await b.shot("after-open-mail-from-open-yard-1280");
    await switchSite(b, "Home Plant", "Open Yard");
    await b.list();
    await b.press("Open AI");
    await b.h1.filter({ hasText: "AI provider setup" }).waitFor();
    check(REAL, "limit", "Open AI where the site has none: the first listed site's setup", (await b.main()).startsWith("Home Plant"), true);
    await switchSite(b, "Home Plant", "Open Yard");
    await b.list();
    await b.press("Open Agents and integrations, 5");
    await until("the yard's agent", async () => (await b.rows()).length === 1);
    check(REAL, "7", "the day is the open site's (Auckland)", (await b.rows())[0].split(" · ").at(-1), `Off since the restore on ${YARD_DAY}`);
    check(REAL, "7", "which is another day than Tinmill's", YARD_DAY !== DAY, true);

    // One site's mail settings never show at another, not for a frame.
    await b.go("mail-service");
    await switchSite(b, "Open Yard", "Tinmill");
    await until("Tinmill's settings", async () => (await field(b, "Host").inputValue().catch(() => "")) === KEPT.Host);
    const hold = await holding(b);
    await b.page.evaluate(() => {
      window.seen = [];
      const look = () => {
        const site = document.querySelector(".settings-lead, main")?.textContent.match(/Applies to (.+?) only/)?.[1];
        const values = [...document.querySelectorAll("main input")].map((i) => i.value).join("|");
        const line = `${site}: ${/mail\.example\.test/.test(values) ? values : "none"}`;
        if (window.seen.at(-1) !== line) window.seen.push(line);
        requestAnimationFrame(look);
      };
      look();
    });
    await tabReturns(b); // a read about Tinmill is now held
    await until("a held read", async () => hold.held.length === 1);
    await switchSite(b, "Tinmill", "Home Plant");
    await until("Home's own read, held too", async () => hold.held.length === 2);
    await until("Home's form", async () => (await b.main()).includes("Applies to Home Plant only") && (await field(b, "Host").count()) === 1);
    const between = await mailFields(b);
    hold.release();
    await until("Home's settings", async () => (await field(b, "Host").inputValue()) === HOME.Host);
    await pause(400);
    check(`${REAL} (answers held back)`, "races", "switching sites with a read held: empty, then only that site's", [between, await mailFields(b)], [EMPTY, HOME]);
    const seen = await b.page.evaluate(() => window.seen);
    check(`${REAL} (answers held back)`, "races", "every frame at Home Plant: Tinmill's settings seen", seen.filter((l) => l.startsWith("Home Plant") && /(^|\|| )mail\.example\.test/.test(l)), []);
    check(REAL, "races", "nothing about it in browser storage", await b.page.evaluate(() => /mail\.example\.test|since the restore|invitations/.test(JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))), false);
    check(REAL, "7", "page errors", b.errors, []);
  },

  async roles() {
    const sana = await open("roles", "sana");
    await sana.go("people");
    await until("markers", async () => (await sana.rows()).some((r) => /restore/.test(r)));
    check(REAL, "roles", "a site Admin sees the markers", (await sana.rows()).filter((r) => /restore/.test(r)).length, 4);
    check(REAL, "roles", "and no overview, badge or request for one", [sana.overview(), await sana.badge(), sana.off()], [0, [], 1]);
    await sana.go("mail-service");
    await until("fields", async () => (await field(sana, "Host").inputValue()) !== "");
    check(REAL, "roles", "a site Admin gets the mail settings filled in", await mailFields(sana), KEPT);
    await sana.shot("after-site-admin-mail-1280");

    const tom = await open("roles", "tom");
    for (const to of ["people", "mail-service", "ai", "full-export"]) {
      await tom.page.goto(`${tom.url}/?page=${to}`);
      await pause(900);
    }
    await tabReturns(tom);
    await pause(400);
    check(REAL, "roles", "a Technician sends neither request", tom.sent, []);

    // Role loss while a read is held: Ada really takes Cora's role away.
    const cora = await open("roles", "cora");
    await cora.go("people");
    await until("markers", async () => (await cora.rows()).some((r) => /restore/.test(r)));
    const hold = await holding(cora);
    await tabReturns(cora);
    await until("a held read", async () => hold.held.length === 1);
    const ada = await open("roles");
    const answer = await ada.ctx.request.fetch(`${ada.url}/api/people/${ids.cora}/roles`, { method: "PATCH", headers: { origin: ada.url }, data: { scope: "company", role: null, from: "Admin" } });
    check(REAL, "races", "Ada took the role away", answer.status(), 200);
    await cora.press("Manage").catch(() => {});
    await cora.page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await until("the role to be gone", async () => !(await cora.rows()).some((r) => /restore/.test(r)) && !/since the restore|to finish/.test(await cora.text()), 25_000);
    const sent = cora.sent.length;
    hold.release();
    await pause(1500);
    check(`${REAL} (answer held back)`, "races", "after role loss, the late answer shows nothing and asks nothing", [/since the restore|to finish/.test(await cora.text()), cora.sent.length - sent], [false, 0]);

    // Sign-out with a read held, then another person in the same tab.
    const s = await holding(sana);
    await sana.go("mail-service");
    await until("a held read", async () => s.held.length === 1);
    await sana.ctx.clearCookies();
    const session = await sana.page.evaluate(async () => (await fetch("/api/session")).status);
    await sana.page.goto(sana.url);
    await sana.page.getByLabel("Email").fill("tom@example.test");
    await sana.page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await sana.page.getByRole("button", { name: "Sign in", exact: true }).click();
    await sana.page.getByRole("navigation").first().waitFor();
    s.release();
    const from = sana.sent.length;
    await pause(1200);
    check(`${REAL} (answer held back)`, "races", "signed out, then another person: nothing held shows", [session, /since the restore|mail\.example\.test/.test(await sana.text()), sana.sent.length - from], [401, false, 0]);
    check(REAL, "roles", "page errors", [...sana.errors, ...tom.errors, ...cora.errors], []);
  },

  async fixA() {
    for (const [name, answer] of [
      ["a 500", (route) => route.fulfill({ status: 500, json: { error: "server_error" } })],
      ["a malformed answer", (route) => route.fulfill({ status: 200, json: { restored: { id: 7 } } })],
      ["a lost connection", (route) => route.abort("connectionreset")],
    ]) {
      const mock = { on: true, reads: 0 };
      const b = await open("fixes", "ada", {
        route: (ctx) => ctx.route("**/api/full-exports/restored", (route) => { mock.reads++; return mock.on ? answer(route) : route.continue(); }),
      });
      await b.page.goto(`${b.url}/?page=full-export`);
      await b.page.getByText("Hum couldn’t check what a restore left to finish.").waitFor();
      const make = b.page.locator("main button", { hasText: /Make|export/i }).first();
      await b.page.getByText("Take everything as it is now").first().waitFor();
      check(MOCKED, "A", `${name}: the export page can be used, with a note`, [await b.h1.first().innerText(), await make.isEnabled(), await b.page.getByRole("button", { name: "Try again" }).count()], ["Full export", true, 1]);
      if (name === "a 500") {
        await b.shot("after-restore-not-checked-1280");
        await make.focus();
        const at = await b.focus();
        const reads = mock.reads;
        mock.on = false; // from here the real server answers
        await b.page.getByText("is back").first().waitFor({ timeout: 12_000 });
        check(`${MOCKED} then REAL`, "A", "the quiet retry brings the real list, and focus stays put", [mock.reads - reads, await b.focus() === at, (await b.lines()).length], [1, true, 5]);
        await b.page.getByRole("button", { name: "Open AI" }).focus();
        await until("the export part to go", async () => !(await b.main()).includes("Take everything as it is now"));
        check(`${MOCKED} then REAL`, "A", "the export part goes once focus leaves it", (await b.focus()), "BUTTON Open AI");
      } else {
        mock.on = false;
        await b.press("Try again");
        await b.h1.filter({ hasText: "is back" }).waitFor();
        await pause(200);
        check(`${MOCKED} then REAL`, "A", `${name}: Try again brings the real list, focus on its title`, await b.focus(), "H1 Example Foods Ltd is back");
      }
      check(MOCKED, "A", "page errors", b.errors, []);
      await b.ctx.close();
    }
  },

  async fixB() {
    await Promise.all([
      ...[401, 403, 404].flatMap((status) =>
        ["GET", "POST"].map(async (method) => {
          const mock = { on: false };
          const b = await open("fixes", "ada", {
            route: (ctx) => ctx.route("**/api/full-exports/restored{,/close}", (route) =>
              // After a 404 to Close, Hum looks once more; that finds nothing either.
              mock.on && (route.request().method() === method || status === 404) ? route.fulfill({ status, json: { error: { 401: "signed_out", 403: "not_allowed", 404: "not_found" }[status] } }) : route.continue()),
          });
          await b.list();
          const was = await b.badge();
          mock.on = true;
          const at = Date.now();
          if (method === "POST") await b.press("Close this list");
          await b.h1.filter({ hasText: "is back" }).waitFor({ state: "detached", timeout: 14_000 });
          const text = await b.text();
          check(MOCKED, "B", `${status} to ${method === "GET" ? "a read" : "Close"}: list and badge go`, [was, /is back|to finish/.test(text)], [["Full export 5 to finish"], false]);
          if (method === "POST") check(MOCKED, "B", `${status} to Close: at once`, Date.now() - at < 3000, true);
          await b.ctx.close();
        }),
      ),
      ...[500, 0].map(async (status) => {
        const mock = { on: false, hits: 0 };
        const b = await open("fixes", "ada", {
          route: (ctx) => ctx.route("**/api/full-exports/restored", (route) => {
            if (!mock.on) return route.continue();
            mock.hits++;
            return status ? route.fulfill({ status, json: {} }) : route.abort("connectionreset");
          }),
        });
        await b.list();
        mock.on = true;
        await until("a failed read", async () => mock.hits > 0);
        await pause(300);
        check(MOCKED, "B", `${status || "no connection"} on a later read keeps the last list`, [(await b.lines()).length, await b.badge()], [5, ["Full export 5 to finish"]]);
        await b.ctx.close();
      }),
    ]);
  },

  async offFails() {
    for (const status of [404, 500, 403]) {
      const b = await open("fixes", "ada", { route: (ctx) => ctx.route("**/off-since-restore", (route) => route.fulfill({ status, json: { error: "x" } })) });
      await b.go("people");
      await until("the list", async () => (await b.rows()).length === 9);
      await pause(500);
      const people = /restore/.test((await b.rows()).join());
      await b.go("mail-service");
      await until("the form", async () => (await field(b, "Host").count()) === 1);
      await pause(400);
      check(MOCKED, "requests", `${status} on the site's list: screens as today, one read each`, [people, await mailFields(b), b.off()], [false, EMPTY, 2]);
      await b.ctx.close();
    }
    // After a site answers that there was never a restore, it isn't asked again.
    const b = await open("fixes", "ada", { route: (ctx) => ctx.route("**/off-since-restore", (route) => route.fulfill({ status: 200, json: { off: null } })) });
    await b.press("Manage");
    for (const name of ["Mail service", "AI settings", "Mail service"]) {
      await b.page.locator(".settings-item", { hasText: name }).first().click();
      await b.h1.filter({ hasText: name.split(" ")[0] }).waitFor();
      await pause(300);
    }
    await tabReturns(b);
    await pause(400);
    check(MOCKED, "requests", "a site no restore touched is asked once", b.off(), 1);
  },

  async counts() {
    const b = await open("narrow");
    await b.press("Manage");
    for (const [name, title] of [["People & roles", /./], ["Mail service", "Mail service"], ["AI settings", "AI settings"]]) {
      const was = b.off();
      if (name !== "People & roles") {
        await b.page.locator(".settings-item", { hasText: name }).first().click();
        await b.h1.filter({ hasText: title }).first().waitFor();
        await pause(12_000 / 3);
        check(REAL, "requests", `${name}: reads in the 4 s after opening it`, b.off() - was, 1);
      }
    }
    await b.go("people");
    const was = b.off();
    await pause(12_000);
    check(REAL, "requests", "People: reads in the next 12 s (no polling)", b.off() - was, 0);
    await b.page.getByText("Agents & integrations", { exact: true }).first().click();
    await pause(800);
    check(REAL, "requests", "Agents tab, on the same page as People: further reads", b.off() - was, 0);
  },

  async sizes() {
    const opens = [["agents", "Open Agents and integrations, 5"], ["invitations", "Open Invitations, 2"], ["passwords", "Open Passwords for everyone else, 2"], ["mail", "Open Mail, 2 sites"], ["ai", "Open AI"]];
    await Promise.all([["390", [390, 844]], ["zoom-200", [640, 450]]].map(async ([name, size]) => {
      const b = await open("narrow", "ada", { size, scale: 2 });
      for (const [kind, button] of opens) {
        await b.list();
        await b.page.getByRole("button", { name: button }).focus();
        await b.page.keyboard.press("Enter");
        await b.h1.filter({ hasText: "is back" }).waitFor({ state: "detached" });
        await pause(1100);
        const cut = await b.page.evaluate(() => [...document.querySelectorAll(".person-row-off, .invite-card-title, .mail-status, .person-head-pill")].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline").map((e) => e.textContent));
        check(REAL, "sizes", `${name} ${kind}: sideways scroll, marker text cut off, focus lost`, [await b.wide(), cut, /^BODY/.test(await b.focus())], [0, [], false]);
        await b.shot(`after-${kind}-${name}`);
        if (["agents", "invitations", "passwords"].includes(kind)) {
          await b.page.keyboard.press("Enter");
          await pause(600);
          check(REAL, "sizes", `${name} ${kind}: its sheet`, [await b.wide(), (await b.main()).includes("since the restore")], [0, true]);
          await b.shot(`after-${kind}-sheet-${name}`);
        }
      }
      if (name === "390") {
        await b.list();
        await b.press("Open Invitations, 2");
        await pause(900);
        await b.page.locator(".person-row", { hasText: "Wilhelmina" }).click();
        await b.h1.filter({ hasText: "Wilhelmina" }).waitFor();
        check(REAL, "sizes", "390 a long name's sheet: sideways scroll", await b.wide(), 0);
        await pause(500);
        await b.shot("after-long-name-390");
      }
      check(REAL, "sizes", `${name} page errors`, b.errors, []);
    }));
  },

  async pictures() {
    await Promise.all(["before", "narrow"].map(async (copy) => {
      const name = copy === "before" ? "before" : "after";
      const b = await open(copy, "ada", { scale: 2 });
      const go = async (button, shot) => {
        await b.list();
        await b.press(button);
        await b.h1.filter({ hasText: "is back" }).waitFor({ state: "detached" });
        await pause(1100);
        await b.shot(`${name}-${shot}-1280`);
      };
      await go("Open Agents and integrations, 5", "agents");
      await go("Open Invitations, 2", "invitations");
      await go("Open Passwords for everyone else, 2", "passwords");
      await go("Open Mail, 2 sites", "mail");
      await go("Open AI", "ai");
    }));
    check(REAL, "pictures", "before and after, same restored data", true, true);
  },
};

const only = process.env.ONLY?.split(",");
const names = Object.keys(jobs).filter((name) => !only || only.includes(name));
// Browsers on one machine share a clipboard, so these two take turns.
const queue = names.filter((name) => name !== "passwords" || !names.includes("links"));
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let name = queue.shift(); name; name = queue.shift())
    for (const one of name === "links" && names.includes("passwords") ? ["links", "passwords"] : [name])
      await jobs[one]().catch((error) => check("-", one, "stopped early", String(error).slice(0, 300), "to finish"));
}));
await browser.close();
const failed = results.filter(({ pass }) => !pass).length;
console.log(`${results.length - failed} passed, ${failed} failed`);
if (!only) writeFileSync(join(import.meta.dirname, "results.json"), `${JSON.stringify(results, null, 1)}\n`);
process.exit(failed ? 1 : 0);
