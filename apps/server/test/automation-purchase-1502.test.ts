import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { RuleAction } from "@hum/session";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { signedInPurchasing } from "../src/purchasing.ts";
import { automationPlant } from "./automation-plant.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** A rule's `Suggest a purchase request`, from the event to an approved request (#1502). Every name is invented. */

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness({ purchasing: { policy: signedInPurchasing } });
});
after(() => h?.close());

let plants = 0;
async function plant() {
  const at = await automationPlant(h, `Example Mill ${++plants}`);
  const { site, make, member, call } = at;
  const {
    rows: [{ organisation_id: organisation }],
  } = await h.pool.query("SELECT organisation_id FROM site WHERE id = $1", [
    site,
  ]);
  const store = (await member("Stella Sample", "Storekeeper")).person;
  const store2 = (await member("Sven Sample", "Storekeeper")).person;
  const manager = (await member("Mina Sample", "Manager")).person;
  const part = await make("part", {
    organisation_id: organisation,
    site_id: site,
    name: "Shaft seal",
    stock_unit: "each",
  });
  const room = await make("storeroom", { site_id: site, name: "Main store" });
  const place = async (bin: string, of = part) =>
    make("part_bin", {
      site_id: site,
      storeroom_id: room,
      bin_id: await make("storeroom_bin", {
        site_id: site,
        storeroom_id: room,
        name: bin,
      }),
      part_id: of,
      on_hand: 3,
    });
  const bins = [await place("A1"), await place("B2")] as const;
  const offer = async (name: string, pack_size: number, last_price: string) =>
    make("part_vendor", {
      site_id: site,
      part_id: part,
      vendor_id: await make("vendor", {
        site_id: site,
        organisation_id: organisation,
        name,
      }),
      pack_size,
      whole_pack_only: true,
      last_price,
      lead_time_days: 2,
    });
  const offers = [
    await offer("Example Seal Trade", 5, "50.00"),
    await offer("Example Spares Supply", 1, "12.00"),
  ] as const;
  const suggest = (quantity = 7, of = part): RuleAction => ({
    kind: "suggest_purchase",
    part: of,
    quantity,
  });
  const root = `/api/sites/${site}`;
  const submit = (who: string, id: string, over: object = {}) =>
    call(who, "POST", `${root}/purchase-requests`, {
      operation_id: id,
      part_bin_id: bins[1],
      part_vendor_id: offers[0],
      units: 7,
      jobs: [],
      ...over,
    });
  const open = (who: string, id: string, where = site) =>
    call(who, "GET", `/api/sites/${where}/purchase-suggestions/${id}`);
  const runs = async () =>
    (
      await h.pool.query<{ id: string; did: unknown[] }>(
        "SELECT id, did FROM automation_rule_run WHERE site_id = $1 ORDER BY created_at",
        [site],
      )
    ).rows;
  /** Everything a purchase or a stock movement would leave at this site. */
  const footprint = async () =>
    (
      await h.pool.query(
        `SELECT (SELECT count(*)::int FROM purchase_request WHERE site_id = $1) AS requests,
                (SELECT count(*)::int FROM purchase_terms WHERE site_id = $1) AS terms,
                (SELECT count(*)::int FROM purchase_order WHERE site_id = $1) AS orders,
                (SELECT count(*)::int FROM purchase_history WHERE site_id = $1) AS history,
                (SELECT json_agg(b ORDER BY b.id) FROM part_bin b WHERE site_id = $1) AS stock`,
        [site],
      )
    ).rows[0];
  return {
    ...at,
    organisation,
    store,
    store2,
    manager,
    part,
    bins,
    offers,
    place,
    suggest,
    submit,
    open,
    runs,
    footprint,
    root,
  };
}

const inbox = async (person: string) => {
  const list = await createNotificationsService({
    pool: h.appPool,
    purchaseNoticeAccess: h.purchasing?.canReadNotice,
    purchaseOrderRead: h.purchasing?.canReadOrder,
  }).list(person, "all", null);
  assert.ok(!("error" in list));
  return list.notifications;
};
const dispatch = () =>
  dispatchEvents(h.appPool, {
    purchaseNoticeAccess: h.purchasing?.canReadNotice,
    purchaseOrderRead: h.purchasing?.canReadOrder,
  });

test("a match tells Storekeepers once and asks for nothing until one of them submits it", async () => {
  const at = await plant();
  await at.addOn(
    at.planner,
    at.site,
    at.rule({ name: "Seal kits", actions: [at.suggest()] }),
  );
  const before = await at.footprint();
  const order = await at.raise();
  await at.run([order]);
  // The same event read again, as after a lost answer.
  await at.run([order]);
  const [run, ...more] = await at.runs();
  assert.ok(run && more.length === 0);
  assert.deepEqual(run.did, [
    { kind: "suggest_purchase", part_id: at.part, units: 7 },
  ]);
  assert.deepEqual(await at.footprint(), before);

  const { rows: raised } = await h.pool.query(
    "SELECT kind, record_id, rules_on FROM hum_event WHERE site_id = $1 AND caused_by_rule IS NOT NULL",
    [at.site],
  );
  // It can start no other rule.
  assert.deepEqual(raised, [
    { kind: "purchase_suggested", record_id: run.id, rules_on: [] },
  ]);

  await dispatch();
  for (const person of [at.store, at.store2]) {
    const rows = (await inbox(person)).filter((n) => n.site_id === at.site);
    assert.deepEqual(
      rows.map((n) => [n.record_table, n.record_id, n.code, n.title, n.what]),
      [
        [
          "automation_rule_run",
          run.id,
          "PRT-0001",
          "Shaft seal",
          {
            kind: "purchase_suggested",
            key: "session.notifications.what.purchaseSuggested",
            params: { rule: "Seal kits" },
          },
        ],
      ],
    );
  }
  for (const person of [at.planner, at.tech, at.manager])
    assert.deepEqual(
      (await inbox(person)).filter((n) => n.kind === "purchase_suggested"),
      [],
    );

  const opened = await at.open(at.store, run.id);
  assert.equal(opened.status, 200, opened.text);
  assert.deepEqual(opened.json(), {
    suggestion: {
      id: run.id,
      site_id: at.site,
      part_id: at.part,
      units: 7,
      suggested_by: { rule: "Seal kits", author: "Priya Sample" },
      request_id: null,
    },
  });
  assert.deepEqual(await at.footprint(), before);
});

test("the Storekeeper picks the vendor and the bin, and a Manager still decides", async () => {
  const at = await plant();
  await at.addOn(at.planner, at.site, at.rule({ actions: [at.suggest()] }));
  await at.run([await at.raise()]);
  const [run] = await at.runs();
  assert.ok(run);

  const stock = (await at.footprint()).stock;
  const sent = await at.submit(at.store, run.id);
  assert.equal(sent.status, 201, sent.text);
  const { request } = sent.json();
  assert.equal(request.requester_id, at.store);
  assert.equal(request.status, "pending");
  assert.equal(request.order, null);
  assert.equal(request.part_bin_id, at.bins[1]);
  // Seven stock units in whole packs of five.
  assert.equal(request.requested_units, 7);
  assert.equal(request.terms.packs, 2);
  assert.equal(request.terms.stock_units, 10);
  assert.equal(request.terms.total_cost, "100.00");
  assert.deepEqual(request.suggested_by, {
    rule: "Line 3 breakdowns",
    author: "Priya Sample",
  });
  assert.deepEqual((await at.footprint()).stock, stock);

  // Sent twice it is one request, and nobody else can send it.
  assert.equal(
    (await at.submit(at.store, run.id)).json().request.id,
    request.id,
  );
  const second = await at.submit(at.store2, run.id);
  assert.deepEqual(
    [second.status, second.json()],
    [409, { error: "receipt_conflict" }],
  );
  assert.equal(
    (await at.open(at.store2, run.id)).json().suggestion.request_id,
    request.id,
  );
  assert.equal((await at.footprint()).requests, 1);

  const decide = (who: string) =>
    at.call(
      who,
      "POST",
      `${at.root}/purchase-requests/${request.id}/decision`,
      {
        version: request.version,
        decision: "approve",
      },
    );
  assert.equal((await decide(at.store)).status, 403);
  assert.equal((await decide(at.planner)).status, 403);
  const approved = await decide(at.manager);
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.json().request.status, "approved");
  assert.equal((await at.footprint()).orders, 0);

  // The person who sent it is the requester; the rule and its author stand behind the run alone.
  const { rows } = await h.pool.query(
    `SELECT table_name, created_by, source, source_name, source_by_name, source_by_role
     FROM audit_entry WHERE record_id = ANY ($1::uuid[]) AND action = 'create' ORDER BY table_name`,
    [[run.id, request.id]],
  );
  assert.deepEqual(
    rows.map((r) => [r.table_name, r.source_name, r.source_by_name]),
    [
      ["automation_rule_run", "Line 3 breakdowns", "Priya Sample"],
      ["purchase_request", null, null],
    ],
  );
  assert.equal(rows[0].source_by_role, "Planner");
  assert.equal(rows[1].created_by, at.store);
  const trail = await at.read(h.admin, `${at.root}/audit`);
  assert.match(
    JSON.stringify(trail),
    /Purchase request suggested by rule “Line 3 breakdowns”/,
  );
});

test("a Manager who wrote the rule never becomes its requester", async () => {
  const at = await plant();
  await at.addOn(at.manager, at.site, at.rule({ actions: [at.suggest()] }));
  await at.run([await at.raise()]);
  const [run] = await at.runs();
  assert.ok(run);
  assert.equal((await at.submit(at.manager, run.id)).status, 403);
  const { request } = (await at.submit(at.store, run.id)).json();
  assert.equal(request.requester_id, at.store);
});

test("only a Storekeeper of the site opens or submits a suggestion, for its own part", async () => {
  const at = await plant();
  const other = await plant();
  await at.addOn(at.planner, at.site, at.rule({ actions: [at.suggest()] }));
  await at.run([await at.raise()]);
  const [run] = await at.runs();
  assert.ok(run);
  const away = (await other.member("Otto Sample", "Storekeeper")).person;

  for (const who of [at.planner, at.manager, at.tech]) {
    assert.equal((await at.open(who, run.id)).status, 403, who);
    assert.equal((await at.submit(who, run.id)).status, 403, who);
  }
  assert.equal((await at.open(away, run.id)).status, 404);
  // Named under another site, by someone who prepares purchases there.
  assert.equal((await at.open(away, run.id, other.site)).status, 404);
  assert.equal((await other.submit(away, run.id)).status, 404);
  assert.equal((await at.open(at.store, randomUUID())).status, 404);
  assert.equal((await at.open(at.store, "one")).status, 404);

  const nut = await at.make("part", {
    organisation_id: at.organisation,
    site_id: at.site,
    name: "Lock nut",
    stock_unit: "each",
  });
  const swapped = await at.submit(at.store, run.id, {
    part_bin_id: await at.place("C3", nut),
  });
  assert.equal(swapped.status, 404);
  assert.equal((await at.footprint()).requests, 0);
  assert.equal((await other.footprint()).requests, 0);
});

test("a run that suggested nothing can't stand behind a request", async () => {
  const at = await plant();
  await at.addOn(at.planner, at.site, at.rule());
  await at.run([await at.raise()]);
  const [run] = await at.runs();
  assert.ok(run);
  assert.equal((await at.open(at.store, run.id)).status, 404);
  assert.equal((await at.submit(at.store, run.id)).status, 404);
});

test("a rule takes only a part the site can ask for, in whole stock units, once", async () => {
  const at = await plant();
  const other = await plant();
  const removed = await at.make("part", {
    organisation_id: at.organisation,
    site_id: at.site,
    name: "Old seal",
    stock_unit: "each",
  });
  await at.remove("part", removed);
  const add = (actions: unknown) =>
    at.call(at.planner, "POST", `${at.root}/automation-rules`, {
      id: randomUUID(),
      ...at.rule(),
      actions,
    });
  for (const actions of [
    [at.suggest(1, other.part)],
    [at.suggest(1, removed)],
    [at.suggest(1, randomUUID())],
    [at.suggest(0)],
    [at.suggest(1.5)],
    [at.suggest(-2)],
    [{ ...at.suggest(), quantity: "7" }],
    [{ kind: "suggest_purchase", quantity: 7 }],
    [at.suggest(1), at.suggest(2)],
  ]) {
    const answer = await add(actions);
    assert.deepEqual(
      answer.json(),
      { error: "invalid", field: "actions" },
      JSON.stringify(actions),
    );
  }
  const list = await at.read(at.planner, `${at.root}/automation-rules`);
  const offered = list.choices.part.map((p: { id: string }) => p.id);
  assert.ok(offered.includes(at.part));
  assert.ok(!offered.includes(removed) && !offered.includes(other.part));
});

test("a part removed later is suggested no more, and what waits for it closes", async () => {
  const at = await plant();
  const id = await at.addOn(
    at.planner,
    at.site,
    at.rule({ actions: [at.suggest(), ...at.rule().actions] }),
  );
  await at.run([await at.raise()]);
  await dispatch();
  const [run] = await at.runs();
  assert.ok(run);
  for (const bin of at.bins) await at.remove("part_bin", bin);
  await at.remove("part", at.part);

  await at.run([await at.raise("Seal leaks again")]);
  // The rest of the rule still runs.
  assert.deepEqual((await at.runs()).at(-1)?.did, [{ kind: "notify" }]);
  assert.equal((await at.open(at.store, run.id)).status, 404);
  assert.deepEqual(
    (await inbox(at.store)).filter((n) => n.record_id === run.id),
    [],
  );
  const rule = (await at.rules(at.planner, at.site)).find((r) => r.id === id);
  assert.ok(rule?.refs.some((ref) => ref.kind === "part" && ref.gone));
});

test("a preview, a switch-on and a restore suggest nothing about what came before", async () => {
  const at = await plant();
  const early = await at.raise();
  const id = await at.add(
    at.planner,
    at.site,
    at.rule({ actions: [at.suggest()] }),
  );
  const before = await at.footprint();
  const preview = await at.call(
    at.planner,
    "POST",
    `${at.root}/automation-rules/preview`,
    at.rule(),
  );
  assert.equal(preview.status, 200, preview.text);
  assert.equal(preview.json().matches.length, 1);
  await at.switchOn(at.planner, at.site, id);
  await at.run([early]);
  assert.deepEqual(await at.runs(), []);

  // A restored Hum has a new identity, and its rules are off.
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  await at.run([await at.raise("After the restore")]);
  assert.deepEqual(await at.runs(), []);
  const { rows } = await h.pool.query(
    "SELECT 1 FROM hum_event WHERE site_id = $1 AND kind = 'purchase_suggested'",
    [at.site],
  );
  assert.equal(rows.length, 0);
  assert.deepEqual(await at.footprint(), before);
});
