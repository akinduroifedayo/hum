// Drives Edit estimate on a running, seeded Hum (synthetic fixture only).
// node drive.mjs <label> <web url> <api url> <revision> <out dir>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { person, seedOrder, seedPart } from "./seed.mjs";

const { chromium } = createRequire("/")("playwright");
const [label, web, api, revision, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const password = readFileSync(process.env.HUM_FIXTURE_FILE, "utf8").match(/const password = "(.*)"/)[1];
const SETTLE = 1500;
const DOCK = "Dock Leveller DL-1";
const MOTOR = "Drive Motor M-304";
const results = { label, revision, browser: "", run_at: new Date().toISOString(), widths: {} };

const seeded = await seedPart(api);
const { priya, luis, site, partId } = seeded;
const ada = await person(api, "ada.admin");
const sam = await person(api, "sam.kim");
const partBin = (await luis.get(`/api/sites/${site}/parts/${partId}`)).part.storerooms[0].bins[0].id;
const dock = (await priya.get(`/api/sites/${site}/assets`)).assets.find((a) => a.name === DOCK).id;
const make = (title, cost) => seedOrder(priya, { site, partBin, title, asset: dock, cost });
/** Signed-in GETs only: the saved cost and the audit rows that name it. */
async function saved(id) {
  const { work_order } = await priya.get(`/api/work-orders/${id}`);
  const page = await ada.get(`/api/sites/${site}/audit?table=work_order&record=${id}`);
  const rows = Object.values(page).find(Array.isArray);
  const costRows = rows.filter((row) => /estimated.cost/i.test(JSON.stringify(row)));
  return { estimated_cost: work_order.estimated_cost, status: work_order.status, version: work_order.version, audit_rows: rows.length, cost_audit_rows: costRows.length };
}

// Close-out needs nothing on corrective work here, so Sam can close a job by API alone.
{
  const now = await ada.get(`/api/sites/${site}/close-out-settings`);
  const rules = structuredClone(now.rules);
  rules.corrective.required = [];
  const each = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
  const lists = each(now.lists, (three) => each(three, (list) => list.filter((e) => e.key !== "other").map((e) => ({ key: e.key, name: e.name, retired: Boolean(e.retired_at) }))));
  await ada.put(`/api/sites/${site}/close-out-settings`, { version: now.version, rules, lists });
}
const samId = (await sam.get("/api/session")).person.id;
const shift = (await priya.get(`/api/sites/${site}/schedule-setup`)).shifts[0].id;
const statusOf = async (id) => (await sam.get(`/api/work-orders/${id}`)).work_order.status;
const move = async (who, id, kind, reason) => who.post(`/api/work-orders/${id}/${kind}`, { from: await statusOf(id), ...(reason ? { reason } : {}) });

const browser = await chromium.launch();
results.browser = `Chromium ${browser.version()} headless`;
for (const [width, height] of [[1440, 900], [390, 844]]) {
  const scenarios = {};
  results.widths[width] = { scenarios };
  const main = await make(`Reseal dock lip ${width}`, 123.45);
  const equal = await make(`Grease dock hinge ${width}`, 34);
  const toSave = await make(`Replace dock seal ${width}`, 123.45);
  const toClose = await make(`Check dock ramp ${width}`, 123.45);
  const toCancel = await make(`Paint dock rail ${width}`, 123.45);
  await move(priya, toClose.id, "plan");
  await priya.patch(`/api/work-orders/${toClose.id}`, { lead_id: samId, scheduled_day: new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10), scheduled_shift_id: shift });
  await move(priya, toClose.id, "schedule");
  await move(sam, toClose.id, "start");
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  const first = await context.newPage();
  await first.goto(web);
  await first.getByLabel("Email").fill("priya.nair@example.test");
  await first.locator("input[type=password]").fill(password);
  await first.getByRole("button", { name: "Sign in", exact: true }).click();
  await first.getByRole("heading", { name: "Home", level: 1 }).waitFor();
  await first.close();

  async function scenario(name, order, run) {
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const steps = [];
    const writes = [];
    page.on("request", (r) => {
      if (r.method() === "PATCH" && r.url().includes("/api/work-orders/")) writes.push("PATCH work order");
    });
    const wait = () => page.waitForTimeout(SETTLE);
    const field = () => page.locator(".wo-cost-estimate-form input").last();
    const leaveHeading = page.getByRole("heading", { name: "Discard your changes?" });
    const h = {
      page, wait, field,
      async see(step, shot) {
        const at = await page.evaluate(() => ({ url: location.pathname + location.search, history_index: navigation.currentEntry.index, history_length: navigation.entries().length }));
        const sheet = (await page.getByRole("dialog", { name: "Edit estimate" }).count()) > 0 || (await page.locator(".wo-cost-estimate-form").count()) > 0;
        const asks = (await leaveHeading.count()) > 0;
        const headings = await page.locator("h1").evaluateAll((all) => all.filter((e) => e.checkVisibility()).map((e) => e.textContent.trim()));
        const seen = { step, ...at, visible_heading: headings[0] ?? null, estimate_sheet: sheet, leave_dialog: asks, field: sheet ? await field().inputValue() : null };
        if (shot) {
          seen.screenshot = `${label}-${width}-${name}-${shot}.png`;
          await page.screenshot({ path: `${out}/${seen.screenshot}` });
        }
        steps.push(seen);
        return seen;
      },
      async nav(to) { await page.getByRole("button", { name: to, exact: true }).first().click(); },
      async asset(name) {
        await h.nav("Assets");
        await page.waitForTimeout(600);
        // At a second visit Assets can open on the last asset: its crumb leads out.
        const row = page.getByRole("button", { name: new RegExp(`^${name}`) }).first();
        if (!(await row.isVisible().catch(() => false))) {
          const all = page.getByRole("button", { name: "Dallas Plant 02", exact: true });
          if (await all.count()) await all.first().click();
        }
        await row.click();
        await page.getByRole("heading", { name, level: 1 }).waitFor();
      },
      async openOrder(title) {
        await page.getByRole("button", { name: new RegExp(title) }).first().click();
        await page.getByRole("heading", { name: title, level: 1 }).waitFor();
      },
      async sheet() {
        await page.getByRole("button", { name: "Edit estimate" }).first().click();
        await page.getByRole("button", { name: "Use $34", exact: true }).waitFor();
        await page.waitForTimeout(400);
      },
      async use() { await page.getByRole("button", { name: "Use $34", exact: true }).click(); await page.waitForTimeout(300); },
      async back() { await page.goBack(); },
      async forward() { await page.goForward(); },
      async answer(button) { await page.getByRole("button", { name: button, exact: true }).click(); await wait(); },
    };
    const before = await saved(order.id);
    let error = null;
    try {
      await page.goto(web);
      await page.getByRole("heading", { name: "Home", level: 1 }).waitFor();
      await run(h);
    } catch (e) {
      error = e.message.split("\n")[0];
      await h.see("stopped", "stopped").catch(() => {});
    }
    scenarios[name] = { order: order.code, steps, work_order_writes: writes.length, saved_before: before, saved_after: await saved(order.id), error };
    console.log(label, width, name, error ?? "", steps.map((s) => `${s.step}: idx ${s.history_index} "${s.visible_heading}" sheet=${s.estimate_sheet} ask=${s.leave_dialog} field=${s.field}${s.note ? ` ${s.note}` : ""}`).join(" | "), `writes=${writes.length}`, JSON.stringify(scenarios[name].saved_after));
    await page.close({ runBeforeUnload: false });
  }
  /** Asset, its order, the sheet: Back has the asset to go to. */
  const start = async (h, order) => { await h.asset(DOCK); await h.openOrder(order.title); await h.sheet(); };
  /** Two real entries behind the order: Drive Motor, then Dock Leveller. */
  const startDeep = async (h) => {
    await h.asset(MOTOR);
    await h.page.getByRole("button", { name: /^Open WO-/ }).first().click();
    await h.wait();
    await h.back();
    await h.page.getByRole("heading", { name: MOTOR, level: 1 }).waitFor();
    await h.wait();
    await h.asset(DOCK);
    await h.wait();
    await h.openOrder(main.title);
    await h.sheet();
  };

  await scenario("core", main, async (h) => {
    await start(h, main);
    await h.see("sheet opened", "1-opened");
    await h.use();
    await h.see("Use $34 pressed", "2-used");
    await h.back();
    await h.wait();
    const at = await h.see("after Back", "3-after-back");
    if (!at.leave_dialog) return;
    await h.answer("Keep editing");
    await h.see("Keep editing", "4-keep-editing");
    await h.back();
    await h.wait();
    await h.see("Back again");
    await h.answer("Discard");
    await h.see("Discard", "5-discard");
  });
  await scenario("typed-control", main, async (h) => {
    await start(h, main);
    await h.field().fill("987.65");
    await h.back();
    await h.wait();
    await h.see("typed 987.65, Back", "after-back");
    await h.answer("Discard");
    await h.see("Discard");
  });
  await scenario("unchanged", main, async (h) => {
    await start(h, main);
    await h.back();
    await h.wait();
    await h.see("opened, Back");
  });
  await scenario("equal-to-saved", equal, async (h) => {
    await start(h, equal);
    await h.use();
    await h.see("Use $34 pressed, 34 saved");
    await h.back();
    await h.wait();
    await h.see("after Back");
  });
  await scenario("reload", main, async (h) => {
    await start(h, main);
    await h.use();
    let asked = 0;
    h.page.on("dialog", async (d) => { if (d.type() === "beforeunload") asked++; await d.dismiss(); });
    await h.page.evaluate(() => { setTimeout(() => location.reload(), 0); });
    await h.wait();
    await h.wait();
    (await h.see("Use $34, reload, stay")).note = `beforeunload=${asked}`;
  });
  for (const [way, leave] of [
    ["cancel", (p) => p.getByRole("button", { name: "Cancel", exact: true }).click()],
    ["escape", (p) => p.keyboard.press("Escape")],
    ["close-x", (p) => p.getByRole("dialog", { name: "Edit estimate" }).getByRole("button", { name: "Close", exact: true }).click()],
  ])
    await scenario(way, main, async (h) => {
      await start(h, main);
      await h.use();
      await leave(h.page);
      await h.wait();
      await h.see(`Use $34, ${way}`);
      await h.back();
      await h.wait();
      await h.see("then Back");
    });
  await scenario("back-back-discard", main, async (h) => {
    await startDeep(h);
    await h.use();
    await h.see("Use $34 pressed");
    await h.back(); await h.back();
    await h.wait();
    const at = await h.see("Back, Back", "asked");
    if (at.leave_dialog) { await h.answer("Discard"); await h.see("Discard", "discard"); }
  });
  await scenario("back-back-keep", main, async (h) => {
    await startDeep(h);
    await h.use();
    await h.back(); await h.back();
    await h.wait();
    const at = await h.see("Back, Back");
    if (at.leave_dialog) { await h.answer("Keep editing"); await h.see("Keep editing"); }
  });
  await scenario("back-forward", main, async (h) => {
    await startDeep(h);
    await h.use();
    await h.back(); await h.wait();
    await h.see("Back");
    await h.forward(); await h.wait();
    const at = await h.see("Forward while open");
    if (!at.estimate_sheet) return;
    await h.back(); await h.wait();
    await h.see("Back again");
    await h.answer("Discard");
    await h.see("Discard");
  });
  await scenario("back-back-forward-discard", main, async (h) => {
    await startDeep(h);
    await h.use();
    await h.back(); await h.back(); await h.forward();
    await h.wait();
    const at = await h.see("Back, Back, Forward");
    if (at.leave_dialog) { await h.answer("Discard"); await h.see("Discard"); }
  });
  await scenario("queued-burst", main, async (h) => {
    await startDeep(h);
    await h.use();
    await h.page.evaluate(() => { history.back(); setTimeout(() => history.back(), 10); });
    await h.wait();
    const at = await h.see("two history.back() 10 ms apart");
    if (at.leave_dialog) { await h.answer("Discard"); await h.see("Discard"); }
  });
  await scenario("typed-back-to-saved", main, async (h) => {
    await start(h, main);
    await h.use();
    await h.field().fill("123.45");
    await h.back(); await h.wait();
    await h.see("Use $34, typed 123.45, Back");
  });
  await scenario("save", toSave, async (h) => {
    await start(h, toSave);
    await h.use();
    await h.page.getByRole("button", { name: "Save changes", exact: true }).click();
    await h.wait();
    await h.see("Use $34, Save changes", "saved");
    await h.back();
    await h.wait();
    await h.see("then Back");
  });
  for (const [name, order, kinds] of [
    ["closed-by-someone-else", toClose, ["complete", "close"]],
    ["cancelled-by-someone-else", toCancel, ["cancel"]],
  ])
    await scenario(name, order, async (h) => {
      await start(h, order);
      await h.use();
      for (const kind of kinds) await move(sam, order.id, kind, kind === "cancel" ? "No longer needed" : undefined);
      const save = h.page.getByRole("button", { name: "Save changes", exact: true });
      if (await save.isEnabled()) await save.click();
      await h.wait();
      const seen = await h.see(`Sam: ${kinds.join(", ")}; then Save changes`, "refused");
      seen.refusal = await h.page.locator('.wo-cost-estimate-form [role="alert"]').allTextContents();
      seen.save_disabled = await save.isDisabled();
      seen.note = `${seen.refusal} saveDisabled=${seen.save_disabled}`;
      await h.back(); await h.wait();
      await h.see("then Back");
    });
  await context.close();
}
await browser.close();
writeFileSync(`${out}/results-${label}.json`, `${JSON.stringify(results, null, 2)}\n`);
