// Browser proof for #1487's after-restore page. See README.md.
//   node after-restore.mjs <hum repo> <after URL> <before URL>
// Real: Hum's server, database, sign-in, roles, sites and every screen.
// Mocked: GET /api/full-exports/restored and POST …/restored/close only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const [repo, AFTER, BEFORE] = process.argv.slice(2);
const here = import.meta.dirname;
const shots = join(here, "screenshots");
mkdirSync(shots, { recursive: true });
const password = /^const password = "(.+)";$/m.exec(
  readFileSync(join(repo, "scripts/dev-fixture.mjs"), "utf8"),
)[1];
const git = (...args) =>
  execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();

const results = [];
function check(id, what, observed, expected) {
  let pass = true;
  try {
    assert.deepEqual(observed, expected);
  } catch {
    pass = false;
  }
  results.push({ check: id, what, pass, observed, expected });
  console.log(`${pass ? "PASS" : "FAIL"} ${id} ${what}: ${JSON.stringify(observed)}`);
  if (!pass) console.log(`     expected ${JSON.stringify(expected)}`);
}

const ALL = { webhooks: 2, automations: 4, agents: 5, invitations: 3, mail: 2, passwords: 46, ai: 1 };
const NONE = Object.fromEntries(Object.keys(ALL).map((kind) => [kind, 0]));
const list = (remaining = ALL, over = {}) => ({
  id: "11111111-1111-4111-8111-111111111111",
  organisation: "Northfield Foods",
  made_at: "2026-12-24T14:40:00Z",
  finished_at: "2026-12-24T16:05:00Z",
  records: 512138,
  files: 8214,
  remaining: { ...NONE, ...remaining },
  ...over,
});
/** #1487's `sites`: the site this proof opens first, then invented ones nobody can open. */
const sitesLeft = (home, { mail, ai }) => {
  const ids = (n) => Array.from({ length: n }, (_, i) => (i ? `44444444-4444-4444-8444-${String(i).padStart(12, "0")}` : home));
  return { mail: ids(mail), ai: ids(ai) };
};
const LINES = [
  "Webhooks, 2",
  "Automation rules, 4",
  "Agents and integrations, 5",
  "Invitations, 3",
  "Mail, 2 sites",
  "Passwords for everyone else, 46",
  "AI",
];

const browser = await chromium.launch();

/** Signs in for real. `hum.list` is what the mocked address answers. */
async function open(email, { first = null, size = [1280, 1000], scale = 1, base = AFTER } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: size[0], height: size[1] },
    deviceScaleFactor: scale,
  });
  const hum = { list: first, hold: null, answered: [] };
  const sent = [];
  ctx.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/full-exports/restored"))
      sent.push({ method: request.method(), path: pathname, at: Date.now() });
  });
  await ctx.route("**/api/full-exports/restored**", async (route) => {
    const request = route.request();
    // Who may see it is the real server's answer for the real export page.
    const gate = await route.fetch({ url: `${base}/api/full-exports`, method: "GET", postData: undefined });
    let status = 404;
    let json = { error: "not_found" };
    if (gate.status() === 200 && request.method() === "GET") {
      status = 200;
      const session = await (await route.fetch({ url: `${base}/api/session`, method: "GET", postData: undefined })).json();
      const home = session.sites.find((site) => site.name === "Dallas Plant 02") ?? session.sites[0];
      json = { restored: hum.list && { ...structuredClone(hum.list), sites: sitesLeft(home.id, hum.list.remaining) } };
    } else if (gate.status() === 200 && request.postDataJSON().id === hum.list?.id) {
      hum.list = null;
      status = 200;
      json = { ok: true };
    }
    if (hum.hold && request.method() === "GET") await hum.hold;
    await route.fulfill({ status, json }).then(
      () => hum.answered.push({ method: request.method(), status, list: !!json.restored }),
      () => hum.answered.push("dropped by the browser"),
    );
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(base);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // An Admin of all sites chooses one first, now that there are two.
  const shell = page.getByRole("navigation").first();
  const choose = page.getByText("Choose a site", { exact: true }).first();
  await shell.or(choose).first().waitFor();
  if (await choose.isVisible()) {
    await page.getByText("Dallas Plant 02", { exact: true }).first().click();
    await shell.waitFor();
  }
  const h1 = page.getByRole("heading", { level: 1 });
  return {
    ctx,
    page,
    hum,
    sent,
    h1,
    visit: async (title = "Northfield Foods is back") => {
      await page.goto(`${base}/?page=full-export`);
      await h1.filter({ hasText: title }).waitFor();
    },
    lines: () => page.locator("main .is-restored .fx-who > p:first-child").allInnerTexts(),
    menu: () =>
      page
        .locator(".settings-item", { hasText: "Full export" })
        .allInnerTexts()
        .then((all) => all.map((text) => text.replace(/\s+/g, " "))),
    focus: () =>
      page.evaluate(() => {
        const at = document.activeElement;
        return `${at?.tagName} ${at?.getAttribute("aria-label") ?? at?.textContent?.trim()}`;
      }),
    text: () => page.locator("body").innerText(),
    shot: (name) => page.screenshot({ path: join(shots, `${name}.png`) }),
  };
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(what, true_, ms = 14_000) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(50))
    if (await true_()) return;
  throw new Error(`waited too long for ${what}`);
}

// Real setup, by Ada through the real API: a second site, two more Admins of
// all sites to lose the role, and an Admin of one site.
const ada = await open("ada.admin@example.test");
async function api(path, method = "GET", data) {
  const answer = await ada.ctx.request.fetch(`${AFTER}${path}`, {
    method,
    data,
    headers: { origin: AFTER },
  });
  if (!answer.ok()) throw new Error(`${method} ${path}: ${answer.status()}`);
  return answer.json();
}
if ((await api("/api/sites")).sites.length === 1)
  await api("/api/sites", "POST", {
    name: "Bremen Plant 03",
    code: "B03",
    time_zone: "Europe/Berlin",
    currency: "EUR",
  });
const { sites } = await api("/api/sites");
const dallas = sites.find(({ code }) => code === "D02").id;
const { people } = await api(`/api/people?site=${dallas}`);
const idOf = (name) => people.find((person) => person.name === name).id;
async function companyRole(name, role) {
  const id = idOf(name);
  const person = await api(`/api/people/${id}`);
  const from = (person.person ?? person).company_role;
  if (from !== role) await api(`/api/people/${id}/roles`, "PATCH", { scope: "company", role, from });
}
await companyRole("Mei Tanaka", "Admin");
await companyRole("Marco Vélez", "Admin");
{
  const id = idOf("Sam Kim");
  const person = await api(`/api/people/${id}`);
  const from = (person.person ?? person).sites.find((site) => site.id === dallas || site.site_id === dallas).roles;
  if (!from.includes("Admin"))
    await api(`/api/people/${id}/roles`, "PATCH", { scope: "site", site_id: dallas, roles: [...from, "Admin"], from });
}

const jobs = {
  async a() {
    const b = await open("ada.admin@example.test", { first: list() });
    await b.visit();
    check("a", "focus on landing", await b.focus(), "H1 Northfield Foods is back");
    await b.page.getByRole("button", { name: "Open AI" }).focus();
    check("a", "a line's button holds focus", await b.focus(), "BUTTON Open AI");
    b.hum.list = list({ ...ALL, ai: 0 });
    await b.page.getByRole("button", { name: "Open AI" }).waitFor({ state: "detached" });
    check("a", "focus after that line went by itself", await b.focus(), "H1 Northfield Foods is back");
    await b.page.getByRole("searchbox", { name: "Find a setting" }).focus();
    const reads = b.sent.length;
    b.hum.list = list({ ...ALL, ai: 0, passwords: 40 });
    await b.page.getByText("Passwords for everyone else, 40").waitFor();
    check("a", "reads that changed the list under the search box", b.sent.length - reads, 1);
    check("a", "ms between the last two reads, to the nearest second", Math.round((b.sent.at(-1).at - b.sent.at(-2).at) / 1000), 10);
    check("a", "focus after that refresh", await b.focus(), "INPUT Find a setting");
    b.hum.list = list({ ...ALL, ai: 0, webhooks: 0, automations: 0, mail: 1, passwords: 40 });
    await b.page.getByText("Mail", { exact: true }).waitFor();
    await b.shot("after-partly-settled-1280");
    await b.page.getByRole("button", { name: "Close this list" }).focus();
    await b.page.keyboard.press("Enter");
    await b.h1.filter({ hasText: "Full export" }).waitFor();
    check("a", "focus after Close this list, by keyboard", await b.focus(), "H1 Full export");
    check("a", "menu after closing", await b.menu(), ["Full export"]);
    await b.page.getByText("Take everything as it is now").first().waitFor();
    await b.page.locator(".fx-row dd").filter({ hasText: /\d/ }).first().waitFor();
    await b.shot("after-closed-1280");
  },

  async b1() {
    const b = await open("mei.tanaka@example.test", { first: list() });
    await b.visit();
    check("b", "before: badge", await b.menu(), ["Full export 7 to finish"]);
    await companyRole("Mei Tanaka", null); // Ada, another Admin, really takes it away
    await b.h1.filter({ hasText: "is back" }).waitFor({ state: "detached" });
    await until("the menu row to go", async () => (await b.menu()).length === 0);
    check("b", "the refused read", b.hum.answered.at(-1), { method: "GET", status: 404, list: false });
    check("b", "Hum says why", (await b.text()).includes("Full export is for Admins of all sites. Your role changed."), true);
    await b.shot("after-role-lost-1280");
    const sent = b.sent.length;
    check("b", "list or badge words left", /512,138|to finish|is back/.test(await b.text()), false);
    await pause(5000);
    await b.page.getByRole("button", { name: "Manage" }).first().click();
    await pause(8000);
    check("b", "restored requests in the 13 s after, with Manage opened again", b.sent.length - sent, 0);
    check("b", "menu row after", await b.menu(), []);
  },

  async b2() {
    const b = await open("marco.velez@example.test", { first: list() });
    await b.visit();
    let release;
    b.hum.hold = new Promise((resolve) => {
      release = resolve;
    });
    const answered = b.hum.answered.length;
    const reads = b.sent.length;
    await until("a read to be waiting", async () => b.sent.length > reads);
    await pause(500); // the real server has said yes to it by now
    await companyRole("Marco Vélez", null);
    // People asks the real server, is refused, and Hum reads the session again.
    await b.page.getByRole("button", { name: "Open Agents and integrations, 5" }).click();
    await until("the role to be gone here", async () => !(await b.menu()).length && !/to finish|is back/.test(await b.text()));
    const session = await b.page.evaluate(async () => (await fetch("/api/session")).json());
    check("b", "late: the real session's company role", session.person.company_role ?? session.company_role ?? null, null);
    check("b", "late: the read still waits", b.hum.answered.length - answered, 0);
    const sent = b.sent.length;
    release();
    await until("the late answer", async () => b.hum.answered.length > answered);
    check("b", "late: what arrived", b.hum.answered.at(-1), { method: "GET", status: 200, list: true });
    await pause(1000);
    check("b", "late: list, badge or row shown", [/512,138|to finish|is back/.test(await b.text()), await b.menu()], [false, []]);
    await pause(11_000);
    check("b", "late: restored requests in the 12 s after", b.sent.length - sent, 0);
  },

  async c() {
    const b = await open("ada.admin@example.test", { first: list() });
    await b.visit();
    const before = await b.lines();
    check("c", "lines at Dallas", before, LINES);
    const reads = b.sent.length;
    const started = b.sent.at(-1).at;
    await b.page.keyboard.press("Escape");
    await b.page.getByRole("button", { name: /Dallas Plant 02/ }).first().click();
    await b.page.getByRole("option", { name: /Bremen Plant 03/ }).click();
    await b.page.locator(".settings-group.site-name", { hasText: "Bremen Plant 03" }).waitFor();
    check("c", "lines at Bremen", await b.lines(), before);
    check("c", "menu at Bremen", await b.menu(), ["Full export 7 to finish"]);
    await pause(1500);
    check("c", "restored requests the switch made", b.sent.length - reads, 0);
    await b.shot("after-other-site-1280");
    b.hum.list = list({ ...ALL, passwords: 45 });
    await b.page.getByText("Passwords for everyone else, 45").waitFor();
    check("c", "requests up to the next refresh", b.sent.length - reads, 1);
    check("c", "seconds from the last read to it", Math.round((b.sent.at(-1).at - started) / 1000), 10);
  },

  async d() {
    const b = await open("ada.admin@example.test", { first: list() });
    await b.visit();
    check("d", "lines", await b.lines(), LINES);
    check(
      "d",
      "Open buttons",
      await b.page.locator("main .is-restored button").evaluateAll((all) => all.map((one) => one.getAttribute("aria-label"))),
      ["Open Agents and integrations, 5", "Open Invitations, 3", "Open Mail, 2 sites", "Open Passwords for everyone else, 46", "Open AI"],
    );
    const people = b.page.getByRole("heading", { name: "People & roles" });
    const tab = () => b.page.locator(".people-tabs").getByRole("radio", { checked: true }).evaluate((one) => (one.closest("label") ?? one).textContent);
    for (const [name, heading, seen] of [
      ["Open Agents and integrations, 5", people, ["People & roles", "Agents & integrations"]],
      ["Open Invitations, 3", people, ["People & roles", "People"]],
      ["Open Mail, 2 sites", b.h1.filter({ hasText: "Mail service" }), ["Mail service"]],
      ["Open Passwords for everyone else, 46", people, ["People & roles", "People"]],
      ["Open AI", b.h1.filter({ hasText: "AI" }), ["AI settings"]],
    ]) {
      await b.page.getByRole("button", { name }).click();
      await heading.waitFor();
      const found = [(await heading.innerText()).trim()];
      if (heading === people) found.push(await tab());
      check("d", `${name} lands on`, found, seen);
      await b.visit();
    }
  },

  async e() {
    for (const [who, email] of [
      ["Planner", "priya.nair@example.test"],
      ["Admin of one site", "sam.kim@example.test"],
    ]) {
      const b = await open(email, { first: list() });
      await b.page.getByRole("button", { name: "Manage" }).first().click();
      await b.page.waitForTimeout(1500);
      const menu = await b.page.locator(".settings-item").count();
      check("e", `${who}: Full export rows in Manage`, await b.menu(), []);
      if (who === "Admin of one site") check("e", `${who}: the settings menu itself shows`, menu > 5, true);
      await b.page.goto(`${AFTER}/?page=full-export`);
      await b.page.waitForTimeout(2500);
      check("e", `${who}: the page's own address shows the list`, /is back|512,138|to finish/.test(await b.text()), false);
      check("e", `${who}: restored requests`, b.sent.length, 0);
    }
  },

  async f() {
    const b = await open("ada.admin@example.test", { first: list() });
    await b.visit();
    b.hum.list = list({ agents: 1, ai: 1 }, { id: "22222222-2222-4222-8222-222222222222", records: 77, files: 1 });
    await b.page.getByRole("button", { name: "Close this list" }).click();
    await b.page.getByText("77 records and 1 file came back").waitFor();
    check("f", "answers to the close and the read after it", b.hum.answered.slice(-2), [
      { method: "POST", status: 404, list: false },
      { method: "GET", status: 200, list: true },
    ]);
    check("f", "the new list", await b.lines(), ["Agents and integrations, 1", "AI"]);
    check("f", "close errors", await b.page.getByText("couldn’t close the list").count(), 0);
    check("f", "Close is offered for the new one", await b.page.getByRole("button", { name: "Close this list" }).isEnabled(), true);
  },

  async g() {
    const b = await open("ada.admin@example.test", { first: list() });
    await b.visit();
    await b.page.getByRole("button", { name: "Open Mail, 2 sites" }).click();
    await b.h1.filter({ hasText: "Mail service" }).waitFor();
    await b.page.locator(".settings-item", { hasText: "Full export" }).click();
    await b.h1.filter({ hasText: "is back" }).waitFor();
    const kept = await b.page.evaluate(async () => {
      const all = { localStorage: { ...localStorage }, sessionStorage: { ...sessionStorage }, indexedDB: {}, caches: await caches.keys() };
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise((resolve, reject) => {
          const ask = indexedDB.open(name);
          ask.onsuccess = () => resolve(ask.result);
          ask.onerror = () => reject(ask.error);
        });
        for (const store of db.objectStoreNames)
          all.indexedDB[`${name}/${store}`] = await new Promise((resolve, reject) => {
            const ask = db.transaction(store).objectStore(store).getAll();
            ask.onsuccess = () => resolve(ask.result);
            ask.onerror = () => reject(ask.error);
          });
        db.close();
      }
      return all;
    });
    const marks = ["restored", "remaining", "made_at", "11111111-1111-4111-8111-111111111111", "512138", "512,138", "to finish", "is back"];
    for (const place of ["localStorage", "sessionStorage", "indexedDB", "caches"])
      check("g", `${place}: restore marks found`, marks.filter((mark) => JSON.stringify(kept[place]).includes(mark)), []);
    console.log(`     looked in: ${JSON.stringify({ localStorage: Object.keys(kept.localStorage).map((key) => key.replace(/[0-9a-f-]{36}/g, "<id>")), sessionStorage: Object.keys(kept.sessionStorage), indexedDB: Object.keys(kept.indexedDB), caches: kept.caches })}`);
  },

  async pictures() {
    const wide = [1280, 1000];
    const narrow = [390, 844];
    const settled = async (b) => {
      await b.page.evaluate(() => document.fonts.ready);
      await pause(1000);
    };
    await Promise.all(
      [
        ["before", BEFORE, "Full export"],
        ["after", AFTER, "Northfield Foods is back"],
      ].flatMap(([name, base, title]) =>
        [wide, narrow].map(async (size) => {
          const b = await open("ada.admin@example.test", { first: list(), size, scale: 2, base });
          await b.visit(title);
          await settled(b);
          await b.shot(`${name}-page-${size[0]}`);
          if (size === narrow) {
            await b.page.locator(".sites-tray-button").click();
            await pause(500);
            await b.shot(`${name}-menu-390`);
          } else {
            const box = await b.page.locator("aside.settings-tray").boundingBox();
            await b.page.screenshot({ path: join(shots, `${name}-menu-1280.png`), clip: box });
          }
        }),
      ),
    );
    const long = "Northfield-Westermarsch-Lebensmittelverarbeitungsgesellschaft Foods and Beverages International";
    for (const [name, size, organisation] of [
      ["after-zoom200-1280x900", [640, 450], "Northfield Foods"],
      ["after-long-name-390", narrow, long],
      ["after-long-name-1280", wide, long],
    ]) {
      const b = await open("ada.admin@example.test", { first: list(ALL, { organisation }), size, scale: 2 });
      await b.visit("is back");
      await settled(b);
      await b.shot(name);
      check(
        "layout",
        `${name}: page and parts wider than their room`,
        await b.page.evaluate(() => [
          document.documentElement.scrollWidth - innerWidth,
          [...document.querySelectorAll("main *:not(.sr-only)")]
            .filter((e) => getComputedStyle(e).display !== "inline" && e.scrollWidth > e.clientWidth + 1)
            .map((e) => e.className),
        ]),
        [0, []],
      );
    }
  },
};

const only = process.env.ONLY?.split(",");
await Promise.all(
  Object.entries(jobs).map(async ([name, job]) => {
    if (only && !only.includes(name)) return;
    await job().catch((error) => check(name, "ran to its end", error.message.split("\n")[0], "yes"));
  }),
);
await browser.close();
results.sort((x, y) => x.check.localeCompare(y.check));
const failed = results.filter(({ pass }) => !pass).length;
writeFileSync(
  join(here, "results.json"),
  `${JSON.stringify({ product: git("rev-parse", "HEAD"), uncommitted: git("status", "--short"), checks: results.length, failed, results }, null, 2)}\n`,
);
console.log(`product ${git("rev-parse", "HEAD")}: ${results.length} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
