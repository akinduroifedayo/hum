#!/usr/bin/env node
// Drives Hum's webhooks screens and its inbox on a throwaway Hum, for an
// independent visual review. See WALKTHROUGH.md for the steps and commands.
//
//   node walkthrough.mjs --url http://127.0.0.1:5867 --run <run folder>
//        --out <new folder> --playwright <playwright-core folder>
//        [--chrome <Chrome's own binary>] [--only add,skipped] [--inbox before]
//
// It seeds invented data only, starts its own receiver on 127.0.0.1, and
// writes pictures and one recording for each journey to --out. It installs
// nothing. A request to anywhere but this machine is refused and fails the run.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const { values: given } = parseArgs({
  options: {
    url: { type: "string" },
    run: { type: "string" },
    out: { type: "string" },
    playwright: { type: "string" },
    chrome: { type: "string" },
    only: { type: "string" },
    inbox: { type: "string", default: "after" },
  },
});
for (const name of ["url", "run", "out", "playwright"])
  if (!given[name]) {
    console.error(`Give --${name}. See the top of this file.`);
    process.exit(2);
  }
const isLocal = (host) => host === "127.0.0.1" || host === "localhost";
const web = new URL(given.url).origin;
const run = path.resolve(given.run);
const hum = JSON.parse(readFileSync(path.join(run, "hum.json"), "utf8"));
for (const url of [web, hum.database])
  if (!isLocal(new URL(url).hostname))
    throw new Error("Only a throwaway Hum on this machine");
const out = path.resolve(given.out);
mkdirSync(out);
execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });

const { chromium } = createRequire(import.meta.url)(
  path.resolve(given.playwright),
);
const pg = createRequire(path.join(hum.checkout, "package.json"))("pg");
const { createRecord, updateRecord, withActor } = await import(
  pathToFileURL(path.join(hum.checkout, "packages/db/src/index.ts")).href
);
const password = /const password = "([^"]+)"/.exec(
  readFileSync(path.join(hum.checkout, "scripts/dev-fixture.mjs"), "utf8"),
)[1];

// Checks.

const results = [];
function check(name, ok, seen = "") {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` · ${seen}`}`);
}
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(read, ms = 15_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await sleep(150);
  }
}

// The receiver. Each webhook has its own path, and answers as `modes` says.

const modes = new Map();
const received = [];
const receiver = https.createServer(
  {
    key: readFileSync(path.join(run, "receiver.key")),
    cert: readFileSync(path.join(run, "receiver.pem")),
  },
  (request, response) => {
    request.resume();
    request.on("end", async () => {
      const mode = modes.get(request.url) ?? 200;
      received.push({ path: request.url, id: request.headers["webhook-id"] });
      if (mode === "silent") return;
      if (mode === "slow") await sleep(2200);
      response.statusCode = typeof mode === "number" ? mode : 200;
      response.end();
    });
  },
);
await new Promise((done, failed) => {
  receiver.on("error", failed);
  receiver.listen(hum.receiverPort, "127.0.0.1", done);
});
const heardBy = (webhook) =>
  received.filter(({ path: at }) => at === webhook.path);

// Hum's own API and, for time that has to pass, the throwaway database.

const pool = new pg.Pool({ connectionString: hum.database, max: 2 });
const tokens = new Map();
async function call(who, method, at, body) {
  const response = await fetch(`${web}${at}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(who && { authorization: `Bearer ${await tokenOf(who)}` }),
      ...(who?.startsWith("key:") && { "x-hum-request-id": randomUUID() }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok)
    throw new Error(`${method} ${at}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
async function tokenOf(who) {
  if (who.startsWith("key:")) return who.slice(4);
  if (!tokens.has(who)) {
    const { token } = await call(null, "POST", "/api/auth/sign-in", {
      email: `${who}@example.test`,
      password,
      client: "phone",
      device_id: randomUUID(),
    });
    tokens.set(who, token);
  }
  return tokens.get(who);
}
const rows = async (sql, values) => (await pool.query(sql, values)).rows;
const first = async (sql, values) => (await rows(sql, values))[0];
const personId = async (who) =>
  (
    await first("SELECT person_id FROM login WHERE email = $1", [
      `${who}@example.test`,
    ])
  ).person_id;
const ada = await personId("ada.admin");
const site = (await first("SELECT id FROM site WHERE code = 'D02'")).id;
const asAda = (work) => withActor(pool, ada, work);

/** One more event, which every webhook that asks for new locations hears. */
let bays = 0;
const makeEvent = () =>
  call("priya.nair", "POST", `/api/sites/${site}/locations`, {
    id: randomUUID(),
    name: `Bay ${++bays} ${randomUUID().slice(0, 4)}`,
    parent_id: null,
  });

const at = `/api/sites/${site}/webhooks`;
let made = 0;
async function addWebhook(
  name,
  { events = ["location_created"], tail = "" } = {},
) {
  const intent = randomUUID();
  const where = `/hum/${++made}${tail}`;
  await call("ada.admin", "POST", at, {
    intent,
    name,
    address: `https://board.example.test${where}`,
    events,
    account: { role: "Planner" },
  });
  return { id: intent, name, path: where };
}
const viewOf = async ({ id }) =>
  (await call("ada.admin", "GET", `${at}/${id}`)).webhook;
async function change(webhook, action) {
  const { version } = await viewOf(webhook);
  await call("ada.admin", "POST", `${at}/${webhook.id}/${action}`, {
    intent: randomUUID(),
    version,
  });
}
const stateCount = async ({ id }, state) =>
  Number(
    (
      await first(
        "SELECT count(*) FROM webhook_delivery WHERE webhook_id = $1 AND state = $2",
        [id, state],
      )
    ).count,
  );
/** Makes events and waits until this webhook's log has that many more of them. */
async function events(webhook, n, state) {
  const before = await stateCount(webhook, state);
  for (let i = 0; i < n; i++) await makeEvent();
  const done = await until(
    async () => (await stateCount(webhook, state)) >= before + n,
  );
  if (!done) throw new Error(`${webhook.name}: no ${n} more ${state}`);
}

/** Fails one delivery until Hum switches the webhook off, then spaces its tries over the three days they stand for. */
async function failForThreeDays(webhook) {
  modes.set(webhook.path, 503);
  await events(webhook, 1, "retry");
  const { id } = await first(
    "SELECT id FROM webhook_delivery WHERE webhook_id = $1",
    [webhook.id],
  );
  for (let tries = 2; tries <= 11; tries++) {
    await asAda((tx) =>
      tx.client.query(
        "UPDATE webhook_delivery SET due_at = now() WHERE id = $1 AND state = 'retry'",
        [id],
      ),
    );
    await until(
      async () =>
        (
          await first("SELECT attempts FROM webhook_delivery WHERE id = $1", [
            id,
          ])
        ).attempts >= tries,
    );
  }
  await asAda((tx) =>
    tx.client.query(
      "UPDATE webhook_try SET tried_at = tried_at - (11 - attempt) * interval '7.2 hours' WHERE delivery_id = $1",
      [id],
    ),
  );
}

// The browser.

const outside = [];
const problems = [];
const browser = await chromium.launch({
  ...(given.chrome ? { executablePath: given.chrome } : { channel: "chrome" }),
  // Slow enough to follow in the recordings.
  slowMo: 200,
  args: [
    "--disable-background-networking",
    "--disable-component-update",
    "--no-first-run",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost",
  ],
});

async function open(
  who,
  { width = 1440, height = 900, theme = "light", scale = 2, ...more } = {},
) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    colorScheme: theme,
    serviceWorkers: "block",
    ...more,
  });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (isLocal(url.hostname)) return route.fallback();
    outside.push(url.origin);
    return route.abort();
  });
  // The page only ever gets a stand-in, so no picture or recording can show one.
  await context.route(/\/webhooks(\/|$)/, async (route) => {
    if (route.request().method() === "GET") return route.fallback();
    const answer = await route.fetch();
    const text = await answer.text();
    await route.fulfill({
      response: answer,
      body: text.replace(/whsec_[\w+/=-]+/g, "whsec_EXAMPLE_NOT_A_SECRET"),
    });
  });
  // The dev server's own socket would reload the page after Offline.
  await context.routeWebSocket(/.*/, () => {});
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (line) => {
    if (/Warning|not wrapped|Uncaught/.test(line.text()))
      problems.push(line.text());
  });
  await page.goto(web);
  await page.getByLabel("Email").fill(`${who}@example.test`);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page
    .getByRole("button", { name: "Sign in" })
    .waitFor({ state: "detached" });
  await page.locator("main").first().waitFor();
  await sleep(700);
  if (await page.getByText("Choose a site").count())
    await page
      .getByRole("button", { name: /Dallas Plant 02/ })
      .first()
      .click();
  return new Screen(page, { width, theme });
}

let current;
class Screen {
  constructor(page, { width, theme }) {
    current = this;
    this.page = page;
    this.tag = `${width}-${theme}`;
  }
  row({ name }) {
    return this.page.getByRole("group", { name: new RegExp(`^${name}, `) });
  }
  /** A sheet, not a menu that is still closing. */
  get sheet() {
    return this.page.locator("dialog[open]").last();
  }
  get entries() {
    return this.page.locator(".whlog-row");
  }
  button(name, scope = this.page) {
    return scope.getByRole("button", { name, exact: typeof name === "string" });
  }
  says(text, scope = this.page) {
    return scope
      .getByText(text)
      .first()
      .waitFor()
      .then(
        () => true,
        () => false,
      );
  }
  focused() {
    return this.page.evaluate(() => {
      const e = document.activeElement;
      return `${e.getAttribute("aria-label") ?? ""}|${(e.textContent ?? "").slice(0, 90)}`;
    });
  }
  /** Tab, as a person without a mouse would, until focus is on that name. */
  async tabTo(name, most = 90) {
    for (let i = 0; i < most; i++) {
      if (name.test(await this.focused())) return;
      await this.page.keyboard.press("Tab");
    }
    throw new Error(
      `Tab never reached ${name}; focus is on ${await this.focused()}`,
    );
  }
  async press(...keys) {
    for (const key of keys) await this.page.keyboard.press(key);
  }
  async toWebhooks() {
    const { page } = this;
    const narrow = page.viewportSize().width < 768;
    if (narrow) {
      await this.button(/^More/).first().click();
      await page.getByText("Manage", { exact: true }).last().click();
    } else await this.button("Manage").first().click();
    await page.locator("main button").first().waitFor();
    await sleep(500);
    const entry = page.locator(".settings-item", { hasText: "Webhooks" });
    if (!(await entry.isVisible()))
      await page.locator("main button").first().click();
    await entry.click();
    await page.getByRole("heading", { name: "Webhooks", level: 1 }).waitFor();
  }
  async more(webhook, item) {
    await this.button(`More for ${webhook.name}`).click();
    await this.page.getByRole("menuitem", { name: item }).click();
  }
  async refresh() {
    await this.button("Refresh").click();
    await this.entries.first().waitFor();
    await sleep(300);
  }
  async loaded() {
    await this.page
      .getByRole("heading", { name: "Webhook delivery log" })
      .waitFor();
    await this.entries.first().waitFor();
    await sleep(300);
  }
  async back() {
    await this.button("Webhooks").first().click();
    await this.page.locator(".webhook-row").first().waitFor();
    await sleep(300);
  }
  async chips() {
    return this.page.locator(".audit-filters .audit-chip").allInnerTexts();
  }
  async tick(n) {
    await this.entries.nth(n).getByRole("checkbox").focus();
    await this.press("Space");
  }
  /** A picture, after checks that hold on every one of them. */
  async shot(name) {
    await sleep(600);
    const found = await this.page.evaluate(() => {
      const html = document.documentElement;
      const probe = document.createElement("span");
      const color = (name) => {
        probe.style.color = `var(${name})`;
        return getComputedStyle(probe).color;
      };
      document.body.append(probe);
      const want = [
        color("--bg-elevated"),
        color("--border-strong"),
        color("--text-secondary"),
      ].join();
      const wrong = [];
      const seen = [];
      for (const button of document.querySelectorAll(
        ".hum-btn:disabled:not([aria-busy='true'])",
      )) {
        const look = getComputedStyle(button);
        let shown = 1;
        for (let e = button; e; e = e.parentElement)
          shown *= Number(getComputedStyle(e).opacity);
        const is = [
          look.backgroundColor,
          look.borderTopColor,
          look.color,
        ].join();
        seen.push(button.textContent.trim());
        if (is !== want || shown !== 1)
          wrong.push(`${button.textContent.trim()}: ${is} at ${shown}`);
      }
      probe.remove();
      return {
        wrong,
        seen,
        secret: /whsec_(?!EXAMPLE_NOT_A_SECRET)/.test(
          html.outerHTML +
            [...document.querySelectorAll("input")].map((i) => i.value).join(),
        ),
        wide: html.scrollWidth - html.clientWidth,
      };
    });
    if (found.secret) throw new Error(`A secret would show in ${name}`);
    if (found.seen.length > 0)
      check(
        `${name}: waiting buttons stay readable (${[...new Set(found.seen)].join(", ")})`,
        found.wrong.length === 0,
        found.wrong.join("; "),
      );
    if (found.wide > 0) check(`${name}: no sideways scroll`, false, found.wide);
    await this.page.screenshot({
      path: path.join(out, `${name}-${this.tag}.png`),
    });
  }
  async record(name, drive) {
    const frames = mkdtempSync(path.join(tmpdir(), "walkthrough-"));
    const cdp = await this.page.context().newCDPSession(this.page);
    const taken = [];
    cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      const file = path.join(frames, `${taken.length}.jpg`);
      writeFileSync(file, Buffer.from(data, "base64"));
      taken.push({ file, at: metadata.timestamp });
      cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    });
    const { width, height } = this.page.viewportSize();
    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 85,
      maxWidth: width,
      maxHeight: height,
    });
    try {
      await drive();
    } finally {
      await sleep(600);
      await cdp.send("Page.stopScreencast").catch(() => {});
      const list = taken.flatMap(({ file, at: time }, i) => [
        `file '${file}'`,
        `duration ${Math.max(0.02, (taken[i + 1]?.at ?? time + 1) - time).toFixed(3)}`,
      ]);
      const last = taken.at(-1);
      if (last) {
        const script = path.join(frames, "frames.txt");
        writeFileSync(script, [...list, `file '${last.file}'`].join("\n"));
        execFileSync(
          "ffmpeg",
          [
            ...["-y", "-loglevel", "error", "-f", "concat", "-safe", "0"],
            ...["-i", script, "-fps_mode", "vfr", "-pix_fmt", "yuv420p"],
            ...["-vf", `scale=${width - (width % 2)}:${height - (height % 2)}`],
            path.join(out, `${name}-${this.tag}.mp4`),
          ],
          { stdio: ["ignore", "ignore", "inherit"] },
        );
      }
      check(`${name}: recorded`, taken.length > 3, taken.length);
    }
  }
  close() {
    return this.page.context().close();
  }
}

// The journeys.

const journeys = {
  /** Add a webhook and test it, with the keyboard alone. */
  async add() {
    const s = await open("ada.admin");
    const { page } = s;
    const list = /\/api\/.*\/webhooks$/;
    await page.route(list, async (route) => {
      await sleep(1600);
      await route.fallback();
    });
    await s.record("add", async () => {
      const arrive = s.toWebhooks();
      await page.locator(".settings-page [aria-busy=true]").first().waitFor();
      await s.shot("add-01-loading");
      await arrive;
      await page.unroute(list);
      check("add: empty state", await s.says("No webhooks yet"));
      check(
        "add: the log is outlined beside the one filled button",
        (await s.button("Webhook delivery log").isVisible()) &&
          (await page.locator("main .hum-btn--primary").count()) === 1,
      );
      await s.shot("add-02-empty");
      await s.tabTo(/\|Add webhook$/);
      await s.press("Enter");
      const { sheet } = s;
      await sheet.waitFor();
      await s.tabTo(/\|Save webhook$/);
      await s.press("Enter");
      for (const text of [
        "Give the webhook a name.",
        "Add an address.",
        "Choose what it runs as.",
      ])
        check(`add: says ${text}`, await s.says(text, sheet));
      check(
        "add: focus goes to the first field that is wrong",
        await page
          .getByLabel("Name", { exact: true })
          .evaluate((e) => e === document.activeElement),
        await s.focused(),
      );
      await s.shot("add-03-missing");
      await page.keyboard.type("Line board", { delay: 30 });
      await s.press("Tab");
      await page.keyboard.type("https://board.example.test/hum/first", {
        delay: 15,
      });
      await s.press("Tab", "ArrowDown");
      await page.keyboard.type("A new");
      await s.press("Enter");
      await s.press("Tab", "ArrowDown");
      await page.keyboard.type("Planner");
      await s.press("Enter");
      check(
        "add: a new account's role is chosen by keyboard",
        await s.says("Planner", sheet),
      );
      await page.getByLabel("Search events").focus();
      await page.keyboard.type("location", { delay: 30 });
      await s.press("Tab", "Space");
      await s.shot("add-04-filled");
      await s.tabTo(/\|Save webhook$/);
      await s.press("Enter");
      await page.locator(".webhook-secret").waitFor();
      check(
        "add: the secret is shown once",
        await s.says(
          "Copy Line board’s signing secret now. You won’t see it again.",
        ),
      );
      await s.press("Escape");
      check(
        "add: Escape leaves the secret open",
        await page.locator(".webhook-secret").isVisible(),
      );
      await s.shot("add-05-secret");
      await s.tabTo(/\|Done$/);
      await s.press("Enter");
      await sleep(400);
      check(
        "add: focus is on the new row",
        (await s.focused()).startsWith("Line board, on|"),
        await s.focused(),
      );
      await s.shot("add-06-on");
      await s.tabTo(/^More for Line board\|/);
      await s.press("Enter", "ArrowDown", "Enter");
      check(
        "add: the test's answer is under the row",
        await s.says(/^Accepted\. Line board answered 200 at \d\d:\d\d\.$/),
      );
      await s.shot("add-07-tested");
    });
    await s.close();
  },

  /** The inbox, matched on main (--inbox before) and here. */
  async inbox() {
    const label = given.inbox === "before" ? "before" : "after";
    await seedInbox(label === "after");
    if (label === "after") {
      const { notifications } = await call(
        "ada.admin",
        "GET",
        `/api/notifications?site=${site}`,
      );
      check(
        "inbox: a phone's own feed holds the switched-off webhook",
        notifications.some(({ kind }) => kind === "webhook_switched_off"),
      );
    }
    for (const [width, height, theme] of [
      [1440, 900, "light"],
      [1440, 900, "dark"],
      [390, 844, "light"],
    ]) {
      const s = await open("ada.admin", { width, height, theme });
      await s.record(`inbox-${label}`, async () => {
        await s
          .button(/^Notifications/)
          .first()
          .click();
        for (const text of [
          "Guard sensor trips",
          "Belt slips",
          "Oil on the floor",
          ...(label === "after" ? ["Paint line board"] : []),
        ])
          check(
            `inbox ${label} ${s.tag}: ${text}`,
            await s.says(new RegExp(text)),
          );
        await s.shot(`inbox-${label}`);
      });
      await s.close();
    }
  },

  /** `2 events skipped`, after an earlier pause and with tries waiting. */
  async skipped() {
    const kiln = await addWebhook("Kiln board");
    await change(kiln, "pause");
    await events(kiln, 3, "skipped");
    await change(kiln, "resume");
    modes.set(kiln.path, 503);
    await events(kiln, 2, "retry");
    const s = await open("ada.admin");
    const { page } = s;
    const chip = /^Result: /;
    await s.record("skipped", async () => {
      await s.toWebhooks();
      const line = s.button(
        /^2 deliveries are being tried again\./,
        s.row(kiln),
      );
      check("skipped: the trouble line", await line.isVisible());
      await s.shot("skipped-01-trouble");
      await line.click();
      await s.loaded();
      check(
        "skipped: it opens those 2",
        (await s.entries.count()) === 2 &&
          (await s.chips())[0] === "Result: Trying again",
        await s.chips(),
      );
      await s.shot("skipped-02-trying");
      await s.back();
      await s.more(kiln, "Pause");
      check(
        "skipped: who paused it",
        await s.says(/^Paused by Ada Admin, /, s.row(kiln)),
      );
      await events(kiln, 2, "skipped");
      await page.reload();
      await sleep(700);
      await s.toWebhooks();
      const count = s.button("2 events skipped", s.row(kiln));
      check("skipped: the row counts 2", await count.isVisible());
      await s.shot("skipped-03-row");
      await count.click();
      await s.loaded();
      check(
        "skipped: the log opens those 2 alone",
        (await s.entries.count()) === 2 && (await s.says("2 matches")),
        await s.entries.count(),
      );
      check(
        "skipped: the chip says so",
        (await s.chips()).join() ===
          "Result: 2 events skipped,Webhook: Kiln board",
        await s.chips(),
      );
      await s.shot("skipped-04-those-two");
      await s.button(chip).click();
      const menu = page.getByRole("dialog", { name: "Result" });
      await menu.waitFor();
      check(
        "skipped: nothing is ticked in its menu",
        (await menu.locator("[aria-checked=true]").count()) === 0,
      );
      await s.shot("skipped-05-menu");
      await s.press("Escape");
      await s.refresh();
      check(
        "skipped: Refresh keeps it",
        (await s.chips())[0] === "Result: 2 events skipped" &&
          (await s.entries.count()) === 2,
        await s.chips(),
      );
      await s.entries.first().locator(".whlog-open").click();
      await s.sheet.getByText("Not tried yet.").waitFor();
      check(
        "skipped: the sheet says why it can't be sent now",
        await s.says("Kiln board is paused. Resume it first.", s.sheet),
      );
      await s.shot("skipped-06-sheet");
      await s.press("Escape");
      check(
        "skipped: closing the sheet keeps it",
        (await s.chips())[0] === "Result: 2 events skipped",
      );
      await s.button(chip).click();
      await page.getByRole("menuitemcheckbox", { name: "Skipped" }).click();
      await s.press("Escape");
      await until(async () => (await s.entries.count()) === 7);
      check(
        "skipped: Skipped shows every one, 3 earlier, 2 that waited and these 2",
        (await s.entries.count()) === 7 &&
          (await s.chips())[0] === "Result: Skipped",
        `${await s.entries.count()} ${await s.chips()}`,
      );
      await s.shot("skipped-07-all");
      await s.back();
      check(
        "skipped: Back is on its row",
        (await s.focused()).startsWith("Kiln board, paused|"),
        await s.focused(),
      );
      await s.button("2 events skipped", s.row(kiln)).click();
      await s.loaded();
      await s.button("Clear Result: 2 events skipped").click();
      await until(async () => (await s.entries.count()) === 7);
      check(
        "skipped: the chip's × ends it",
        (await s.chips())[0] === "Result: All",
        await s.chips(),
      );
      await s.back();
      modes.set(kiln.path, 200);
      await s.button("Resume", s.row(kiln)).click();
      const hand = s.button("7 events can still be sent by hand", s.row(kiln));
      check(
        "skipped: on again, with 7 to send",
        await hand.waitFor().then(
          () => true,
          () => false,
        ),
        await s.row(kiln).innerText(),
      );
      await s.shot("skipped-08-resumed");
      await hand.click();
      await s.loaded();
      check(
        "skipped: that opens exactly 7",
        (await s.entries.count()) === 7 && (await s.says("7 matches")),
      );
      await s.tick(0);
      await s.tick(1);
      await s.shot("skipped-09-chosen");
      await s.button("Send 2 again").click();
      await page
        .getByText("Send 2 deliveries again? They may arrive in any order.")
        .waitFor()
        .catch(() => {});
      await s.shot("skipped-10-confirm");
      await s.button("Send 2 again", s.sheet).click();
      check(
        "skipped: both were accepted",
        await s.says(/2 deliveries were sent again\. 2 were accepted\./),
      );
      check("skipped: each went once", heardBy(kiln).slice(-2).length === 2);
      await s.shot("skipped-11-sent");
    });
    await s.close();
  },

  /** The webhook goes on, and off again, while the list is open. */
  async changed() {
    const dock = await addWebhook("Dock feed");
    await change(dock, "pause");
    await events(dock, 2, "skipped");
    const s = await open("ada.admin");
    await s.record("changed", async () => {
      await s.toWebhooks();
      await s.button("2 events skipped", s.row(dock)).click();
      await s.loaded();
      // Another Admin, elsewhere.
      await change(dock, "resume");
      await change(dock, "pause");
      await events(dock, 1, "skipped");
      await s.refresh();
      await until(async () => (await s.entries.count()) === 1);
      check(
        "changed: another pause shows its own 1, never both",
        (await s.entries.count()) === 1 &&
          (await s.chips())[0] === "Result: 1 event skipped",
        await s.chips(),
      );
      await s.shot("changed-01-next-pause");
      await change(dock, "resume");
      await s.refresh();
      await until(async () => (await s.entries.count()) === 3);
      check(
        "changed: once on, it is plain Skipped",
        (await s.entries.count()) === 3 &&
          (await s.chips())[0] === "Result: Skipped",
        await s.chips(),
      );
      await s.shot("changed-02-on");
    });
    await s.close();
  },

  /** An answer that never arrives, and what Hum does about it. */
  async recovery() {
    const press = await addWebhook("Press board");
    await events(press, 3, "accepted");
    const s = await open("ada.admin");
    const { page } = s;
    const lose = (at, before = () => {}) =>
      page.route(
        at,
        async (route) => {
          await before();
          await route.fetch();
          await route.abort("connectionreset");
        },
        { times: 1 },
      );
    await s.record("recovery", async () => {
      await s.toWebhooks();
      await s.more(press, "Show its deliveries");
      await s.loaded();
      const before = heardBy(press).length;
      await lose("**/deliveries/resend");
      await s.tick(0);
      await s.button("Send 1 again").click();
      check(
        "recovery: says the answer was lost",
        await s.says(
          "Hum didn’t answer, so 1 delivery may or may not have been sent again. Trying again won’t send it twice.",
        ),
      );
      await s.shot("recovery-01-lost");
      await s.tick(1);
      check(
        "recovery: another send waits, and says why",
        await s.says(
          "Hum hasn’t settled the last send yet. Finish that one first.",
        ),
      );
      await s.shot("recovery-02-waits");
      await s.button("Try again").click();
      check(
        "recovery: settled, and sent once",
        (await s.says(
          "1 delivery had already been sent again. Hum didn’t send it twice.",
        )) && heardBy(press).length === before + 1,
        heardBy(press).length - before,
      );
      await s.shot("recovery-03-settled");
      await s.refresh();
      modes.set(press.path, "slow");
      await page.route(
        "**/deliveries/resend",
        async (route) => {
          void route.fetch().catch(() => {});
          await sleep(300);
          await route.abort("connectionreset");
        },
        { times: 1 },
      );
      await s.tick(0);
      await s.button("Send 1 again").click();
      await s.says(/may or may not have been sent again/);
      await s.button("Try again").click();
      check(
        "recovery: still sending is told apart",
        await s.says(/^Hum is still sending 1 delivery, or stopped part way\./),
      );
      await s.shot("recovery-04-unfinished");
      await sleep(2000);
      await s.button("Check again").click();
      check(
        "recovery: then it is settled",
        await s.says(/had already been sent again/),
      );
      modes.set(press.path, 200);
      await s.refresh();
      await s.back();
      await lose("**/webhooks/*/test");
      await s.more(press, "Send test event");
      check(
        "recovery: a test's lost answer",
        await s.says(
          "Hum didn’t answer, so this test may or may not have been sent. Trying again won’t send it twice.",
          s.row(press),
        ),
      );
      await s.shot("recovery-05-test-lost");
      await lose(/\/webhooks\/[^/]+\/new-secret$/);
      await s.more(press, "New signing secret");
      await page
        .getByRole("heading", {
          name: "Issue a new signing secret for Press board?",
        })
        .waitFor();
      await s.shot("recovery-06-new-secret");
      await s.button("Issue new secret").click();
      await sleep(900);
      await s.shot("recovery-07-secret-lost");
      check(
        "recovery: a new secret's lost answer",
        await s.says("Hum didn’t answer. Try again. Nothing is done twice."),
      );
      await s.button("Issue new secret").click();
      check(
        "recovery: asked again, Hum says the secret can't be shown",
        await s.says(
          "Press board was saved, but its secret didn’t reach this page.",
        ),
      );
      check(
        "recovery: another waits until the old secret has stopped",
        (await s.says(/Old secret works until /, s.sheet)) &&
          (await s.button("Issue new secret").isDisabled()),
      );
      await s.shot("recovery-08-secret-gone");
      await s.press("Escape");
    });
    await s.close();
  },

  /** Switched off after three days of failures, from the inbox to On. */
  async off() {
    const night = await addWebhook("Night shift board");
    await failForThreeDays(night);
    await events(night, 2, "skipped");
    const s = await open("ada.admin");
    const { page } = s;
    await s.record("off", async () => {
      await s
        .button(/^Notifications/)
        .first()
        .click();
      const notice = page.getByText(/switched off after 3 days/i).first();
      await notice.waitFor();
      await s.shot("off-01-inbox");
      await notice.click();
      await s.row(night).waitFor();
      await sleep(500);
      check(
        "off: the notice opens its row",
        (await s.focused()).startsWith(
          "Night shift board, switched off after failures|",
        ),
        await s.focused(),
      );
      check(
        "off: why, in DESIGN.md's words",
        await s.says(
          /^Tried about 10 times over 3 days\. Last answer: 503 (on .* )?at \d\d:\d\d\.$/,
          s.row(night),
        ),
        await s.row(night).innerText(),
      );
      await s.shot("off-02-row");
      await s.button("2 events skipped", s.row(night)).click();
      await s.loaded();
      check(
        "off: its count opens those 2",
        (await s.entries.count()) === 2 &&
          (await s.chips())[0] === "Result: 2 events skipped",
        await s.chips(),
      );
      await s.shot("off-03-skipped");
      await s.back();
      modes.set(night.path, 200);
      await s.more(night, "Send test event");
      check(
        "off: a repair can be tested first",
        await s.says(/^Accepted\. Night shift board answered 200/),
      );
      await s.button("Switch on", s.row(night)).click();
      check(
        "off: on again",
        (await s.says("Night shift board is on.")) &&
          (await s.says("3 events can still be sent by hand")),
        await s.row(night).innerText(),
      );
      await s.shot("off-04-on");
    });
    await s.close();
  },

  /** After a restore: off, with its old secret gone. */
  async restored() {
    const oven = await addWebhook("Oven board");
    await change(oven, "pause");
    await events(oven, 1, "skipped");
    await change(oven, "resume");
    await asAda((tx) =>
      updateRecord(tx, "webhook", oven.id, {
        off_reason: "restore",
        off_since: new Date(),
      }),
    );
    await events(oven, 2, "skipped");
    const cold = await addWebhook("Cold store board");
    await asAda((tx) =>
      updateRecord(tx, "webhook", cold.id, {
        address: null,
        address_host: null,
        off_reason: "restore",
        off_since: new Date(),
      }),
    );
    const s = await open("ada.admin");
    await s.record("restored", async () => {
      await s.toWebhooks();
      check(
        "restored: the row says so",
        (await s.says(/^Off since the restore on /, s.row(oven))) &&
          (await s.says(
            "Its old signing secret no longer works.",
            s.row(oven),
          )),
      );
      check(
        "restored: one that lost its address asks for it",
        (await s.says("Add an address.", s.row(cold))) &&
          (await s.button("Edit", s.row(cold)).isVisible()),
      );
      await s.shot("restored-01-row");
      await s.button("2 events skipped", s.row(oven)).click();
      await s.loaded();
      check(
        "restored: 2 since the restore, not the 1 before it",
        (await s.entries.count()) === 2,
      );
      await s.tick(0);
      check(
        "restored: a send waits for the new secret",
        await s.says("Switch Oven board on with its new signing secret first."),
      );
      await s.shot("restored-02-log");
      await s.back();
      await s.button("Switch on and issue new secret", s.row(oven)).click();
      await s.page.locator(".webhook-secret").waitFor();
      await s.shot("restored-03-secret");
      await s.button("Done").click();
      check("restored: on", await s.says("Oven board is on."));
      await s.shot("restored-04-on");
    });
    await s.close();
  },

  /** Someone else changes the webhook while its sheet is open. */
  async conflict() {
    const saw = await addWebhook("Saw board");
    const s = await open("sol.park");
    const { page, sheet } = s;
    await s.record("conflict", async () => {
      await s.toWebhooks();
      await s.more(saw, "Edit");
      await sheet.waitFor();
      await page.getByLabel("Name", { exact: true }).fill("Saw board, west");
      const { version, address, events: asked, account } = await viewOf(saw);
      await call("ada.admin", "PUT", `${at}/${saw.id}`, {
        intent: randomUUID(),
        version,
        name: "Saw board 2",
        address,
        events: asked,
        account: { role: account.roles[0] },
      });
      await s.button("Save webhook").click();
      check(
        "conflict: says who changed it, and keeps what was typed",
        (await s.says(/^Ada Admin changed this webhook at /, sheet)) &&
          (await page.getByLabel("Name", { exact: true }).inputValue()) ===
            "Saw board, west",
      );
      await s.shot("conflict-01-refused");
      await s.button("Show their version").click();
      check(
        "conflict: shows theirs",
        await until(
          async () =>
            (await page.getByLabel("Name", { exact: true }).inputValue()) ===
            "Saw board 2",
        ),
      );
      await s.shot("conflict-02-theirs");
      await s.button("Cancel", sheet).click();
    });
    await s.close();
  },

  /** An address inside the plant: refused, allowed, and not lost on the way. */
  async private() {
    const s = await open("ada.admin");
    const { page, sheet } = s;
    const box = page.getByRole("switch", {
      name: "Allow addresses inside your own network",
    });
    const press = async () => {
      await box.focus();
      await s.press("Space");
    };
    await s.record("private", async () => {
      await s.toWebhooks();
      await s.button("Add webhook").click();
      await sheet.waitFor();
      await page.getByLabel("Name", { exact: true }).fill("Boiler board");
      await sheet
        .locator("input[type=url]")
        .fill("https://plant.example.test/hum/boiler");
      await page.getByLabel("Runs as").click();
      await page
        .getByRole("option", { name: "A new one for this webhook" })
        .click();
      await page.getByLabel("Role", { exact: true }).click();
      await page.getByRole("option", { name: "Planner" }).click();
      await s.button("Save webhook").click();
      const link = s.button(
        "This address is inside your own network. You can allow that under Private addresses.",
        sheet,
      );
      await link.waitFor();
      await s.shot("private-01-refused");
      await link.click();
      check(
        "private: what was typed is kept",
        await s.says("What you typed for the webhook is kept."),
      );
      await s.shot("private-02-kept");
      await press();
      await until(() => box.isChecked());
      await s.shot("private-03-allowed");
      await s.button("Go back to it").click();
      check(
        "private: back in the sheet with it all",
        (await page.getByLabel("Name", { exact: true }).inputValue()) ===
          "Boiler board",
      );
      await s.button("Save webhook").click();
      await page.locator(".webhook-secret").waitFor();
      await s.button("Done").click();
      await press();
      check(
        "private: switching it off names the webhook",
        await s.says(
          /Boiler board sends to an address inside your network/,
          sheet,
        ),
      );
      await s.shot("private-04-switch-off");
      await s.button("Switch off", sheet).click();
      await until(async () => !(await box.isChecked()));
    });
    await s.close();
  },

  /** An event on its way for the first time. */
  async waiting() {
    const pump = await addWebhook("Pump board");
    await events(pump, 1, "accepted");
    const s = await open("ada.admin");
    await s.record("waiting", async () => {
      await s.toWebhooks();
      await s.more(pump, "Show its deliveries");
      await s.loaded();
      modes.set(pump.path, "silent");
      await makeEvent();
      const seen = await until(async () => {
        await s.button("Refresh").click();
        await s.entries.first().waitFor();
        return (await s.entries.first().innerText()).includes(
          "Waiting to be sent",
        );
      }, 5000);
      check("waiting: says it is waiting, not trying again", seen);
      await s.shot("waiting-01");
      check(
        "waiting: then why it is tried again",
        await until(async () => {
          await s.button("Refresh").click();
          await s.entries.first().waitFor();
          return (await s.entries.first().innerText()).includes("Trying again");
        }),
      );
      await s.shot("waiting-02-no-answer");
    });
    modes.set(pump.path, 200);
    await s.close();
  },

  /** What fails, what waits for a connection, and a role that is taken away. */
  async states() {
    const lift = await addWebhook("Lift board");
    await events(lift, 2, "accepted");
    const s = await open("sol.park");
    const { page } = s;
    const context = page.context();
    const list = /\/api\/.*\/webhooks$/;
    const log = /\/api\/.*\/webhooks\/deliveries/;
    const fail = (at) =>
      page.route(at, (route) => route.fulfill({ status: 500, body: "{}" }));
    await s.record("states", async () => {
      await fail(list);
      await s.toWebhooks();
      check(
        "states: the list fails",
        await s.says("Couldn’t load the webhooks"),
      );
      await s.shot("states-01-list-failed");
      await page.unroute(list);
      await s.button("Try again").click();
      await s.row(lift).waitFor();
      await context.setOffline(true);
      check("states: the list offline", await s.says("No connection."));
      await s.shot("states-02-list-offline");
      await context.setOffline(false);
      await sleep(400);
      await s.more(lift, "Edit");
      const { sheet } = s;
      await sheet.waitFor();
      await page.getByLabel("Name", { exact: true }).fill("Lift board, east");
      await context.setOffline(true);
      await sleep(300);
      check(
        "states: the sheet offline keeps what was typed, and Save waits",
        (await page.getByLabel("Name", { exact: true }).inputValue()) ===
          "Lift board, east" && (await s.button("Save webhook").isDisabled()),
      );
      await s.shot("states-03-sheet-offline");
      await context.setOffline(false);
      await sleep(300);
      await s.button("Cancel", sheet).click();
      await s.button("Discard").click();
      await fail(log);
      await s.more(lift, "Show its deliveries");
      check(
        "states: the log fails",
        await s.says("Couldn’t load the webhook delivery log"),
      );
      await s.shot("states-04-log-failed");
      await page.unroute(log);
      await s.button("Try again").click();
      await s.loaded();
      await page.route(
        log,
        async (route) => {
          await sleep(1500);
          await route.fallback();
        },
        { times: 1 },
      );
      await s.button("Refresh").click();
      await page.locator(".dlog-list .hum-skeleton").first().waitFor();
      await s.shot("states-05-log-loading");
      await s.loaded();
      await s.tick(0);
      await context.setOffline(true);
      check(
        "states: the log offline keeps its rows and says from when",
        (await s.says(/^No connection\. Showing what was loaded at /)) &&
          (await s.entries.count()) === 2,
      );
      await s.shot("states-06-log-offline");
      await context.setOffline(false);
      await sleep(300);
      const sol = await personId("sol.park");
      const member = await first(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL",
        [site, sol],
      );
      const roles = (to) =>
        asAda((tx) =>
          updateRecord(tx, "site_member", member.id, { roles: to }),
        );
      await roles(["Technician"]);
      await s.button("Refresh").click();
      check(
        "states: with the role gone, nothing it showed is left",
        (await until(
          async () =>
            !(await page.locator("body").innerText()).includes("Lift board"),
        )) && (await s.says(/Only an Admin at Dallas Plant 02 can/)),
        await page.locator("body").innerText(),
      );
      await s.shot("states-07-role-gone");
      await roles(["Admin"]);
    });
    await s.close();
  },

  /** One column: 390 wide, light and dark, with long names. */
  async narrow() {
    const long = await longNamed();
    for (const theme of ["light", "dark"]) {
      const s = await open("ada.admin", {
        width: 390,
        height: 844,
        theme,
        hasTouch: true,
      });
      await s.record("narrow", () => narrowSteps(s, long, "narrow"));
      await s.close();
    }
  },

  /** 200% zoom of a 1440 by 900 window: half the CSS pixels, twice the size. */
  async zoom() {
    const long = await longNamed();
    const s = await open("ada.admin", { width: 720, height: 450 });
    s.tag = "1440-at-200-light";
    await s.record("zoom", () => narrowSteps(s, long, "zoom"));
    await s.close();
  },

  /** Between 768 and 1023: the page, the log and the sheet. */
  async middle() {
    const long = await longNamed();
    const s = await open("ada.admin", { width: 820, height: 1000 });
    await s.record("middle", async () => {
      await s.toWebhooks();
      await s.row(long).scrollIntoViewIfNeeded();
      await s.shot("middle-01-list");
      await s.button("2 events skipped", s.row(long)).click();
      await s.loaded();
      check(
        "middle: both filters stay, with nothing folded",
        (await s.chips()).length === 2 &&
          !(await s.page.locator(".dlog-more").count()),
        await s.chips(),
      );
      await s.shot("middle-02-log");
      await s.back();
      await s.more(long, "Edit");
      await s.sheet.waitFor();
      const { width } = await s.sheet.boundingBox();
      check("middle: the sheet keeps its width", width === 440, width);
      await s.shot("middle-03-edit");
      await s.button("Cancel").click();
    });
    await s.close();
  },

  /** The same screens in dark, with every kind of button that waits. */
  async dark() {
    const mill = await addWebhook("Mill board");
    await change(mill, "pause");
    await events(mill, 2, "skipped");
    const s = await open("ada.admin", { theme: "dark" });
    const { page } = s;
    await s.record("dark", async () => {
      await s.toWebhooks();
      await s.shot("dark-01-list");
      await s.more(mill, "Edit");
      await s.sheet.waitFor();
      check(
        "dark: a test waits while it is paused, and says so",
        await s.says("Resume it first, then test."),
      );
      await s.shot("dark-02-sheet");
      await s.button("Cancel").click();
      await s.button("2 events skipped", s.row(mill)).click();
      await s.loaded();
      await s.tick(0);
      await s.shot("dark-03-log");
      await page.context().setOffline(true);
      await s.says(/^No connection\. Showing/);
      await s.shot("dark-04-log-offline");
      await s.button("Webhooks").first().click();
      check(
        "dark: the list says it couldn't load offline",
        await s.says("Connect to Hum to load the webhooks."),
      );
      await s.shot("dark-05-list-offline");
      await page.context().setOffline(false);
    });
    await s.close();
  },

  /** Reduced motion: the sheet, the menu and the dialog move nothing. */
  async motion() {
    const belt = await addWebhook("Belt board");
    const s = await open("ada.admin", { reducedMotion: "reduce" });
    const { page } = s;
    const moving = () =>
      page.evaluate(() =>
        document
          .getAnimations()
          .filter(
            (a) =>
              a.playState === "running" &&
              a.effect
                .getKeyframes()
                .some((k) =>
                  ["transform", "translate", "scale"].some(
                    (p) => k[p] && k[p] !== "none",
                  ),
                ),
          )
          .map((a) => a.effect.target?.className ?? ""),
      );
    await s.record("motion", async () => {
      await s.toWebhooks();
      const seen = [];
      await s.button(`More for ${belt.name}`).click();
      seen.push(...(await moving()));
      await page.getByRole("menuitem", { name: "Edit" }).click();
      await s.sheet.waitFor();
      seen.push(...(await moving()));
      await s.shot("motion-01-sheet");
      await s.button("Cancel").click();
      seen.push(...(await moving()));
      await s.more(belt, "Remove");
      seen.push(...(await moving()));
      await s.shot("motion-02-remove");
      await s.button("Keep it").click();
      check("motion: nothing moves", seen.length === 0, seen.join("; "));
    });
    await s.close();
  },
};

let longHook;
async function longNamed() {
  if (longHook) return longHook;
  longHook = await addWebhook(
    "Packaging hall line 3 palletizer and stretch wrapper maintenance board for the night shift supervisors",
    { tail: "/packaging-hall/line-3/palletizer-and-stretch-wrapper/night" },
  );
  await change(longHook, "pause");
  await events(longHook, 2, "skipped");
  return longHook;
}

async function narrowSteps(s, long, name) {
  const { page } = s;
  await s.toWebhooks();
  await s.row(long).scrollIntoViewIfNeeded();
  await s.shot(`${name}-01-list`);
  await s.button("2 events skipped", s.row(long)).click();
  await s.loaded();
  const more = page.locator(".dlog-more");
  const filters = async () => [
    (await s.chips()).filter((text) => !/filters/i.test(text)).length,
    (await more.count()) ? await more.innerText() : null,
  ];
  check(
    `${name}: both filters set, so both chips and nothing folded`,
    (await filters()).join() === "2,",
    await filters(),
  );
  await s.shot(`${name}-02-both-filters`);
  await s.button("Clear Result: 2 events skipped").click();
  await sleep(600);
  check(
    `${name}: one filter set, so its chip and More filters (1)`,
    (await filters()).join() === "1,More filters (1)",
    await filters(),
  );
  await s.shot(`${name}-03-one-filter`);
  await s.button("Clear filters").click();
  await sleep(600);
  check(
    `${name}: no filter set, so More filters (2) alone`,
    (await filters()).join() === "0,More filters (2)",
    await filters(),
  );
  await s.shot(`${name}-04-no-filter`);
  await more.click();
  check(
    `${name}: More filters opens both`,
    (await filters())[0] === 2,
    await filters(),
  );
  await s.shot(`${name}-05-more-filters`);
  await s.entries.first().locator(".whlog-open").click();
  await s.sheet.getByRole("heading", { name: "Tries" }).waitFor();
  await s.shot(`${name}-06-delivery`);
  await s.press("Escape");
  await s.back();
  await s.more(long, "Edit");
  await s.sheet.waitFor();
  await s.shot(`${name}-07-edit`);
  const save = await s.button("Save webhook").boundingBox();
  check(
    `${name}: the sheet's foot is in view`,
    save && save.y + save.height <= page.viewportSize().height + 1,
    JSON.stringify(save),
  );
  await s.button("Cancel").click();
}

/** A program's mention and comment, a person's comment and, here, a switched-off webhook. */
async function seedInbox(webhooks) {
  const member = await first(
    "SELECT id, roles FROM site_member WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL",
    [site, ada],
  );
  await asAda((tx) =>
    member
      ? updateRecord(tx, "site_member", member.id, {
          roles: [...new Set([...member.roles, "Technician"])],
        })
      : createRecord(tx, "site_member", {
          site_id: site,
          person_id: ada,
          roles: ["Technician"],
        }),
  );
  const { agent, key } = await call("ada.admin", "POST", "/api/agents", {
    kind: "integration",
    name: "Line sensor",
    acts_for_id: null,
    sites: [{ site_id: site, roles: ["Technician"] }],
    company_role: null,
  });
  await call("ada.admin", "PUT", `/api/agents/${agent.id}/grants`, {
    site_id: site,
    action: "commentOnWorkOrders",
    on: true,
  });
  const place = await first(
    "SELECT id FROM location WHERE site_id = $1 AND deleted_at IS NULL ORDER BY created_at LIMIT 1",
    [site],
  );
  const order = async (title) => {
    const { work_order } = await call(
      "priya.nair",
      "POST",
      `/api/sites/${site}/work-orders`,
      {
        asset_id: null,
        location_id: place.id,
        title,
        work_type: "corrective",
        urgency: "normal",
      },
    );
    await asAda((tx) =>
      updateRecord(tx, "work_order", work_order.id, { lead_id: ada }),
    );
    return work_order.id;
  };
  const program = (id, body, mentions = []) =>
    call(`key:${key.key}`, "POST", `/api/work-orders/${id}/comments`, {
      body,
      mentions,
      reason: "Third trip in the run log",
    });
  await program(
    await order("Guard sensor trips"),
    "@Ada Admin it tripped again",
    [{ kind: "person", id: ada, label: "Ada Admin", at: 0 }],
  );
  await program(await order("Belt slips"), "It slipped at 60 Hz");
  await call("dana.reyes", "POST", "/api/comments", {
    id: randomUUID(),
    table: "work_order",
    record: await order("Oil on the floor"),
    body: "Wiped up. Looks like the gearbox seal.",
    mentions: [],
  });
  if (webhooks) {
    const paint = await addWebhook("Paint line board");
    await failForThreeDays(paint);
  }
  await until(
    async () =>
      Number(
        (
          await first(
            "SELECT count(*) FROM notification WHERE person_id = $1 AND kind IN ('mentioned', 'work_commented')",
            [ada],
          )
        ).count,
      ) >= 3,
  );
}

// An earlier run on this Hum may have left some. `add` starts from none.
if (given.inbox !== "before")
  for (const { id, version } of (await call("ada.admin", "GET", at)).webhooks)
    await call("ada.admin", "DELETE", `${at}/${id}?intent=${randomUUID()}`, {
      version,
    });

const chosen =
  given.inbox === "before"
    ? ["inbox"]
    : (given.only?.split(",") ?? Object.keys(journeys));
for (const name of chosen) {
  console.log(`== ${name}`);
  try {
    await journeys[name]();
  } catch (error) {
    check(`${name}: finished`, false, error.stack);
    await current?.shot(`failed-${name}`).catch(() => {});
    await current?.close().catch(() => {});
  }
}
check("no request left this machine", outside.length === 0, outside.join());
check(
  "the pages reported no error",
  problems.length === 0,
  problems.join("; "),
);
await browser.close();
await pool.end();
receiver.closeAllConnections();
receiver.close();
const failed = results.filter(({ ok }) => !ok);
writeFileSync(
  path.join(out, "checks.txt"),
  `${results.map(({ name, ok }) => `${ok ? "PASS" : "FAIL"} ${name}`).join("\n")}\n`,
);
console.log(`${results.length - failed.length} of ${results.length} passed`);
process.exit(failed.length === 0 ? 0 : 1);
