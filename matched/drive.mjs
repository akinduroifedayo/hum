// One database, one API, two web bundles. node drive.mjs <api> <before url> <after url> <out dir>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { seedOrder, seedPart } from "./seed.mjs";
const [api, beforeUrl, afterUrl, previousUrl, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const password = readFileSync(process.env.HUM_FIXTURE_FILE, "utf8").match(/const password = "(.*)"/)[1];
const REV = { before: "8a83c00cc2effed570b6dc4330d7a013290ff4dc", previous: "9c4c7766cc43131ed755ddd2726606e8ca79862f", after: "48f1d275c7ee94a8071b52ca10b84aee3b785f4a" };
const DOCK = "Dock Leveller DL-1";
const { priya, luis, site, partId } = await seedPart(api);
const partBin = (await luis.get(`/api/sites/${site}/parts/${partId}`)).part.storerooms[0].bins[0].id;
const dock = (await priya.get(`/api/sites/${site}/assets`)).assets.find((a) => a.name === DOCK).id;
const seeds = {};
for (const [key, title, labour] of [["cost", "Reseal dock lip", false], ["labour", "Adjust dock ramp", true], ["save", "Replace dock seal", true]]) {
  const made = await seedOrder(priya, { site, partBin, title, asset: dock, cost: 123.45 });
  if (labour) await priya.patch(`/api/work-orders/${made.id}`, { estimated_hours: 3, planned_headcount: 2, labour_hours_override: 9.5 });
  seeds[key] = made;
}
const stored = async (key) => {
  const { work_order: w } = await priya.get(`/api/work-orders/${seeds[key].id}`);
  const { id, code, version, estimated_cost, estimated_hours, planned_headcount, status } = w;
  // Hum leaves the override out of its answer when there is none.
  const labour_hours_override = w.labour_hours_override ?? null;
  return { id, code, version, estimated_cost, estimated_hours, planned_headcount, labour_hours_override, status };
};
const startState = { cost: await stored("cost"), labour: await stored("labour"), save: await stored("save") };
const clock = new Date();
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const images = [], checks = [], errors = [];
const check = (run, width, name, holds, seen) => { checks.push({ run, width, name, holds: Boolean(holds), seen }); console.log(run, width, holds ? "holds" : "DOES NOT HOLD", name, JSON.stringify(seen)); };

async function pass(run, base, width, height) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  await context.clock.setFixedTime(clock);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const writes = [];
  page.on("request", (r) => { if (r.method() !== "GET" && r.url().includes("/api/work-orders/")) writes.push(`${r.method()} ${r.postData()}`); });
  await page.goto(base);
  await page.getByLabel("Email").fill("priya.nair@example.test");
  await page.locator("input[type=password]").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("heading", { name: "Home", level: 1 }).waitFor();
  const inputs = () => page.locator(".wo-cost-estimate-form input");
  const see = async () => page.evaluate(() => {
    const shown = (e) => e.checkVisibility();
    const text = (s) => [...document.querySelectorAll(s)].filter(shown).map((e) => e.textContent.trim());
    const fields = [...document.querySelectorAll(".wo-cost-estimate-form input")].map((e) => e.value);
    return { index: navigation.currentEntry.index, heading: text("h1")[0] ?? null, sheet: fields.length > 0, asks: text("h1,h2,h3").includes("Discard your changes?"), fields };
  });
  const open = async (key) => {
    await page.goto(base);
    await page.getByRole("heading", { name: "Home", level: 1 }).waitFor();
    await page.getByRole("button", { name: "Assets", exact: true }).first().click();
    await page.waitForTimeout(500);
    const title = page.getByRole("heading", { name: DOCK, level: 1 });
    if (!(await title.isVisible())) {
      const row = page.getByRole("button", { name: new RegExp(`^${DOCK}`) }).first();
      if (!(await row.isVisible())) await page.getByRole("button", { name: "Dallas Plant 02", exact: true }).first().click();
      await row.click();
      await title.waitFor();
    }
    await page.getByRole("button", { name: new RegExp(seeds[key].title) }).first().click();
    await page.getByRole("heading", { name: seeds[key].title, level: 1 }).waitFor();
    await page.getByRole("button", { name: "Edit estimate" }).first().click();
    await page.getByRole("button", { name: "Use $34", exact: true }).waitFor();
    const text = await page.getByRole("dialog", { name: "Edit estimate" }).innerText();
    if (!text.includes(seeds[key].code)) throw new Error(`sheet is not ${seeds[key].code}`);
    return seeds[key].code;
  };
  const press = async (key) => { await page.getByRole("button", { name: key === "cost" ? "Use $34" : "Use calculated hours", exact: true }).click(); await page.waitForTimeout(300); };
  const back = async () => { await page.goBack(); await page.waitForTimeout(1200); };
  const answer = async (name) => { await page.getByRole("button", { name, exact: true }).click(); await page.waitForTimeout(800); };
  const shot = async (name, order) => {
    const qr = page.locator(process.env.QR);
    await page.mouse.move(0, 0);
    // The QR is painted over before the picture is taken, its rim included.
    await page.screenshot({ path: `${out}/${name}.png`, mask: [qr], maskColor: "#c8ccd4", animations: "disabled", style: `${process.env.QR} { fill: #c8ccd4 !important; stroke: #c8ccd4 !important; stroke-width: 1.5px !important; }` });
    images.push({ name, run, revision: REV[run], width, order, qr_elements_masked: await qr.count() });
  };
  const used = { cost: (f) => f.at(-1) === "34", labour: (f) => f[2] === "" && f.at(-1) === "123.45" };
  if (run === "previous") {
    await open("labour");
    await press("labour");
    const pressed = await see();
    await back();
    const s = await see();
    check(run, width, "labour: Back leaves without asking (still open at the last head)", used.labour(pressed.fields) && !s.asks && !s.sheet && s.heading === DOCK, s);
    await context.close();
    return;
  }
  for (const key of ["cost", "labour"]) {
    const code = await open(key);
    await press(key);
    await shot(`${run}-${key}-${width}-pressed`, code);
    const pressed = await see();
    await back();
    await shot(`${run}-${key}-${width}`, code);
    const after = await see();
    if (run === "before") {
      check(run, width, `${key}: Back leaves without asking (the bug)`, used[key](pressed.fields) && !after.asks && !after.sheet && after.heading === DOCK, after);
      continue;
    }
    check(run, width, `${key}: Back asks`, after.asks && after.sheet && used[key](after.fields), after);
    await answer("Keep editing");
    let s = await see();
    check(run, width, `${key}: Keep editing keeps it`, !s.asks && s.sheet && used[key](s.fields) && s.index === pressed.index, s);
    await back();
    await answer("Discard");
    s = await see();
    check(run, width, `${key}: Discard lands on the asset`, !s.asks && !s.sheet && s.heading === DOCK && s.index === pressed.index - 1, s);
    await open(key);
    await press(key);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.waitForTimeout(500);
    s = await see();
    check(run, width, `${key}: Cancel closes without asking`, !s.asks && !s.sheet && s.heading === seeds[key].title, s);
  }
  await open("labour");
  await back();
  let s = await see();
  check(run, width, "untouched sheet with saved labour: no question", !s.asks && !s.sheet && s.heading === DOCK, s);
  await open("cost");
  await inputs().last().fill("987.65");
  await back();
  s = await see();
  check(run, width, "typed 987.65: Back asks", s.asks && s.fields.at(-1) === "987.65", s);
  check(run, width, "nothing was sent", writes.length === 0, writes);
  await context.close();
}
async function save(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const sent = [];
  page.on("request", (r) => { if (r.method() === "PATCH") sent.push(r.postData()); });
  await page.goto(afterUrl);
  await page.getByLabel("Email").fill("priya.nair@example.test");
  await page.locator("input[type=password]").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("heading", { name: "Home", level: 1 }).waitFor();
  await page.getByRole("button", { name: "Assets", exact: true }).first().click();
  await page.getByRole("button", { name: new RegExp(`^${DOCK}`) }).first().click();
  await page.getByRole("button", { name: new RegExp(seeds.save.title) }).first().click();
  await page.getByRole("button", { name: "Edit estimate" }).first().click();
  await page.getByRole("button", { name: "Use calculated hours", exact: true }).click();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page.locator(".wo-cost-estimate-form").waitFor({ state: "detached" });
  await page.waitForTimeout(800);
  await page.goBack();
  await page.waitForTimeout(1200);
  const asks = await page.getByRole("heading", { name: "Discard your changes?" }).count();
  const heading = (await page.locator("h1").allInnerTexts())[0];
  const now = await stored("save");
  check("after", width, "Use calculated, Save changes: cleared once, no question on Back", sent.length === 1 && now.labour_hours_override === null && now.estimated_hours === 3 && now.planned_headcount === 2 && now.estimated_cost === 123.45 && !asks && heading === DOCK, { sent, now, heading });
  await context.close();
}
for (const [width, height] of [[1440, 900], [390, 844]])
  for (const [run, base] of [["before", beforeUrl], ["previous", previousUrl], ["after", afterUrl]])
    await pass(run, base, width, height).catch((e) => { errors.push(`${run} ${width}: ${e.message}`); console.log("ERROR", run, width, e.message.slice(0, 600)); });
const endState = { cost: await stored("cost"), labour: await stored("labour") };
const unchanged = JSON.stringify(endState) === JSON.stringify({ cost: startState.cost, labour: startState.labour });
await save(1440, 900).catch((e) => { errors.push(`save: ${e.message}`); console.log("ERROR save", e.message.slice(0, 600)); });
writeFileSync(`${out}/results.json`, `${JSON.stringify({ revisions: REV, one_database_one_api: true, browser: `Chrome ${browser.version()} headless`, page_clock: clock.toISOString(), start_state: startState, end_state: endState, unchanged_across_passes: unchanged, images, checks, errors, not_run: ["Firefox and WebKit", "the browser's own toolbar button"] }, null, 2)}\n`);
await browser.close();
console.log("unchanged", unchanged, "failed", checks.filter((c) => !c.holds).length, "errors", errors.length);
