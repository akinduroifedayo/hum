// Ife's two decisions for `Describe a rule` (#1505), driven: one draft at a
// time, and missing choices that are neutral, beside a preview that is never old.
import fs from "node:fs";
import path from "node:path";

const DECISION = "**/automation-rules/draft/decision";
const PREVIEW = "**/automation-rules/preview";

/** The words on screen in one part of the page, as laid out. */
export const shown = async (part) => (await part.allInnerTexts()).join("\n");

export function decisions(ctx) {
  const { pool, out, report, check, rules, sent, visit, shot, box } = ctx;
  const { button, describe, draftIt, foot, focused, ready, said } = ctx;
  const { hum, chromium, priya, asked, driven, CLEAN, OPEN } = ctx;

  const kept = async () =>
    (
      await pool.query(
        "SELECT decision, edited, rule_id FROM automation_rule_draft_decision ORDER BY created_at, id",
      )
    ).rows;
  const panel = (page) => page.locator(".automation-preview");
  const errorIn = (page) => page.locator(".settings-foot-note.is-error");
  const name = (page) => page.getByRole("textbox", { name: /^Rule name/ });
  const tick = (page, who) =>
    page.getByRole("checkbox", { name: who }).click({ force: true });
  /** Everything a person could lose. */
  const held = async (page) =>
    JSON.stringify({
      words: await box(page).inputValue(),
      name: await name(page).inputValue(),
      conditions: await page.locator(".automation-condition").count(),
      told: await page.locator(".automation-tell input:checked").count(),
      marks: await page.locator(".automation-form .is-ai").count(),
      preview: await shown(panel(page)),
    });
  const clean = async (options) => {
    const page = await visit(options);
    await describe(page);
    await draftIt(page, CLEAN);
    await ready(page);
    return page;
  };
  /** Counts what a page asks Hum for. */
  const counted = (page) => {
    const seen = { preview: 0, decision: 0 };
    page.on("request", (r) => {
      if (r.url().endsWith("/automation-rules/preview")) seen.preview += 1;
      if (r.url().endsWith("/draft/decision")) seen.decision += 1;
    });
    return seen;
  };
  const stub = (picture, request, status, answer) =>
    report.stubbed.push({ picture, request, status, answer });
  /** The same steps on the web as it was and as it is, for a Before and an After. */
  const pair = async (picture, views, act) => {
    for (const [size, theme] of views)
      await Promise.all(
        [
          ["was", "before"],
          [driven, "after"],
        ].map(async ([web, dir]) => {
          const page = await visit({ size, theme, web });
          await describe(page);
          await act(page);
          await shot(page, dir, `${picture}-${size}-${theme}`);
          await page.context().close();
        }),
      );
  };
  const SOME = [
    ["wide", "light"],
    ["phone", "dark"],
  ];

  /** Ways a decision doesn't get through. `lost` arrives, and only its answer is dropped. */
  const troubles = {
    "no connection as it is sent": async (page) =>
      page.route(
        DECISION,
        async (route) => {
          await page.context().setOffline(true);
          await route.abort("internetdisconnected");
        },
        { times: 1 },
      ),
    "an answer that is lost": (page) =>
      page.route(
        DECISION,
        async (route) => {
          await route.fetch();
          await route.abort();
        },
        { times: 1 },
      ),
    "a 503": async (page) => {
      stub("none", "POST …/automation-rules/draft/decision", 503, null);
      await page.route(DECISION, (route) => route.fulfill({ status: 503 }), {
        times: 1,
      });
    },
  };

  const decideThrough = async (press, trouble) => {
    const calls = sent();
    const rows = (await kept()).length;
    const made = (await rules()).length;
    const lost = trouble === "an answer that is lost";
    const page = await clean();
    await name(page).fill(`${press} after ${trouble}`);
    await tick(page, "Supervisor");
    const was = await held(page);
    await troubles[trouble](page);
    await button(page, press).focus();
    await page.keyboard.press("Enter");
    await errorIn(page).waitFor();
    const why = await foot(page);
    const at = await focused(page);
    check(
      `${press}, ${trouble}: the draft, edits, words, preview and marks stay`,
      (await held(page)) === was,
      why,
    );
    check(`${press}, ${trouble}: focus stays on the button`, at === press, at);
    check(
      `${press}, ${trouble}: ${lost ? "Hum has one decision" : "Hum has none"}`,
      (await kept()).length === rows + (lost ? 1 : 0),
    );
    if (trouble.startsWith("no connection")) {
      const waits = await button(page, press).isDisabled();
      await button(page, press).click({ force: true });
      check(
        `${press} waits with no connection`,
        waits && (await held(page)) === was,
      );
      await page.context().setOffline(false);
    }
    await page
      .locator(".settings-foot button:not([aria-disabled])", { hasText: press })
      .click();
    if (press === "Reject")
      await page.waitForFunction(
        () => document.activeElement?.tagName === "TEXTAREA",
      );
    else await button(page, "Switch on").waitFor();
    const all = await kept();
    const last = all.at(-1);
    check(
      `${press}, ${trouble}: the retry works, with one decision in all`,
      all.length === rows + 1 &&
        last.decision === (press === "Reject" ? "rejected" : "edited") &&
        (await rules()).length === made + (press === "Reject" ? 0 : 1),
      JSON.stringify(last),
    );
    if (press === "Reject")
      check(
        `Reject, ${trouble}: then the words stay and the fields are empty`,
        (await box(page).inputValue()) === CLEAN &&
          (await name(page).inputValue()) === "" &&
          (await page.locator(".automation-condition").count()) === 0,
        await said(page).textContent(),
      );
    check(
      `${press}, ${trouble}: one provider call, for the draft`,
      sent() - calls === 1,
    );
    await page.context().close();
  };
  const offlineFirst = async (press) => {
    const page = await clean();
    const seen = counted(page);
    await name(page).fill("Kept offline");
    const was = await held(page);
    await button(page, press).focus();
    await page.context().setOffline(true);
    await page.waitForTimeout(300);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    const reason = await button(page, press).evaluate(
      (el) =>
        document.getElementById(el.getAttribute("aria-describedby"))
          ?.textContent,
    );
    check(
      `${press} pressed offline sends nothing, keeps all, holds focus and says why`,
      (await held(page)) === was &&
        seen.decision === 0 &&
        (await focused(page)) === press &&
        /connection/i.test(reason ?? ""),
      reason,
    );
    await page.context().setOffline(false);
    await page.context().close();
  };

  return {
    async rejects() {
      await offlineFirst("Reject");
      for (const trouble of Object.keys(troubles))
        await decideThrough("Reject", trouble);
    },
    async confirms() {
      await offlineFirst("Confirm draft");
      for (const trouble of Object.keys(troubles))
        await decideThrough("Confirm draft", trouble);
    },
    /** Back and the page's path, stay and leave. Leaving is no decision. */
    async leaves() {
      const rows = (await kept()).length;
      const made = (await rules()).length;
      const calls = sent();
      const page = await clean();
      const seen = counted(page);
      await name(page).fill("Never decided");
      const was = await held(page);
      const path_ = () =>
        page
          .getByRole("button", { name: "Automation rules", exact: true })
          .last()
          .click();
      await path_();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: /Stay|Keep/ }).click();
      check(
        "path, stay: the draft is all there",
        (await held(page)) === was,
        await focused(page),
      );
      const back = async (go) => {
        const asks = page.waitForEvent("dialog");
        const going = page.goBack({ timeout: 2500 }).catch(() => {});
        const asks_ = await asks;
        const type = asks_.type();
        await (go ? asks_.accept() : asks_.dismiss());
        await going;
        return type;
      };
      check(
        "Back, stay: the browser asks, and the draft is all there",
        (await back(false)) === "beforeunload" && (await held(page)) === was,
      );
      await path_();
      await shot(page, "preview", "leave-with-draft-path-wide-light", {
        full: false,
      });
      await dialog
        .getByRole("button", { name: /^(Leave|Discard)/ })
        .first()
        .click();
      await page
        .getByRole("heading", { level: 1, name: "Automation rules" })
        .waitFor();
      await page.waitForTimeout(400);
      check(
        "path, leave: focus is on Describe a rule",
        /^Describe a rule/.test(await focused(page)),
        await focused(page),
      );
      await describe(page);
      await draftIt(page, CLEAN);
      await ready(page);
      check(
        "Back, leave: the browser asks, then goes",
        (await back(true)) === "beforeunload" &&
          (await page.locator(".automation-form").count()) === 0,
        page.url(),
      );
      await page.waitForTimeout(500);
      check(
        "leaving twice sent no decision and stored none, and no rule",
        seen.decision === 0 &&
          (await kept()).length === rows &&
          (await rules()).length === made,
        `${(await kept()).length - rows} rows`,
      );
      check("two drafts, two provider calls", sent() - calls === 2);
      await page.context().close();
    },
    /** Open, ready, open again, ready again. */
    async choosing() {
      const calls = sent();
      const page = await visit();
      const seen = counted(page);
      await describe(page);
      await draftIt(page, OPEN);
      const place = page.locator("input[role=combobox]").first();
      await place.click();
      await place.pressSequentially("Line 3");
      await page
        .getByRole("option", { name: /Line 3/ })
        .first()
        .click();
      const waiting = await shown(panel(page));
      check(
        "with a crew missing, the panel says so and nothing ran",
        /Waiting for you/.test(waiting) &&
          /Choose a crew\./.test(waiting) &&
          !/Choose a location/.test(waiting) &&
          seen.preview === 0,
        waiting.replaceAll("\n", " · "),
      );
      await shot(page, "preview", "one-choice-left-wide-light");
      await tick(page, "Crew A");
      await ready(page);
      check(
        "the last choice runs it once, and Confirm is ready",
        seen.preview === 1 && /Would/.test(await shown(panel(page))),
        `${seen.preview} previews`,
      );
      await tick(page, "Crew A");
      await page.waitForTimeout(200);
      check(
        "open again: no old answer, and Confirm waits",
        /Choose a crew/.test(await shown(panel(page))) &&
          !/Would/.test(await shown(panel(page))) &&
          (await button(page, "Confirm draft").isDisabled()) &&
          seen.preview === 1,
      );
      await tick(page, "Crew B");
      await ready(page);
      check("ready again after one more run", seen.preview === 2);
      check("one provider call in all of it", sent() - calls === 1);
      await button(page, "Reject").click();
      await page.waitForFunction(
        () => document.activeElement?.tagName === "TEXTAREA",
      );
      await page.context().close();
    },
    /** A preview that can't be worked out, and one that waits: not the same. */
    async failing() {
      stub("before|after/preview-failed-*", "POST …/preview", 503, null);
      const fail = async (page) => {
        await draftIt(page, CLEAN);
        await ready(page);
        await page.route(PREVIEW, (route) => route.fulfill({ status: 503 }));
        await page
          .getByRole("button", { name: /^Remove .*work type/i })
          .first()
          .click();
        await button(page, "Try again").waitFor();
      };
      await pair("preview-failed", SOME, fail);
      const page = await visit();
      await describe(page);
      const calls = sent();
      await fail(page);
      const seen = counted(page);
      const text = await shown(panel(page));
      check(
        "a failure says so, with Try again and no old answer",
        /Couldn’t work this out/.test(text) && !/Would/.test(text),
        text.replaceAll("\n", " · "),
      );
      check(
        "and Confirm waits for it",
        await button(page, "Confirm draft").isDisabled(),
        await foot(page),
      );
      await tick(page, "Crew B");
      await tick(page, "Planner");
      await page.waitForTimeout(200);
      const waits = await shown(panel(page));
      check(
        "with nobody to tell it waits for the person, not for a failure",
        /Waiting for you/.test(waits) &&
          /Choose who to tell/.test(waits) &&
          !/Couldn’t|Try again/.test(waits),
        waits.replaceAll("\n", " · "),
      );
      await tick(page, "Crew A");
      await button(page, "Try again").waitFor();
      check("chosen again, it ran by itself and failed", seen.preview === 1);
      await page.unroute(PREVIEW);
      await button(page, "Try again").focus();
      await page.keyboard.press("Enter");
      await ready(page);
      check(
        "Try again brings the answer, and focus is in the panel",
        /Would/.test(await shown(panel(page))) &&
          (await page.evaluate(() =>
            document.activeElement?.classList.contains("automation-preview"),
          )),
      );
      check("one provider call", sent() - calls === 1);
      await page.context().close();
    },
    /** While typing, on its way, offline after an edit, and a late answer. */
    async stale() {
      await pair("offline-after-edit", SOME, async (page) => {
        await draftIt(page, CLEAN);
        await ready(page);
        await page.context().setOffline(true);
        await page
          .getByRole("button", { name: /^Remove .*work type/i })
          .first()
          .click();
        await page.waitForTimeout(300);
      });
      const page = await clean();
      const old = async () => /Would/.test(await shown(panel(page)));
      await button(page, "Add condition").click();
      await page.keyboard.press("Enter");
      await page.getByRole("option", { name: "Words in the title" }).click();
      const words = page.getByRole("textbox", { name: "Words in the title" });
      await words.pressSequentially("bearing");
      check(
        "while words are typed: the reason, no old answer",
        !(await old()) &&
          /leave the field/.test(await shown(panel(page))) &&
          (await button(page, "Confirm draft").isDisabled()),
        (await shown(panel(page))).replaceAll("\n", " · "),
      );
      await shot(page, "preview", "typing-wide-light");
      // The first answer is held back until the second is on screen.
      const bodies = [];
      const go = [];
      await page.route(PREVIEW, async (route) => {
        bodies.push(route.request().postDataJSON().conditions.length);
        await new Promise((done) => go.push(done));
        await route.continue().catch(() => {});
      });
      await page.keyboard.press("Tab");
      await page.getByText("Working it out…").waitFor();
      check("while it is worked out: no old answer", !(await old()));
      await shot(page, "preview", "working-it-out-wide-light");
      await page
        .getByRole("button", { name: /^Remove .*work type/i })
        .first()
        .click();
      await page.waitForTimeout(300);
      go[0]?.();
      await page.waitForTimeout(600);
      check(
        "a late answer for the older rule is never shown",
        !(await old()) && bodies.join() === "3,2",
        bodies.join(),
      );
      go[1]?.();
      await ready(page);
      check("the answer for the rule on screen is", await old());
      await page.context().setOffline(true);
      await page.waitForTimeout(300);
      check(
        "offline with nothing changed: the answer is still this rule's",
        await old(),
      );
      await page.context().setOffline(false);
      await page.unroute(PREVIEW);
      // Hum itself refuses the preview's key.
      let refuse = true;
      let again;
      await page.route(DECISION, (route) => {
        const body = route.request().postDataJSON();
        const send = refuse ? { ...body, preview_key: "not-this-one" } : body;
        refuse = false;
        return route.continue({ postData: send });
      });
      await page.route(PREVIEW, async (route) => {
        await new Promise((done) => {
          again = done;
        });
        await route.continue();
      });
      await ready(page);
      await button(page, "Confirm draft").click();
      await errorIn(page).waitFor();
      check(
        "after preview_needed: no old answer",
        !(await old()),
        await foot(page),
      );
      again?.();
      await ready(page);
      await page.context().close();
    },
    /** A draft Hum no longer knows: only an online Reject ends it. */
    async unknown() {
      const forget = (page) =>
        page.route(DECISION, (route) => {
          const body = route.request().postDataJSON();
          return route.continue({
            postData: { ...body, proof: `${body.proof.slice(0, -6)}AAAAAA` },
          });
        });
      const lose = async (page) => {
        await draftIt(page, CLEAN);
        await ready(page);
        await name(page).fill("Mine now");
        await forget(page);
        await button(page, "Confirm draft").click();
        await errorIn(page).waitFor();
      };
      await pair("draft-not-known", [...SOME, ["mid", "light"]], lose);
      const calls = sent();
      const rows = (await kept()).length;
      const page = await visit();
      await describe(page);
      await lose(page);
      const seen = counted(page);
      const was = await held(page);
      check(
        "unknown draft: Draft it and Confirm wait, Reject doesn't",
        (await button(page, "Draft it").isDisabled()) &&
          (await button(page, "Confirm draft").isDisabled()) &&
          (await button(page, "Reject").isEnabled()),
        await foot(page),
      );
      await page.context().setOffline(true);
      await page.waitForTimeout(300);
      await button(page, "Reject").focus();
      await page.keyboard.press("Enter");
      await page.waitForTimeout(200);
      check(
        "offline, Reject sends nothing and empties nothing",
        seen.decision === 0 && (await held(page)) === was,
      );
      await page.context().setOffline(false);
      const list = "**/automation-rules";
      stub("preview/list-unread-wide-light.png", "GET …/rules", 503, null);
      await page.route(list, (route) => route.fulfill({ status: 503 }));
      await page
        .locator(".settings-foot button:not([aria-disabled])", {
          hasText: "Reject",
        })
        .click();
      await page.getByText("Couldn’t read the list").waitFor();
      await shot(page, "preview", "list-unread-wide-light");
      check(
        "with the list unread, everything stays",
        (await held(page)) === was,
        await foot(page),
      );
      await page.unroute(list);
      await button(page, "Reject").click();
      await page.waitForFunction(
        () => document.activeElement?.tagName === "TEXTAREA",
      );
      await shot(page, "preview", "nothing-left-to-reject-wide-light");
      check(
        "then Reject ends it: words kept, fields empty, nothing stored",
        (await box(page).inputValue()) === CLEAN &&
          (await name(page).inputValue()) === "" &&
          (await kept()).length === rows,
        await said(page).textContent(),
      );
      await page.unroute(DECISION);
      await button(page, "Draft it").click();
      await ready(page);
      check("and the same words draft again", sent() - calls === 2);
      await button(page, "Reject").click();
      await page.waitForFunction(
        () => document.activeElement?.tagName === "TEXTAREA",
      );
      await page.context().close();
    },
    /** Nothing open looks like a problem; what doesn't fit does. */
    async warnings() {
      const page = await visit();
      await describe(page);
      await draftIt(page, OPEN);
      const loud = () =>
        page.evaluate(() => {
          const probe = document.createElement("i");
          document.body.append(probe);
          const colour = (token) => {
            probe.style.color = `var(${token})`;
            return getComputedStyle(probe).color;
          };
          const bad = [
            colour("--signal-amber-text"),
            colour("--signal-redline-text"),
          ];
          probe.remove();
          return [
            ...document.querySelectorAll(
              ".automation-form *, .automation-preview *, .settings-foot *",
            ),
          ]
            .filter(
              (el) =>
                el.childNodes.length > 0 &&
                bad.includes(getComputedStyle(el).color) &&
                el.getClientRects().length > 0,
            )
            .map((el) => el.textContent);
        });
      const seen = await loud();
      check(
        "nothing the draft left open is amber or red",
        seen.length === 0,
        seen.join(" | "),
      );
      await page.getByRole("combobox", { name: /^Event/ }).click();
      await page.getByRole("option", { name: "Asset created" }).click();
      check(
        "a condition that doesn't fit the event still is",
        (await loud()).some((text) => /doesn’t fit the event/.test(text)),
        (await loud()).join(" | "),
      );
      await shot(page, "preview", "does-not-fit-wide-light");
      await page.context().close();
    },
    /** The whole way with the keyboard alone. */
    async keyboard() {
      const page = await visit({ reduced: true });
      const seen = counted(page);
      const calls = sent();
      const steps = [];
      const press = async (key) => {
        await page.keyboard.press(key);
        await page.waitForTimeout(60);
        const at = await page.evaluate(() => {
          const el = document.activeElement;
          return !el || el === document.body
            ? null
            : (el.labels?.[0]?.textContent ??
                el.getAttribute("aria-label") ??
                el.textContent ??
                "");
        });
        steps.push([key, at?.slice(0, 60) ?? "LOST"]);
        return at;
      };
      const to = async (what) => {
        for (let i = 0; i < 80; i += 1)
          if (((await press("Tab")) ?? "").startsWith(what)) return true;
        check(`Tab reaches ${what}`, false);
        return false;
      };
      const described = () =>
        page.evaluate(() =>
          (document.activeElement?.getAttribute("aria-describedby") ?? "")
            .split(" ")
            .map((id) => document.getElementById(id)?.textContent ?? "")
            .join(" "),
        );
      await to("Describe a rule");
      await press("Enter");
      await box(page).waitFor();
      await to("Say what should happen");
      await page.keyboard.type(OPEN);
      await to("Draft it");
      await page.keyboard.press("Enter");
      await button(page, "Confirm draft").waitFor();
      check(
        "after a draft, focus is on the rule's name",
        /^Rule name/.test(await focused(page)),
      );
      fs.writeFileSync(
        path.join(out, "accessible-tree.txt"),
        `${await page.locator(".automation-form").ariaSnapshot()}\n${await page
          .locator(".automation-preview")
          .ariaSnapshot()}\n${await page.locator(".settings-foot").ariaSnapshot()}`,
      );
      // Backwards from the name is the box, whose button now waits.
      await press("Shift+Tab");
      check(
        "Draft it waits within reach, and says why",
        (await focused(page)) === "Draft it" &&
          /Confirm or reject this draft/.test(await described()),
        await described(),
      );
      await press("Enter");
      check("Enter on it sends nothing", sent() - calls === 1);
      for (let i = 0; i < 40; i += 1) {
        await press("Tab");
        if (
          await page.evaluate(() =>
            document.activeElement?.matches(
              ".automation-condition input[role=combobox]",
            ),
          )
        )
          break;
      }
      check(
        "the open place says what to do",
        /Choose a location\./.test(await described()),
        await described(),
      );
      await page.keyboard.type("Line 3");
      await page
        .getByRole("option", { name: /Line 3/ })
        .first()
        .waitFor();
      await press("ArrowDown");
      await press("Enter");
      await to("Crew A");
      const group = await page.evaluate(() => {
        const at = document.activeElement?.closest("[role=group]");
        return (at?.getAttribute("aria-describedby") ?? "")
          .split(" ")
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" ");
      });
      check("the crews say what to do", /Choose a crew\./.test(group), group);
      await to("Confirm draft");
      check(
        "Confirm waits within reach, and says why",
        /Choose a crew\./.test(await described()),
        await described(),
      );
      await press("Enter");
      check("Enter on it sends nothing", seen.decision === 0);
      for (let i = 0; i < 40; i += 1)
        if (((await press("Shift+Tab")) ?? "").startsWith("Crew A")) break;
      await press("Space");
      await ready(page);
      check(
        "Space on the last choice runs the preview, and focus stays there",
        seen.preview === 1 && (await focused(page)).startsWith("Crew A"),
        await focused(page),
      );
      await to("Reject");
      await page.context().setOffline(true);
      await page.waitForTimeout(300);
      check(
        "a focused button that starts to wait keeps focus, and says why",
        (await focused(page)) === "Reject" &&
          /connection/.test(await described()),
        await described(),
      );
      await page.context().setOffline(false);
      await page.waitForTimeout(300);
      await press("Enter");
      await page.waitForFunction(
        () => document.activeElement?.tagName === "TEXTAREA",
      );
      await to("Draft it");
      await page.keyboard.press("Enter");
      await button(page, "Reject").waitFor();
      check("after Reject the words draft again", sent() - calls === 2);
      await page.waitForTimeout(100);
      await page.keyboard.press("Escape");
      check(
        "focus was never lost",
        steps.every(([, at]) => at !== "LOST"),
        `${steps.length} keys`,
      );
      fs.writeFileSync(
        path.join(out, "keyboard.json"),
        JSON.stringify(steps, null, 1),
      );
      await page.context().close();
    },
    /** Chrome's own zoom and font settings, set in a profile of its own. */
    async enlarged() {
      const ways = {
        "zoom-200": {
          prefs: {
            partition: {
              default_zoom_level: { x: Math.log(2) / Math.log(1.2) },
            },
          },
          is: (saw) => saw.ratio === 2 && saw.width === 720,
        },
        "text-24": {
          prefs: {
            webkit: {
              webprefs: {
                default_font_size: 32,
                minimum_font_size: 24,
                minimum_logical_font_size: 24,
              },
            },
          },
          is: (saw) => saw.ratio === 1 && saw.width === 1440,
        },
      };
      for (const [way, { prefs, is }] of Object.entries(ways)) {
        const profile = fs.mkdtempSync(path.join(out, `profile-${way}-`));
        fs.mkdirSync(path.join(profile, "Default"));
        fs.writeFileSync(
          path.join(profile, "Default/Preferences"),
          JSON.stringify(prefs),
        );
        const context = await chromium.launchPersistentContext(profile, {
          channel: "chromium",
          viewport: null,
          args: ["--window-size=1440,1000"],
        });
        try {
          await context.addCookies(priya.state.cookies);
          const page = context.pages()[0] ?? (await context.newPage());
          const screen = await context.newCDPSession(page);
          page.setDefaultTimeout(8000);
          page.on("request", (r) => {
            if (/automation-rules\/draft$/.test(r.url())) asked.count += 1;
          });
          await page.goto(hum[driven]);
          await page.locator("h1").first().waitFor();
          const saw = await page.evaluate(() => ({
            ratio: devicePixelRatio,
            width: innerWidth,
            height: innerHeight,
            body: getComputedStyle(document.body).fontSize,
          }));
          check(
            `${way}: the browser itself did it`,
            is(saw),
            JSON.stringify(saw),
          );
          // At this width the shell is the phone's: More, then Manage.
          const tab = (label) =>
            page.getByRole("button", { name: label, exact: true });
          await tab("More").or(tab("Manage")).first().click();
          await page.waitForTimeout(500);
          if ((await page.locator("h1").first().textContent()) !== "Actuator")
            await page.getByText("Manage", { exact: true }).last().click();
          const rulesRow = page.getByText("Automation rules", { exact: true });
          await page.waitForTimeout(500);
          if ((await rulesRow.count()) === 0)
            await tab("Manage").last().click();
          await rulesRow
            .first()
            .click()
            .catch(async (error) => {
              await page.screenshot({
                path: path.join(out, `lost-${way}.png`),
              });
              throw error;
            });
          await page.locator("[id$='-add']").waitFor();
          const look = async (state) => {
            const found = await fit(page);
            check(
              `${way}, ${state}: no words cut or overlapping, no sideways scroll`,
              found.length === 0,
              found.slice(0, 6).join(" | "),
            );
            // The page scrolls inside the shell: a picture for each screenful.
            const scroller = await page.evaluateHandle(() =>
              [...document.querySelectorAll("*")]
                .filter(
                  (el) =>
                    /auto|scroll/.test(getComputedStyle(el).overflowY) &&
                    el.querySelector("h1") &&
                    el.scrollHeight > el.clientHeight,
                )
                .at(-1),
            );
            const pages = await scroller.evaluate((el) =>
              el ? Math.ceil(el.scrollHeight / (el.clientHeight * 0.9)) : 1,
            );
            for (let i = 0; i < Math.min(pages, 8); i += 1) {
              await scroller.evaluate(
                (el, i) => el?.scrollTo(0, i * el.clientHeight * 0.9),
                i,
              );
              await page.waitForTimeout(100);
              const file = `preview/${way}-${state}-${i + 1}.png`;
              // Playwright's own picture measures without the browser's zoom.
              const { data } = await screen.send("Page.captureScreenshot");
              fs.writeFileSync(path.join(out, file), data, "base64");
              report.pictures.push(file);
            }
            await scroller.evaluate((el) => el?.scrollTo(0, 0));
          };
          await describe(page);
          await draftIt(page, OPEN);
          await look("incomplete");
          await button(page, "Reject").click();
          await page.waitForFunction(
            () => document.activeElement?.tagName === "TEXTAREA",
          );
          await draftIt(page, CLEAN);
          await ready(page);
          await look("ready");
        } finally {
          await context.close();
        }
      }
    },
    /** With motion reduced, and dark. */
    async motion() {
      const moving = (page) =>
        page.evaluate(
          () =>
            document
              .getAnimations()
              .filter((a) => a.playState === "running")
              .map((a) => `${a.animationName ?? a.transitionProperty}`).length,
        );
      const page = await visit({ reduced: true, theme: "dark" });
      await describe(page);
      await box(page).fill(CLEAN);
      await button(page, "Draft it").click();
      await button(page, "Drafting…").waitFor();
      const drafting = await moving(page);
      await shot(page, "preview", "reduced-motion-drafting-wide-dark", {
        full: false,
      });
      await ready(page);
      await page.waitForTimeout(50);
      check(
        "with motion reduced nothing moves while drafting or after",
        drafting === 0 && (await moving(page)) === 0,
        `${drafting} running`,
      );
      await shot(page, "preview", "reduced-motion-drafted-wide-dark");
      await page.context().close();
      check(
        "every press of Draft it that reached Hum was one provider call",
        asked.count === sent(),
        `${asked.count} presses, ${sent()} calls`,
      );
    },
  };
}

/** Words cut off, words over other words, and anything that scrolls sideways. */
const fit = (page) =>
  page.evaluate(() => {
    const found = [];
    const seen = (el) => {
      const style = getComputedStyle(el);
      return (
        el.getClientRects().length > 0 &&
        style.visibility !== "hidden" &&
        !el.closest(".sr-only, [aria-hidden=true]") &&
        el.clientWidth !== 1
      );
    };
    if (document.documentElement.scrollWidth > innerWidth)
      found.push("the page scrolls sideways");
    const own = [];
    for (const el of document.querySelectorAll("body *")) {
      if (!seen(el)) continue;
      const style = getComputedStyle(el);
      const text = (el.textContent ?? "").trim().slice(0, 40);
      if (
        /auto|scroll/.test(style.overflowX) &&
        el.scrollWidth > el.clientWidth + 1 &&
        (el.closest(".sites-body, .settings-foot") ||
          el.querySelector(".sites-body"))
      )
        found.push(`scrolls sideways: ${text}`);
      if (
        /hidden|clip/.test(`${style.overflowX} ${style.overflowY}`) &&
        text &&
        (el.scrollWidth > el.clientWidth + 1 ||
          el.scrollHeight > el.clientHeight + 2) &&
        el.closest(".sites-body, .settings-foot")
      )
        found.push(`cut: ${el.className} ${text}`);
      if (!el.closest(".sites-body, .settings-foot")) continue;
      for (const node of el.childNodes) {
        if (node.nodeType !== 3 || !node.data.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const box of range.getClientRects())
          own.push({
            box,
            text: node.data.trim().slice(0, 30),
            foot: !!el.closest(".settings-foot"),
          });
      }
    }
    for (const [i, a] of own.entries())
      for (const b of own.slice(i + 1)) {
        // The page scrolls under its foot.
        if (a.foot !== b.foot) continue;
        const wide =
          Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const high =
          Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (wide > 2 && high > 4) found.push(`overlap: ${a.text} / ${b.text}`);
      }
    return found;
  });
