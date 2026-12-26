// Remakes every picture and the recording for #1505's `Describe a rule`, and
// checks what each one shows. See README.md.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { builds, PASSWORD, start } from "./harness.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = path.resolve(process.argv[2] ?? "describe-rule-proof");
const only = process.argv[3]?.split(",");
for (const dir of ["before", "after", "preview", "video"])
  fs.mkdirSync(path.join(out, dir), { recursive: true });

const CLEAN =
  "When a breakdown is created on Line 3, tell Crew B and every Planner.";
const OPEN =
  "When a breakdown is created on Line 9, tell Crew Z, and call Line board.";
const SPARE =
  "When a breakdown is created on Line 3 except on weekends, tell Crew B.";
const HOLD = "When a work order is put on hold, tell Crew B.";
const CLOSES = "When a breakdown is created on Line 3, close the work order.";
const CERRAR = "Cuando hay una avería, cerrar la orden.";
const DOWN =
  "When a breakdown is created on Line 3 with no answer, tell Crew B.";
const MEZZ =
  "Packaging Hall North Mezzanine Shrink Wrapper Infeed Conveyor Transfer Station 14";
const LONG = `When a breakdown is created on ${MEZZ}, tell Crew B and every Planner. `;
const SIZES = {
  wide: [1440, 900],
  mid: [900, 900],
  phone: [390, 844],
  zoom: [720, 450],
};

const report = { checks: [], pictures: [], stubbed: [] };
const check = (name, ok, saw = "") => {
  report.checks.push({ name, ok: !!ok, saw });
  console.log(
    `${ok ? "ok  " : "FAIL"} ${name}${saw === "" ? "" : ` (${saw})`}`,
  );
};

const hum = await start(out, builds(out));
const browser = await chromium.launch();
try {
  const { pool } = hum.db;
  const site = (await pool.query("SELECT id FROM site")).rows[0].id;
  const signIn = async (email) => {
    const context = await browser.newContext();
    const answer = await context.request.post(`${hum.after}/api/auth/sign-in`, {
      data: {
        email,
        password: PASSWORD,
        client: "web",
        device_id: crypto.randomUUID(),
      },
    });
    if (!answer.ok()) throw new Error(await answer.text());
    return { context, state: await context.storageState() };
  };
  const priya = await signIn("priya.nair@example.test");
  const ada = await signIn("ada.admin@example.test");
  const { createRecord, withActor } = await import(
    `file://${process.env.HUM_ROOT ?? path.resolve(import.meta.dirname, "../..")}/packages/db/src/index.ts`
  );
  const me = (
    await pool.query(
      "SELECT person_id FROM login WHERE email = 'priya.nair@example.test'",
    )
  ).rows[0].person_id;
  await withActor(pool, me, (tx) =>
    createRecord(tx, "location", { site_id: site, name: MEZZ }),
  );

  const rules = async () =>
    (
      await pool.query(
        "SELECT id, name, state FROM automation_rule WHERE deleted_at IS NULL ORDER BY created_at",
      )
    ).rows;
  const sent = () =>
    hum.calls().filter((c) => c.feature === "rule_drafts").length;
  const features = async (on) =>
    withActor(pool, me, async (tx) => {
      const { rows } = await tx.client.query(
        "SELECT id FROM site_ai_setting WHERE site_id = $1",
        [site],
      );
      const features = JSON.stringify({ rule_drafts: on });
      if (rows[0])
        await tx.client.query(
          "UPDATE site_ai_setting SET features = $2 WHERE id = $1",
          [rows[0].id, features],
        );
      else
        await createRecord(tx, "site_ai_setting", {
          site_id: site,
          mode: "on",
          features,
        });
    });

  const visit = async ({
    size = "wide",
    theme = "light",
    base = false,
    who = priya,
    video = false,
    reduced = false,
    clock = false,
    settings = "Automation rules",
  } = {}) => {
    const [width, height] = SIZES[size];
    const context = await browser.newContext({
      storageState: who.state,
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: video ? 1 : 2,
      colorScheme: theme,
      reducedMotion: reduced ? "reduce" : "no-preference",
      ...(video
        ? {
            recordVideo: {
              dir: path.join(out, "video"),
              size: { width, height },
            },
          }
        : {}),
    });
    if (clock) await context.clock.install();
    const page = await context.newPage();
    page.on("pageerror", (error) =>
      check(`no page error: ${error.message}`, false),
    );
    page.setDefaultTimeout(8000);
    await page.goto(base ? hum.before : hum.after);
    await page.locator("h1").first().waitFor();
    // Manage opens its first page: the settings list for an Admin, else asset
    // types, whose path leads to it.
    await page
      .getByRole("button", { name: "Manage", exact: true })
      .first()
      .click();
    if (who !== ada) {
      await page.getByRole("heading", { level: 1, name: "Actuator" }).waitFor();
      await page
        .getByRole("button", { name: "Manage", exact: true })
        .last()
        .click();
    }
    await page.getByText(settings, { exact: true }).first().click();
    await page.getByRole("heading", { level: 1, name: settings }).waitFor();
    if (settings === "Automation rules")
      await page.locator("[id$='-add']").waitFor();
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    return page;
  };
  const shot = async (page, dir, name, { full = true } = {}) => {
    // The page scrolls inside the shell, so a tall window shows all of it.
    const size = page.viewportSize();
    await page.waitForTimeout(250);
    if (full) {
      const needs = await page.evaluate(() =>
        Math.max(
          0,
          ...[...document.querySelectorAll("*")].map((el) =>
            /auto|scroll/.test(getComputedStyle(el).overflowY)
              ? el.scrollHeight - el.clientHeight
              : 0,
          ),
        ),
      );
      if (needs)
        await page.setViewportSize({
          width: size.width,
          height: size.height + needs,
        });
      await page.waitForTimeout(150);
    }
    const file = path.join(out, dir, `${name}.png`);
    await page.screenshot({ path: file });
    report.pictures.push(path.relative(out, file));
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    if (wide > 0)
      check(`${dir}/${name} fits its width`, false, `${wide}px over`);
    if (full) await page.setViewportSize(size);
  };
  const box = (page) =>
    page.getByLabel("Say what should happen, in your own words.");
  const button = (page, name) =>
    page.getByRole("button", { name, exact: true });
  const describe = async (page) => {
    await page.getByRole("button", { name: /^Describe a rule/ }).click();
    await box(page).waitFor();
  };
  const said = (page) => page.locator(".automation-said");
  const draftIt = async (page, words) => {
    await box(page).fill(words);
    await button(page, "Draft it").click();
    await button(page, "Draft it").waitFor();
  };
  const foot = (page) =>
    page
      .locator(".settings-foot-note")
      .textContent({ timeout: 1500 })
      .catch(() => null);
  const focused = (page) =>
    page.evaluate(
      () =>
        document.activeElement?.labels?.[0]?.textContent ??
        document.activeElement?.textContent ??
        "",
    );
  const ready = (page) =>
    page
      .locator(".settings-foot button:not([disabled])", {
        hasText: "Confirm draft",
      })
      .waitFor();

  const scenes = {
    /** List and editor on both builds: same server, database, person and size. */
    async lists() {
      const views = [
        ["wide", "light"],
        ["wide", "dark"],
        ["mid", "light"],
        ["phone", "light"],
      ];
      await Promise.all(
        views.flatMap(([size, theme]) =>
          [true, false].map(async (base) => {
            const page = await visit({ size, theme, base });
            const dir = base ? "before" : "after";
            await shot(page, dir, `list-empty-${size}-${theme}`);
            check(
              `${dir} ${size}: Describe a rule ${base ? "absent" : "offered"} on the empty list`,
              (await page
                .getByRole("button", { name: /^Describe a rule/ })
                .count()) === (base ? 0 : 1),
            );
            await button(page, "Add the first rule").click();
            await page
              .getByRole("heading", { level: 1, name: "Add rule" })
              .waitFor();
            await shot(page, dir, `editor-by-hand-${size}-${theme}`);
            await page.context().close();
          }),
        ),
      );
    },
    async drafted() {
      const views = [
        ["wide", "light"],
        ["wide", "dark"],
        ["mid", "light"],
        ["phone", "light"],
        ["phone", "dark"],
        ["zoom", "light"],
      ];
      const before = sent();
      await Promise.all(
        views.map(async ([size, theme]) => {
          const page = await visit({ size, theme });
          await describe(page);
          await shot(page, "preview", `box-${size}-${theme}`);
          await draftIt(page, CLEAN);
          await ready(page);
          await shot(page, "preview", `drafted-${size}-${theme}`);
          await shot(page, "preview", `drafted-window-${size}-${theme}`, {
            full: false,
          });
          if (size === "wide" && theme === "light") {
            check(
              "focus goes to the rule's name after a draft",
              /Rule name|Name/.test(await focused(page)),
              await focused(page),
            );
            check(
              "the name says it was drafted by Hum",
              (await page
                .getByRole("textbox", { name: /drafted by Hum/ })
                .count()) >= 1,
            );
            await page
              .getByRole("textbox", { name: /drafted by Hum/ })
              .first()
              .fill("Line 3 stops, night crew");
            await page
              .getByRole("checkbox", { name: "Supervisor" })
              .click({ force: true });
            await shot(page, "preview", "edited-wide-light");
          }
          await page.context().close();
        }),
      );
      check(
        "one provider call for each press",
        sent() - before === views.length,
        `${sent() - before} calls, ${views.length} presses`,
      );
    },
    async working() {
      const page = await visit();
      await describe(page);
      const before = sent();
      await box(page).fill(CLEAN);
      await box(page).press("Enter");
      await page.waitForTimeout(300);
      check(
        "Enter in the box only adds a line, and sends nothing",
        (await box(page).inputValue()).includes("\n") && sent() === before,
      );
      await box(page).fill(CLEAN);
      await button(page, "Draft it").dblclick();
      const busy = button(page, "Drafting…");
      await busy.waitFor();
      await busy.click({ force: true });
      await page.screenshot({
        path: path.join(out, "preview/drafting-wide-light.png"),
      });
      report.pictures.push("preview/drafting-wide-light.png");
      await ready(page);
      check(
        "three presses in a row send once",
        sent() - before === 1,
        `${sent() - before}`,
      );
      await page.context().close();
      // Leaving while it runs.
      const other = await visit();
      await describe(other);
      await box(other).fill(CLEAN);
      let stopped = false;
      other.on("requestfailed", (r) => {
        if (r.url().endsWith("/draft")) stopped = true;
      });
      await button(other, "Draft it").click();
      await button(other, "Drafting…").waitFor();
      await button(other, "Cancel").click();
      await other.waitForTimeout(250);
      await shot(other, "preview", "leave-with-words-wide-light", {
        full: false,
      });
      await other
        .getByRole("button", { name: /^(Leave|Discard)/ })
        .first()
        .click();
      await other
        .getByRole("heading", { level: 1, name: "Automation rules" })
        .waitFor();
      await other.waitForTimeout(1200);
      check(
        "leaving aborts the call and nothing shows late",
        stopped && (await other.locator(".automation-form").count()) === 0,
      );
      check(
        "focus returns to Describe a rule",
        (await focused(other)).startsWith("Describe a rule"),
        await focused(other),
      );
      await other.context().close();
    },
    async unsettled() {
      await Promise.all(
        [
          ["wide", "light"],
          ["wide", "dark"],
          ["phone", "light"],
        ].map(async ([size, theme]) => {
          const page = await visit({ size, theme });
          await describe(page);
          await draftIt(page, OPEN);
          await shot(page, "preview", `unsettled-${size}-${theme}`);
          check(
            `${size} ${theme}: Confirm waits with its reason`,
            (await button(page, "Confirm draft").isDisabled()) &&
              /Choose a location/.test((await foot(page)) ?? ""),
            await foot(page),
          );
          if (size === "wide" && theme === "light") {
            const place = page.locator("input[role=combobox]").first();
            await place.click();
            await place.pressSequentially("Line 3");
            await page
              .getByRole("option", { name: /Line 3/ })
              .first()
              .click();
            check(
              "then waits for the crew",
              /Choose a crew/.test((await foot(page)) ?? ""),
              await foot(page),
            );
            await page
              .getByRole("checkbox", { name: "Crew A" })
              .click({ force: true });
            await ready(page);
            await shot(page, "preview", "unsettled-cleared-wide-light");
          }
          await page.context().close();
        }),
      );
      await Promise.all(
        [
          ["not-used", SPARE],
          ["any-status", HOLD],
        ].map(async ([name, words]) => {
          const page = await visit();
          await describe(page);
          await draftIt(page, words);
          await shot(page, "preview", `${name}-wide-light`);
          check(
            `${name}: Confirm waits, Reject is offered`,
            (await button(page, "Confirm draft").isDisabled()) &&
              (await button(page, "Reject").isEnabled()),
            await foot(page),
          );
          await page.context().close();
        }),
      );
    },
    async declined() {
      await Promise.all(
        [
          ["declined", CLOSES],
          ["declined-by-provider", CERRAR],
          ["unavailable", DOWN],
        ].map(async ([name, words]) => {
          const page = await visit();
          await describe(page);
          await draftIt(page, words);
          check(
            `${name}: words stay, Save rule stays`,
            (await box(page).inputValue()) === words &&
              (await button(page, "Save rule").count()) === 1,
            await said(page).textContent(),
          );
          await shot(page, "preview", `${name}-wide-light`);
          await page.context().close();
        }),
      );
      const phone = await visit({ size: "phone", theme: "dark" });
      await describe(phone);
      await draftIt(phone, CLOSES);
      await shot(phone, "preview", "declined-phone-dark");
      await phone.context().close();
    },
    /** What AI settings says a rule draft sends, on both builds. */
    async disclosure() {
      const now =
        "Sends the words typed for the rule, the names of any work sub-types, crews, places, and assets at the site that those words match.";
      await Promise.all(
        [true, false].flatMap((base) =>
          [
            ["wide", "light"],
            ["phone", "light"],
          ].map(async ([size, theme]) => {
            const page = await visit({
              size,
              theme,
              base,
              who: ada,
              settings: "AI settings",
            });
            const dir = base ? "before" : "after";
            const line = page.getByText(/^Sends the words typed for the rule/);
            await line.waitFor();
            const text = await line.textContent();
            await line.scrollIntoViewIfNeeded();
            await shot(page, dir, `ai-settings-${size}-${theme}`);
            const cut = await line.evaluate(
              (el) =>
                el.scrollWidth > el.clientWidth + 1 &&
                getComputedStyle(el).overflowX !== "visible",
            );
            check(
              `${dir} ${size}: AI settings names what a rule draft sends, in full`,
              !cut && (text === now) === !base,
              text,
            );
            await page
              .getByText("Rule drafts", { exact: true })
              .first()
              .click();
            await page
              .getByRole("heading", { level: 1, name: "Rule drafts" })
              .waitFor();
            await shot(page, dir, `ai-rule-drafts-${size}-${theme}`);
            await page.context().close();
          }),
        ),
      );
      const page = await visit();
      await describe(page);
      check(
        "the box says the same",
        (await page.locator(".automation-describe").innerText()).includes(now),
      );
      await page.context().close();
    },
    async byhand() {
      const page = await visit();
      await describe(page);
      await draftIt(page, DOWN);
      const before = sent();
      const count = (await rules()).length;
      await page
        .getByRole("textbox", { name: "Rule name" })
        .fill("Built by hand");
      await page.getByRole("combobox", { name: "Event" }).click();
      await page.getByRole("option", { name: "Work order created" }).click();
      await button(page, "Add action").click();
      await page
        .getByRole("checkbox", { name: "Crew A" })
        .click({ force: true });
      await shot(page, "preview", "unavailable-built-by-hand-wide-light");
      await button(page, "Save rule").click();
      await button(page, "Switch on").waitFor();
      await shot(page, "preview", "unavailable-saved-by-hand-wide-light");
      const made = (await rules()).at(-1);
      check(
        "unavailable, then built and saved by hand: one rule, off, no provider call",
        (await rules()).length === count + 1 &&
          made.name === "Built by hand" &&
          made.state === "new" &&
          sent() === before &&
          (await box(page).count()) === 0,
        JSON.stringify(made),
      );
      await page.context().close();
    },
    /** A preview older than Hum takes with a draft, by the page's own clock. */
    async oldpreview() {
      const page = await visit({ clock: true });
      const asked = [];
      page.on("request", (r) => {
        const [, end] =
          /automation-rules\/(preview|draft\/decision)$/.exec(r.url()) ?? [];
        if (end) asked.push(end);
      });
      await describe(page);
      await draftIt(page, CLEAN);
      await ready(page);
      const count = (await rules()).length;
      check(
        "the draft's own preview is used, not asked for again",
        asked.length === 0,
      );
      await page.clock.fastForward("59:00");
      check(
        "59 minutes on, Confirm is still offered",
        await button(page, "Confirm draft").isEnabled(),
      );
      await page.clock.fastForward("02:00");
      await button(page, "Confirm draft").click();
      await page.locator(".settings-foot-note.is-error").waitFor();
      await ready(page);
      await shot(page, "preview", "old-preview-wide-light");
      check(
        "61 minutes on, Confirm asks for a new preview and saves nothing",
        asked.join() === "preview" &&
          (await rules()).length === count &&
          /out of date/.test(await foot(page)),
        await foot(page),
      );
      await button(page, "Confirm draft").click();
      await button(page, "Switch on").waitFor();
      check(
        "then it confirms, once",
        asked.filter((a) => a === "draft/decision").length === 1 &&
          (await rules()).length === count + 1,
      );
      await page.context().close();
    },
    /** STUBBED: the page never offers a Confirm that Hum would refuse this way. */
    async stillopen() {
      const page = await visit();
      await describe(page);
      await draftIt(page, CLEAN);
      await ready(page);
      const count = (await rules()).length;
      const answer = {
        error: "draft_unsettled",
        open: [
          {
            field: "actions",
            kind: "crew",
            said: "the night crew",
            reason: "not_found",
          },
        ],
      };
      await page.route(
        "**/draft/decision",
        (route) => route.fulfill({ status: 409, json: answer }),
        { times: 1 },
      );
      report.stubbed.push({
        picture: "preview/still-open-STUBBED-wide-light.png",
        request: "POST …/automation-rules/draft/decision",
        status: 409,
        answer,
      });
      await button(page, "Confirm draft").click();
      await page.locator(".settings-foot-note.is-error").waitFor();
      await shot(page, "preview", "still-open-STUBBED-wide-light");
      check(
        "[stubbed answer] what Hum says is open is shown, and Confirm waits",
        (await page
          .getByText("Hum found no match for “the night crew”. Choose a crew.")
          .count()) >= 1 &&
          (await button(page, "Confirm draft").isDisabled()) &&
          (await button(page, "Reject").isEnabled()) &&
          (await rules()).length === count,
        await foot(page),
      );
      await page
        .getByRole("checkbox", { name: "Crew A" })
        .click({ force: true });
      await ready(page);
      check(
        "[stubbed answer] choosing a crew clears it",
        (await page.getByText("the night crew").count()) === 0,
      );
      await button(page, "Confirm draft").click();
      await button(page, "Switch on").waitFor();
      check(
        "and the real server then saves it, off",
        (await rules()).length === count + 1 &&
          (await rules()).at(-1).state === "new",
      );
      await page.context().close();
    },
    async long() {
      await Promise.all(
        ["wide", "phone"].map(async (size) => {
          const page = await visit({ size });
          await describe(page);
          await draftIt(page, LONG);
          await ready(page);
          await page
            .getByRole("textbox", { name: /drafted by Hum/ })
            .first()
            .fill(
              `${MEZZ} breakdowns that the night crew and every planner hear about`,
            );
          await shot(page, "preview", `long-${size}-light`);
          if (size === "phone") {
            await button(page, "Reject").click();
            await box(page).fill("a".repeat(1001));
            await shot(page, "preview", "too-long-phone-light");
            check(
              "over the limit nothing can be sent",
              await button(page, "Draft it").isDisabled(),
            );
          }
          await page.context().close();
        }),
      );
    },
    async replace() {
      const page = await visit();
      await describe(page);
      await page
        .getByRole("textbox", { name: /^(Rule name|Name)/ })
        .fill("My own rule");
      await box(page).fill(CLEAN);
      const before = sent();
      await button(page, "Draft it").click();
      await page.getByRole("dialog").waitFor();
      await shot(page, "preview", "replace-wide-light", { full: false });
      await button(page, "Keep my fields").click();
      check(
        "Keep my fields sends nothing",
        sent() === before &&
          (await page
            .getByRole("textbox", { name: /^(Rule name|Name)/ })
            .inputValue()) === "My own rule",
      );
      check(
        "and focus is back on Draft it",
        (await focused(page)) === "Draft it",
        await focused(page),
      );
      await button(page, "Draft it").click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Draft it" })
        .click();
      await ready(page);
      check("Draft it then sends once", sent() - before === 1);
      await page.context().close();
    },
    async offline() {
      const page = await visit();
      await describe(page);
      await draftIt(page, CLEAN);
      await ready(page);
      await page.context().setOffline(true);
      await page.waitForTimeout(400);
      await shot(page, "preview", "offline-wide-light");
      check(
        "offline: Confirm, Reject and Draft it wait",
        (await button(page, "Confirm draft").isDisabled()) &&
          (await button(page, "Reject").isDisabled()) &&
          (await button(page, "Draft it").isDisabled()),
        await foot(page),
      );
      await page.context().setOffline(false);
      await ready(page);
      // Reject whose request never arrives.
      await page.route("**/draft/decision", (r) => r.abort());
      await button(page, "Reject").click();
      await page.locator(".settings-foot-note.is-error").waitFor();
      await shot(page, "preview", "reject-unsent-wide-light");
      check(
        "a lost reject keeps the fields and focus",
        (await focused(page)) === "Reject" &&
          (await page.locator(".automation-condition").count()) === 2,
        await foot(page),
      );
      await page.unroute("**/draft/decision");
      await button(page, "Reject").click();
      await page.waitForFunction(
        () => document.activeElement?.tagName === "TEXTAREA",
      );
      await shot(page, "preview", "rejected-wide-light");
      check(
        "Reject empties the fields and keeps the words",
        (await box(page).inputValue()) === CLEAN &&
          (await page.locator(".automation-condition").count()) === 0,
      );
      check(
        "nothing was saved",
        (await rules()).every((r) => !r.name.startsWith("Line 3 b")),
      );
      await page.context().close();
    },
    /** A decision whose answer is lost, a stale preview, and a draft Hum no longer knows. */
    async retry() {
      const count = (await rules()).length;
      const page = await visit();
      await describe(page);
      await draftIt(page, CLEAN);
      await ready(page);
      const bodies = [];
      let previews = 0;
      page.on("request", (r) => {
        if (r.url().endsWith("/automation-rules/preview")) previews += 1;
      });
      let step = "stale";
      await page.route("**/draft/decision", async (route) => {
        const body = route.request().postDataJSON();
        bodies.push(body);
        if (step === "stale")
          return route.continue({
            postData: { ...body, preview_key: "not-this-one" },
          });
        if (step === "lose") {
          await route.fetch();
          return route.abort();
        }
        return route.continue();
      });
      await button(page, "Confirm draft").click();
      await page.locator(".settings-foot-note.is-error").waitFor();
      await ready(page);
      await shot(page, "preview", "stale-preview-wide-light", { full: false });
      check(
        "a stale preview is refused, saves nothing and is asked for again",
        (await rules()).length === count &&
          previews === 1 &&
          /out of date/.test(await foot(page)),
        await foot(page),
      );
      step = "lose";
      const before = sent();
      await button(page, "Confirm draft").click();
      await page
        .locator(".settings-foot-note", { hasText: "No answer" })
        .waitFor();
      await shot(page, "preview", "confirm-unsent-wide-light");
      check(
        "the rule was made though its answer was lost",
        (await rules()).length === count + 1,
      );
      step = "through";
      await button(page, "Confirm draft").click();
      await button(page, "Switch on").waitFor();
      check(
        "the retry sent the same body",
        JSON.stringify(bodies.at(-1)) === JSON.stringify(bodies.at(-2)),
      );
      check(
        "and there is exactly one rule, off",
        (await rules()).length === count + 1,
        JSON.stringify((await rules()).at(-1).state),
      );
      check("no decision or preview called the provider", sent() === before);
      await page.context().close();

      const dead = await visit();
      await describe(dead);
      await draftIt(dead, CLEAN);
      await ready(dead);
      await dead.route("**/draft/decision", (route) => {
        const body = route.request().postDataJSON();
        return route.continue({
          postData: { ...body, proof: `${body.proof.slice(0, -6)}AAAAAA` },
        });
      });
      await button(dead, "Confirm draft").click();
      await dead.locator(".settings-foot-note.is-error").waitFor();
      await shot(dead, "preview", "draft-not-known-wide-light");
      check(
        "an unknown draft keeps the words and fields, and can be drafted again",
        (await button(dead, "Draft it").isEnabled()) &&
          (await dead.locator(".automation-condition").count()) === 2,
        await foot(dead),
      );
      await button(dead, "Reject").click();
      check(
        "and Reject still empties it",
        (await dead.locator(".automation-condition").count()) === 0,
      );
      await dead.context().close();
    },
    /** The recording: confirm, reject, Back, a lost answer and recovery. */
    async video() {
      const page = await visit({ video: true });
      const pause = (ms = 900) => page.waitForTimeout(ms);
      await pause();
      await describe(page);
      await box(page).pressSequentially(CLEAN, { delay: 18 });
      await pause(400);
      await button(page, "Draft it").click();
      await ready(page);
      await pause(1500);
      await button(page, "Reject").click();
      await pause(1500);
      await button(page, "Draft it").click();
      await ready(page);
      await page
        .getByRole("textbox", { name: /drafted by Hum/ })
        .first()
        .fill("Line 3 stops");
      await pause(1200);
      // Hum's settings pages add nothing to the browser's history, so Back leaves
      // Hum, and the browser itself asks first.
      let asked = "";
      page.once("dialog", (dialog) => {
        asked = dialog.type();
        void dialog.dismiss();
      });
      await page.goBack({ timeout: 2500 }).catch(() => {});
      await pause(500);
      check(
        "Back asks before losing an undecided draft, and staying keeps it",
        asked === "beforeunload" &&
          (await button(page, "Confirm draft").count()) === 1,
        asked,
      );
      await page
        .getByRole("button", { name: "Automation rules", exact: true })
        .last()
        .click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await pause(900);
      await shot(page, "preview", "leave-with-draft-wide-light", {
        full: false,
      });
      check(
        "so does the way back to the list",
        /aren’t saved/.test(await dialog.innerText()),
        (await dialog.innerText()).replaceAll("\n", " · "),
      );
      await dialog
        .getByRole("button", { name: /Stay|Keep/ })
        .first()
        .click();
      await pause(600);
      let lose = true;
      await page.route("**/draft/decision", async (route) => {
        if (!lose) return route.continue();
        lose = false;
        await route.fetch();
        return route.abort();
      });
      await button(page, "Confirm draft").click();
      await page
        .locator(".settings-foot-note", { hasText: "No answer" })
        .waitFor();
      await pause(1600);
      await button(page, "Confirm draft").click();
      await page
        .getByRole("heading", { level: 1, name: "Line 3 stops" })
        .waitFor();
      check(
        "focus goes to the saved rule's heading",
        (await focused(page)) === "Line 3 stops",
        await focused(page),
      );
      check(
        "the box and every AI mark are gone",
        (await box(page).count()) === 0 &&
          (await page.locator(".is-ai").count()) === 0,
      );
      const on = page.locator(".settings-foot button:not([disabled])", {
        hasText: "Switch on",
      });
      await on.waitFor();
      await pause(400);
      await shot(page, "preview", "saved-off-wide-light");
      const off = (await rules()).find((r) => r.name === "Line 3 stops");
      check(
        "saved off",
        off && !/"?on"?$/.test(off.state),
        JSON.stringify(off?.state),
      );
      await on.click();
      await page
        .getByRole("heading", { level: 1, name: "Automation rules" })
        .waitFor();
      await pause(1500);
      await shot(page, "after", "list-with-rules-wide-light");
      check(
        "exactly one Line 3 stops, on",
        (await rules()).filter((r) => r.name === "Line 3 stops").length === 1,
        JSON.stringify(
          (await rules()).find((r) => r.name === "Line 3 stops").state,
        ),
      );
      const video = page.video();
      await page.context().close();
      await video.saveAs(path.join(out, "video/describe-a-rule.webm"));
      const before = await visit({ base: true });
      await shot(before, "before", "list-with-rules-wide-light");
      await before.context().close();
      const phone = await visit({ size: "phone" });
      await shot(phone, "after", "list-with-rules-phone-light");
      await phone.context().close();
      const phoneWas = await visit({ size: "phone", base: true });
      await shot(phoneWas, "before", "list-with-rules-phone-light");
      await phoneWas.context().close();
    },
    /** With the keyboard alone, and what a screen reader is given. */
    async keyboard() {
      const page = await visit({ reduced: true });
      const tabTo = async (name) => {
        for (let i = 0; i < 80; i += 1) {
          if ((await focused(page)).startsWith(name)) return true;
          await page.keyboard.press("Tab");
        }
        return false;
      };
      check("Tab reaches Describe a rule", await tabTo("Describe a rule"));
      await page.keyboard.press("Enter");
      await box(page).waitFor();
      check("Tab reaches the box", await tabTo("Say what should happen"));
      await page.keyboard.type(OPEN);
      await tabTo("Draft it");
      await page.keyboard.press("Enter");
      await button(page, "Confirm draft").waitFor();
      fs.writeFileSync(
        path.join(out, "accessible-tree.txt"),
        await page.locator(".automation-form").ariaSnapshot(),
      );
      const field = page.locator("input[role=combobox]").first();
      check(
        "the empty place says what to do",
        /Choose a location/.test(
          await field.evaluate((el) =>
            (el.getAttribute("aria-describedby") ?? "")
              .split(" ")
              .map((id) => document.getElementById(id)?.textContent)
              .join(" "),
          ),
        ),
      );
      check(
        "the result is a polite status",
        (await said(page).getAttribute("role")) === "status",
        await said(page).textContent(),
      );
      check("Tab reaches Reject", await tabTo("Reject"));
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        () => document.activeElement?.tagName === "TEXTAREA",
      );
      check(
        "Reject by keyboard goes back to the words",
        (await box(page).inputValue()) === OPEN,
      );
      await page.context().close();
    },
    /** AI off while the page is open, then absent, then a lost role. */
    async access() {
      const page = await visit();
      await describe(page);
      await features(false);
      const before = sent();
      await draftIt(page, CLEAN);
      await shot(page, "preview", "ai-off-while-open-wide-light");
      check(
        "AI switched off: said, nothing sent, by hand still works",
        sent() === before && (await button(page, "Save rule").count()) === 1,
        await said(page).textContent(),
      );
      await page.context().close();
      const absent = await visit();
      check(
        "Describe a rule is absent with AI off",
        (await absent
          .getByRole("button", { name: /^Describe a rule/ })
          .count()) === 0,
      );
      await shot(absent, "after", "list-ai-off-wide-light");
      await absent.context().close();
      await features(true);
      const role = await visit();
      await describe(role);
      await draftIt(role, CLEAN);
      await ready(role);
      const { id, roles } = (
        await pool.query(
          "SELECT id, roles FROM site_member WHERE person_id = $1",
          [me],
        )
      ).rows[0];
      await withActor(pool, me, (tx) =>
        tx.client.query(
          "UPDATE site_member SET roles = '{Technician}' WHERE id = $1",
          [id],
        ),
      );
      const had = (await rules()).length;
      await button(role, "Confirm draft").click();
      await role.locator(".automation-form").waitFor({ state: "detached" });
      await shot(role, "preview", "role-lost-wide-light");
      check(
        "a lost role closes the editor and saves nothing",
        (await rules()).length === had &&
          (await role
            .getByRole("button", { name: /^(Describe a rule|Add rule)/ })
            .count()) === 0,
      );
      await role.context().close();
      await withActor(pool, me, (tx) =>
        tx.client.query("UPDATE site_member SET roles = $2 WHERE id = $1", [
          id,
          roles,
        ]),
      );
    },
  };
  const together = async (names) =>
    Promise.all(
      names
        .filter((n) => !only || only.includes(n))
        .map((n) =>
          scenes[n]().catch((error) =>
            check(`${n} ran to its end`, false, error.message.slice(0, 700)),
          ),
        ),
    );
  // Only scenes that save nothing and count no calls of their own run together.
  await together(["lists"]);
  await together(["drafted"]);
  await together(["unsettled", "declined", "long"]);
  await together(["disclosure"]);
  for (const name of [
    "working",
    "replace",
    "offline",
    "retry",
    "video",
    "byhand",
    "oldpreview",
    "stillopen",
    "keyboard",
    "access",
  ])
    await together([name]);
  report.provider_calls = hum.calls();
  fs.writeFileSync(
    path.join(out, "report.json"),
    JSON.stringify(report, null, 2),
  );
  const failed = report.checks.filter((c) => !c.ok);
  console.log(
    `${report.pictures.length} pictures, ${report.checks.length - failed.length} checks passed, ${failed.length} failed, ${sent()} provider calls`,
  );
  process.exitCode = failed.length ? 1 : 0;
} finally {
  await browser.close();
  await hum.stop();
}
