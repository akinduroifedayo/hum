import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { AutomationRuleInput, Role } from "@hum/session";
import { purchaseCopy as w } from "@hum/session";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { signedInPurchasing } from "../src/purchasing.ts";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// A rule's suggestion on the phone (#1502): its shipped screens and calls,
// against Hum's real routes and database. Every name is invented.

// The phone checks its types with its own globals, so the server's leave it out.
const MOBILE = "../../mobile";
type Shown = { drawn: unknown; show: (more?: object) => unknown };
const { notice, press, settle, type } = (await import(
  `${MOBILE}/test/phone-purchases-1357-samples.ts`
)) as {
  notice: (
    api: object,
    target: object | null,
    more: object,
  ) => (platform: "ios" | "android") => Shown;
  press: (label: string) => (shown: Shown) => void;
  type: (label: string, text: string) => (shown: Shown) => void;
  settle: (shown: Shown, wait?: number) => Promise<Shown>;
};
const { heard } = (await import(
  `${MOBILE}/test/phone-requests-1358-draw.ts`
)) as { heard: (drawn: unknown) => string[] };
const { phonePurchases } = await import(
  `${MOBILE}/src/parts/purchase-order-api.ts`
);
const { partsApi } = await import(`${MOBILE}/src/parts/api.ts`);
const { purchaseTargetOf } = await import(
  `${MOBILE}/src/parts/purchase-target.ts`
);
const { rowTarget } = await import(`${MOBILE}/src/inbox/notifications.ts`);

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness({ purchasing: { policy: signedInPurchasing } });
});
after(() => h?.close());

const HUM = "https://hum.test";
let plants = 0;
async function plant() {
  const at = await automationPlant(h, `Example Phone Mill ${++plants}`);
  const { site, make } = at;
  const {
    rows: [{ organisation_id: organisation }],
  } = await h.pool.query("SELECT organisation_id FROM site WHERE id = $1", [
    site,
  ]);
  const part = await make("part", {
    organisation_id: organisation,
    site_id: site,
    name: "Shaft seal",
    stock_unit: "each",
  });
  const room = await make("storeroom", { site_id: site, name: "Main store" });
  await make("part_bin", {
    site_id: site,
    storeroom_id: room,
    bin_id: await make("storeroom_bin", {
      site_id: site,
      storeroom_id: room,
      name: "A1",
    }),
    part_id: part,
    on_hand: 3,
  });
  await make("part_vendor", {
    site_id: site,
    part_id: part,
    vendor_id: await make("vendor", {
      site_id: site,
      organisation_id: organisation,
      name: "Example Seal Trade",
    }),
    pack_size: 5,
    whole_pack_only: true,
    last_price: "50.00",
    lead_time_days: 2,
  });
  const rule = (over: Partial<AutomationRuleInput> = {}) =>
    at.addOn(at.planner, site, at.rule(over));
  const suggests = () =>
    rule({
      name: "Seal kits",
      actions: [{ kind: "suggest_purchase", part, quantity: 7 }],
    });
  const match = async () => {
    await at.run([await at.raise()]);
    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id FROM automation_rule_run WHERE site_id = $1 ORDER BY created_at DESC, id LIMIT 1",
      [site],
    );
    return rows[0]?.id ?? assert.fail("no run");
  };
  /** Everything a purchase or a stock movement would leave at this site. */
  const footprint = async () =>
    (
      await h.pool.query(
        `SELECT (SELECT count(*)::int FROM purchase_request WHERE site_id = $1) AS requests,
                (SELECT count(*)::int FROM purchase_order WHERE site_id = $1) AS orders,
                (SELECT count(*)::int FROM purchase_history WHERE site_id = $1) AS history,
                (SELECT json_agg(b ORDER BY b.id) FROM part_bin b WHERE site_id = $1) AS stock`,
        [site],
      )
    ).rows[0];
  return { ...at, part, suggests, rule, match, footprint };
}
type Plant = Awaited<ReturnType<typeof plant>>;

/** One person's phone at the plant, and what it asked of Hum. */
async function phone(
  at: Plant,
  name: string,
  role: Role = "Storekeeper",
  platform: "ios" | "android" = "ios",
) {
  const { person, membership } = await at.member(name, role);
  const { token } = await h.signIn(person);
  const asked: string[] = [];
  const net = { loseSubmit: false };
  const fetch = async (url: string, init: RequestInit) => {
    const { pathname } = new URL(url);
    const answer = await h.app.request(url, init);
    asked.push(`${init.method} ${pathname.replace(/^.*?\/sites\/[^/]+/, "")}`);
    if (net.loseSubmit && init.method === "POST" && isSubmit(pathname))
      throw new Error("no signal");
    return answer;
  };
  const isSubmit = (path: string) => path.endsWith("/purchase-requests");
  const api = phonePurchases(HUM, token, { fetch });
  const prepare = partsApi(HUM, token, { fetch });
  return {
    person,
    membership,
    net,
    submits: () => asked.filter((call) => isSubmit(call)).length,
    asked: () => asked.splice(0),
    open: (target: object, more: object = {}) =>
      notice(api, target, { siteId: at.site, prepare, jobs: [], ...more })(
        platform,
      ),
  };
}
const suggestion = (id: string) => ({ kind: "suggestion", id });

/** Draws until all the requested lines are present together. */
async function until(shown: Shown, ...expected: string[]) {
  for (let turn = 0; turn < 80; turn++) {
    const lines = heard((await settle(shown, 25)).drawn);
    if (expected.every((line) => lines.includes(line))) return lines;
  }
  return assert.fail(
    `${expected.join(" | ")}\nnot in ${heard(shown.drawn).join(" | ")}`,
  );
}
const submit = `[${w.submit}]`;
async function fill(shown: Shown) {
  await until(shown, "[Main store, A1]", "[Example Seal Trade]");
  press("Main store")(shown);
  press("Example Seal Trade")(shown);
  return until(shown, submit);
}

for (const platform of ["ios", "android"] as const)
  test(`${platform}: a Storekeeper's notice opens the form, and a lost answer still makes one request`, async () => {
    const at = await plant();
    const stella = await phone(at, "Stella Phone", "Storekeeper", platform);
    await at.suggests();
    const before = await at.footprint();
    const run = await at.match();
    const access = {
      purchaseNoticeAccess: h.purchasing?.canReadNotice,
      purchaseOrderRead: h.purchasing?.canReadOrder,
    };
    await dispatchEvents(h.appPool, access);
    const list = await createNotificationsService({
      pool: h.appPool,
      ...access,
    }).list(stella.person, "all", null);
    assert.ok(!("error" in list));
    const rows = list.notifications.filter((row) => row.site_id === at.site);
    assert.equal(rows.length, 1);
    const target = purchaseTargetOf(rowTarget(rows[0], () => false));
    assert.deepEqual(target, suggestion(run));

    const shown = stella.open(target);
    // Part detail (including the bin) and vendor offers load independently.
    const part = `[Shaft seal, ${rows[0]?.code}] chosen dimmed`;
    const opened = await until(
      shown,
      "[Example Seal Trade]",
      part,
      "[Main store, A1]",
    );
    for (const line of [
      "Suggested by rule “Seal kits”, by Priya Sample",
      part,
      "[Main store, A1]",
      `${w.units} = 7`,
      `${submit} dimmed`,
    ])
      assert.ok(opened.includes(line), `${line}: ${opened.join(" | ")}`);
    assert.ok(stella.asked().every((call) => call.startsWith("GET ")));
    const quoted = await fill(shown);
    // Seven stock units in whole packs of five, in the site's currency.
    for (const line of ["Packs, 2 × 5", "Total, €100.00"])
      assert.ok(quoted.includes(line), quoted.join(" | "));
    assert.deepEqual(await at.footprint(), before);

    stella.net.loseSubmit = true;
    press(w.submit)(shown);
    await until(
      shown,
      "Hum didn’t answer, so it isn’t known whether this request was saved. Submit it again from here and it won’t be raised twice.",
    );
    await settle(shown, 50);
    assert.equal(stella.submits(), 1, "never sent again by itself");
    stella.net.loseSubmit = false;
    press(w.submit)(shown);
    await until(shown, "PR-0001");
    assert.equal(stella.submits(), 2);

    // Opened again, it leads to the request and sends nothing.
    stella.asked();
    await until(stella.open(target), "PR-0001");
    assert.ok(stella.asked().every((call) => call.startsWith("GET ")));
    assert.deepEqual(await at.footprint(), {
      ...before,
      requests: 1,
      history: 1,
    });
    const {
      rows: [saved],
    } = await h.pool.query(
      `SELECT r.operation_id, r.requested_units, r.status, r.created_by, t.currency, t.stock_units
       FROM purchase_request r JOIN purchase_terms t ON t.id = r.terms_id WHERE r.site_id = $1`,
      [at.site],
    );
    assert.deepEqual(saved, {
      operation_id: run,
      requested_units: "7",
      status: "pending",
      created_by: stella.person,
      currency: "EUR",
      stock_units: "10",
    });
  });

test("two Storekeepers submit the same match at once: one request, and both see it", async () => {
  const at = await plant();
  await at.suggests();
  const run = await at.match();
  const [one, two] = [
    await phone(at, "Stella Phone"),
    await phone(at, "Sven Phone"),
  ];
  const forms = [one.open(suggestion(run)), two.open(suggestion(run))];
  for (const form of forms) await fill(form);
  for (const form of forms) press(w.submit)(form);
  for (const form of forms) await until(form, "PR-0001");
  assert.equal(one.submits() + two.submits(), 2);
  assert.equal((await at.footprint()).requests, 1);

  // Another match is another suggestion, with a request of its own.
  const next = await at.match();
  assert.notEqual(next, run);
  const again = two.open(suggestion(next));
  await fill(again);
  press(w.submit)(again);
  await until(again, "PR-0002");
  assert.equal((await at.footprint()).requests, 2);
});

test("a role lost while the form is open, another site's match and another kind of run ask for nothing", async () => {
  const at = await plant();
  await at.suggests();
  const run = await at.match();
  const stella = await phone(at, "Stella Phone");
  const shown = stella.open(suggestion(run));
  await fill(shown);
  await at.edit("site_member", stella.membership, { roles: ["Manager"] });
  press(w.submit)(shown);
  // Hum refuses it, the match is read again, and the form is gone.
  const lines = await until(shown, w.denied);
  assert.ok(!lines.includes(submit));
  await until(stella.open(suggestion(run)), w.denied);
  // The phone knows the role is gone: it doesn't even ask.
  stella.asked();
  await until(stella.open(suggestion(run), { prepare: undefined }), w.denied);
  assert.deepEqual(stella.asked(), []);

  const other = await plant();
  await other.rule();
  const told = await other.match();
  const otto = await phone(other, "Otto Phone");
  await until(otto.open(suggestion(told)), w.denied);
  await until(otto.open(suggestion(run)), w.denied);
  await until(otto.open(suggestion(run), { siteId: at.site }), w.denied);
  // The form of one site never submits for another, whatever it holds.
  assert.equal(otto.submits(), 0);
  assert.equal((await at.footprint()).requests, 0);
  assert.equal((await other.footprint()).requests, 0);
});

test("no signal asks Hum nothing, and coming back keeps the form and sends nothing", async () => {
  const at = await plant();
  await at.suggests();
  const run = await at.match();
  const stella = await phone(at, "Stella Phone");
  const cold = stella.open(suggestion(run), { online: false });
  assert.ok(heard((await settle(cold, 25)).drawn).includes(w.live));
  assert.deepEqual(stella.asked(), []);

  const shown = stella.open(suggestion(run));
  await fill(shown);
  type(w.units, "12")(shown);
  await until(shown, "Packs, 3 × 5");
  stella.asked();
  shown.show({ online: false });
  await until(shown, `${submit} dimmed`);
  assert.throws(() => press(w.submit)(shown), /no button/);
  await settle(shown, 25);
  assert.deepEqual(stella.asked(), []);
  shown.show({ online: true });
  const back = await until(shown, submit);
  assert.ok(back.includes(`${w.units} = 12`), back.join(" | "));
  assert.equal(stella.submits(), 0);

  // Submitted by someone else meanwhile, it leads there on the way back.
  const sven = await phone(at, "Sven Phone");
  const theirs = sven.open(suggestion(run));
  await fill(theirs);
  shown.show({ online: false });
  await settle(shown);
  press(w.submit)(theirs);
  await until(theirs, "PR-0001");
  shown.show({ online: true });
  await until(shown, "PR-0001");
  assert.equal(stella.submits(), 0);
  assert.equal((await at.footprint()).requests, 1);
});
