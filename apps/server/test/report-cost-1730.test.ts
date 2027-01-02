import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { type TestContext, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRecord, withActor } from "@hum/db";
import {
  dayIn,
  groupReportChart,
  isReportBacklogChart,
  newReportChart,
  parseReportExport,
  parseReportRun,
  projectReportChart,
  type ReportResult,
  type Role,
  tenThousandths,
} from "@hum/session";
import {
  costCharges,
  costPage,
  costPageFile,
  openingCostPlace,
  parseCostPageAnswer,
} from "@hum/session/cost-page";
import {
  compareMaintenanceCost,
  type MaintenanceCost,
  type MaintenanceCostProjection,
  type MaintenanceCostView,
  maintenanceCostEvidence,
  maintenanceCostPostingId,
  parseMaintenanceCost,
  projectMaintenanceCost,
} from "@hum/session/report-cost";
import type { PushResponse } from "@hum/sync";
import { purchasingFixture } from "../src/purchasing-fixture.ts";
import { createMaintenanceCostReader } from "../src/report-cost.ts";
import {
  noCloseOutRequired,
  noonZone,
  PASSWORD,
  startSyncHarness,
} from "./sync-harness.ts";

const HOUR = 3_600_000;
const GROUPINGS = ["asset", "work_type"] as const;

const viewOf = (
  group: MaintenanceCostView["group"],
  over: Partial<MaintenanceCostView> = {},
): MaintenanceCostView => ({
  measure: "cost_total",
  group,
  filters: { asset: null, location: null },
  sort: { field: "date", direction: "desc" },
  ...over,
});
const figures = ({ groups }: MaintenanceCostProjection) =>
  Object.fromEntries(groups.map(({ key, value }) => [String(key), value]));

/**
 * The total, once both groupings add up to it and each group opens exactly
 * the charges behind its figure.
 */
function reconciled(
  cost: MaintenanceCost,
  filters: Partial<MaintenanceCostView["filters"]> = {},
) {
  const over = { filters: { asset: null, location: null, ...filters } };
  const [asset, type] = GROUPINGS.map((group) => {
    const view = viewOf(group, over);
    const shown = projectMaintenanceCost(cost, view, null);
    const opened = shown.groups.map((figure) => {
      const rows = maintenanceCostEvidence(cost, view, figure);
      assert.equal(rows.length, figure.records);
      const sum = rows
        .filter(({ currency }) => currency === undefined)
        .reduce((all, { amount }) => all + tenThousandths(amount), 0n);
      assert.equal(Number(sum) / 10_000, figure.value ?? 0);
      return rows.map(maintenanceCostPostingId);
    });
    assert.deepEqual(
      opened.flat().sort(),
      maintenanceCostEvidence(cost, view).map(maintenanceCostPostingId).sort(),
    );
    const sum = shown.groups.reduce((all, { value }) => all + (value ?? 0), 0);
    assert.equal(
      Math.round((sum + shown.rounding) * 100),
      Math.round((shown.total.value ?? 0) * 100),
    );
    return shown;
  });
  assert.ok(asset && type);
  assert.deepEqual(asset.total, type.total);
  return {
    total: type.total.value,
    asset: figures(asset),
    work_type: figures(type),
  };
}

/**
 * A site with a storeroom. People and their roles are written straight to the
 * database; everything that costs money, and what it is charged to, goes
 * through the app as a signed-in person.
 */
async function plant(
  t: TestContext,
  { zone = noonZone(), currency }: { zone?: string; currency?: string } = {},
) {
  let skew = 0;
  const { configure, policy } = purchasingFixture();
  const h = await startSyncHarness({
    now: () => Date.now() + skew,
    purchasing: {
      policy: {
        ...policy,
        demand: () => ({ minimum: 5, maximum: 15, shortages: 0 }),
      },
      fixtureDispatch: true,
    },
  });
  t.after(() => h.close());
  const people = {
    admin: h.admin,
    manager: await h.person("Example Spend Manager"),
    supervisor: await h.person("Example Spend Supervisor"),
    worker: await h.person("Example Spend Worker"),
    keeper: await h.person("Example Spend Keeper"),
  };
  const site = await h.createSite(
    "Example Spend Site",
    [people.admin],
    ["Admin"],
    zone,
    currency,
  );
  const roles: [string, Role[]][] = [
    [people.manager, ["Manager", "Planner"]],
    [people.supervisor, ["Supervisor"]],
    [people.worker, ["Technician"]],
    [people.keeper, ["Storekeeper"]],
  ];
  await withActor(h.pool, h.admin, async (tx) => {
    for (const [person_id, held] of roles)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id,
        roles: held,
      });
  });
  await noCloseOutRequired(h.pool, site.id);
  await configure(h.pool, people.admin, site.id, { primary: people.manager });

  const tokens = new Map<string, string>();
  /** As one of `people`, or as a guest by their id. */
  async function api<T = { id: string }>(
    person: keyof typeof people | (string & {}),
    method: string,
    path: string,
    body?: object,
  ): Promise<T> {
    const id = people[person as keyof typeof people] ?? person;
    const token = tokens.get(id) ?? (await h.signIn(id)).token;
    tokens.set(id, token);
    const reply = await h.app.request(path, {
      method,
      headers: {
        ...h.bearer(token),
        "content-type": "application/json",
        origin: "https://hum.example.test",
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const answer = await reply.json();
    assert.ok(reply.ok, `${method} ${path} ${JSON.stringify(answer)}`);
    return answer as T;
  }
  const at = `/api/sites/${site.id}`;
  const useCurrency = (to: string) =>
    api("admin", "PATCH", at, { currency: to });

  const { location: hall } = await api<{ location: { id: string } }>(
    "admin",
    "POST",
    `${at}/locations`,
    { name: "Example Hall" },
  );
  const { storeroom } = await api<{ storeroom: { id: string } }>(
    "keeper",
    "POST",
    `${at}/storerooms`,
    { name: "Example Stores" },
  );
  const { bin: shelf } = await api<{ bin: { id: string } }>(
    "keeper",
    "POST",
    `${at}/storerooms/${storeroom.id}/bins`,
    { name: "A1" },
  );

  /** The signed-in guest invited here, under the name the other calls use. */
  async function invite(name: string) {
    const made = await api<{ guest: { id: string }; link: { token: string } }>(
      "manager",
      "POST",
      `${at}/guests`,
      {
        name,
        email: `${name.toLowerCase().replaceAll(" ", ".")}@contractor.example`,
        ends_on: "2099-12-31",
      },
    );
    const used = await h.app.request(`/api/links/${made.link.token}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://hum.example.test",
      },
      body: JSON.stringify({
        password: PASSWORD,
        client: "phone",
        device_id: randomUUID(),
      }),
    });
    assert.equal(used.status, 200, await used.clone().text());
    tokens.set(made.guest.id, ((await used.json()) as { token: string }).token);
    return made.guest.id;
  }

  const world = {
    h,
    zone,
    invite,
    /** The session check, naming this site. */
    async status(person: string) {
      const id = people[person as keyof typeof people] ?? person;
      const token = tokens.get(id) ?? (await h.signIn(id)).token;
      tokens.set(id, token);
      return h.app.request(`/api/session/status?site=${site.id}`, {
        headers: h.bearer(token),
      });
    },
    site,
    at,
    hall,
    people,
    api,
    useCurrency,
    async asset(name: string, parent_id: string | null = null) {
      const made = await api<{ asset: { id: string } }>(
        "admin",
        "POST",
        `${at}/assets`,
        { name, location_id: hall.id, parent_id },
      );
      return made.asset.id;
    },
    async job(asset_id: string, work_type: string) {
      const { work_order } = await api<{ work_order: { id: string } }>(
        "manager",
        "POST",
        `${at}/work-orders`,
        {
          asset_id,
          location_id: null,
          title: `Example ${work_type} job`,
          work_type,
          urgency: "normal",
        },
      );
      await world.assign(work_order.id);
      return work_order.id;
    },
    assign: (order: string) =>
      api("manager", "PATCH", `/api/work-orders/${order}`, {
        lead_id: people.worker,
      }),
    /** A part with 50 in its bin, each at `cost`; with none, never priced. */
    async part(name: string, cost: number | null) {
      const { part } = await api<{ part: { id: string } }>(
        "keeper",
        "POST",
        `${at}/parts`,
        { name, stock_unit: "each" },
      );
      if (cost === null)
        await api("keeper", "POST", `${at}/parts/${part.id}/bins`, {
          bin_id: shelf.id,
        });
      else
        await api("keeper", "POST", `${at}/parts/opening-balances`, {
          source: "person",
          rows: [
            {
              part_id: part.id,
              bin_id: shelf.id,
              quantity: 50,
              unit_cost: cost,
              source_ref: `opening-${name}`,
            },
          ],
        });
      const found = await h.pool.query<{ id: string }>(
        "SELECT id FROM part_bin WHERE part_id = $1",
        [part.id],
      );
      assert.ok(found.rows[0]);
      return { id: part.id, bin: found.rows[0].id };
    },
    async issue(bin: string, quantity: number, to: object) {
      const id = randomUUID();
      await api("worker", "POST", `${at}/part-issues`, {
        id,
        part_bin_id: bin,
        quantity,
        ...to,
      });
      return id;
    },
    async giveBack(issue: string, quantity: number, id = randomUUID()) {
      await api("worker", "POST", `${at}/part-issues/${issue}/returns`, {
        id,
        quantity,
      });
      return id;
    },
    rate: (rate: string, target: object = { kind: "site_default" }) =>
      api("admin", "POST", `${at}/labour-rates`, {
        target,
        rate,
        from: dayIn(zone, new Date()),
      }),
    time: (order: string, started_at: string, ended_at: string) =>
      api("worker", "POST", `/api/work-orders/${order}/time`, {
        kind: "manual",
        started_at,
        ended_at,
      }),
    async spend(order: string, amount: string) {
      const id = randomUUID();
      await api("worker", "POST", `/api/work-orders/${order}/other-costs`, {
        id,
        description: "Example lift hire",
        amount,
        category_key: "equipment_hire",
        receipt_media_id: null,
      });
      return id;
    },
    /** What a phone recorded with no signal, sent later with its own time. */
    async offline(table: string, made_at: string, fields: object) {
      const record_id = randomUUID();
      const { receipts } = await api<PushResponse>(
        "worker",
        "POST",
        "/api/sync/push",
        {
          changes: [
            {
              change_id: randomUUID(),
              table,
              op: "create",
              record_id,
              site_id: site.id,
              base: {},
              fields,
              made_at,
              made_offline: true,
            },
          ],
        },
      );
      const [receipt] = receipts;
      assert.ok(receipt);
      assert.match(
        receipt.outcome,
        /^(applied|late)$/,
        JSON.stringify(receipt),
      );
      return { id: record_id, receipt };
    },
    /** Buys one of a line for a job, as far as its dispatch. */
    async order(
      order: string,
      line_kind: "item" | "service",
      offer: { part: string; vendor_link: string },
    ) {
      const root = `${at}/purchase-requests`;
      const { request } = await api<{
        request: { id: string; version: number };
      }>("keeper", "POST", root, {
        part_bin_id: null,
        destination: { work_order_id: order, line_kind, part_id: offer.part },
        part_vendor_id: offer.vendor_link,
        units: 1,
        jobs: [],
      });
      const approved = await api<{ request: { version: number } }>(
        "manager",
        "POST",
        `${root}/${request.id}/decision`,
        { version: request.version, decision: "approve", reason: null },
      );
      type Ordered = {
        request: { order: { id: string; version: number; status: string } };
      };
      const made = (
        await api<Ordered>("keeper", "POST", `${root}/${request.id}/order`, {
          version: approved.request.version,
        })
      ).request;
      let { version } = made.order;
      if (made.order.status === "pending")
        ({ version } = (
          await api<Ordered>(
            "manager",
            "POST",
            `${root}/${request.id}/order/decision`,
            { version, decision: "approve", reason: null },
          )
        ).request.order);
      await api(
        "keeper",
        "POST",
        `${root}/${request.id}/order/dispatch-fixture`,
        {
          version,
          confirmed: true,
        },
      );
      return () =>
        api(
          "keeper",
          "POST",
          `${at}/purchase-orders/${made.order.id}/receipts`,
          {
            operation_id: randomUUID(),
            due_before: 1,
            packs: 1,
            loose_units: 0,
            damaged_units: 0,
          },
        );
    },
    async offer(part: string, last_price: string) {
      const { vendor } = await api<{ vendor: { id: string } }>(
        "keeper",
        "POST",
        `${at}/vendors`,
        { name: `Example Vendor ${last_price}` },
      );
      const { part_vendor } = await api<{ part_vendor: { id: string } }>(
        "keeper",
        "POST",
        `${at}/parts/${part}/vendors`,
        { vendor_id: vendor.id, pack_size: 1, last_price },
      );
      return { part, vendor_link: part_vendor.id };
    },
    async pastUndo() {
      skew += 10 * 60_000;
      await h.sync.finalizeDue();
    },
    reader: createMaintenanceCostReader({ pool: h.appPool }),
    async read(
      person: keyof typeof people,
      from = dayIn(zone, new Date()),
      to = from,
    ) {
      const cost = await world.reader.read(people[person], site.id, {
        kind: "fixed",
        from,
        to,
      });
      assert.ok("postings" in cost, JSON.stringify(cost));
      assert.deepEqual(
        parseMaintenanceCost(JSON.parse(JSON.stringify(cost))),
        cost,
      );
      return cost;
    },
  };
  return world;
}

/** Hours of today at a `noonZone` site, all of them already past. */
function todayAt() {
  const midnight = Math.floor(Date.now() / HOUR) * HOUR - 12 * HOUR;
  return (hour: number) => new Date(midnight + hour * HOUR).toISOString();
}

test("check 22: repairs, preventive and direct spend reconcile, and a return counts once", async (t) => {
  const p = await plant(t, { currency: "USD" });
  const at = todayAt();
  const pump = await p.asset("Example Pump");
  const repair = await p.job(pump, "corrective");
  const service = await p.job(pump, "preventive");
  const seal = await p.part("Example Seal", 100);

  await p.rate("500.00");
  await p.time(repair, at(2), at(4)); // $1,000
  await p.time(service, at(5), at(6)); // $500
  const issued = await p.issue(seal.bin, 10, { work_order_id: repair }); // $1,000
  await p.spend(repair, "500.00");
  await p.spend(service, "500.00");
  const receive = await p.order(
    repair,
    "service",
    await p.offer(seal.id, "1500.00"),
  );
  await receive();
  await p.issue(seal.bin, 5, { asset_id: pump, reason: "Bench swap" }); // $500

  const earlier = await p.read("admin");
  await t.test("$4,000, $1,000 and $500 make $5,500", () => {
    assert.equal(earlier.currency, "USD");
    assert.deepEqual(reconciled(earlier), {
      total: 5500,
      asset: { [pump]: 5500 },
      work_type: { corrective: 4000, preventive: 1000, direct: 500 },
    });
    const kinds = projectMaintenanceCost(earlier, viewOf("kind"), null);
    assert.deepEqual(figures(kinds), {
      labour: 1500,
      parts: 1500,
      services: 1500,
      other: 1000,
    });
    assert.equal(kinds.completeness, "complete");
  });

  const back = randomUUID();
  await p.giveBack(issued, 1, back);
  await p.giveBack(issued, 1, back);
  const full = await p.read("admin");
  await t.test("$100 back, sent twice, makes $5,400 in both groupings", () => {
    assert.deepEqual(reconciled(full), {
      total: 5400,
      asset: { [pump]: 5400 },
      work_type: { corrective: 3900, preventive: 1000, direct: 500 },
    });
    assert.deepEqual(
      full.postings
        .filter(({ amount }) => amount.startsWith("-"))
        .map(({ id, amount }) => [id, amount]),
      [[back, "-100.0000"]],
    );
    const { change, groups } = compareMaintenanceCost(
      full,
      earlier,
      viewOf("work_type"),
    );
    assert.equal(change, -100);
    assert.deepEqual(
      groups.map((group) => [group.key, group.change]),
      [
        ["corrective", -100],
        ["direct", 0],
        ["preventive", 0],
      ],
    );
  });

  await t.test(
    "without labour access no figure holds or hints at it",
    async () => {
      const inspection = await p.job(
        await p.asset("Example Labour Only Motor"),
        "inspection",
      );
      await p.time(inspection, at(7), at(8));
      const all = await p.read("admin");
      assert.equal(reconciled(all).work_type.inspection, 500);
      const seen = await p.read("supervisor");
      const expected = {
        total: 3900,
        asset: { [pump]: 3900 },
        work_type: { corrective: 2900, preventive: 500, direct: 500 },
      };
      assert.deepEqual(reconciled(seen), expected);
      assert.equal(seen.excludes_labour, true);
      for (const cost of [
        seen,
        await p.reader.recheck(p.people.supervisor, p.site.id, all),
      ]) {
        assert.ok("postings" in cost);
        assert.deepEqual(reconciled(cost), expected);
        assert.doesNotMatch(
          JSON.stringify(cost),
          /"labour"|"time"|inspection|Example Spend Worker|Labour Only|states_missing_rates|monthly_target/,
        );
        for (const group of GROUPINGS) {
          const shown = projectMaintenanceCost(cost, viewOf(group), "1000");
          assert.equal(shown.completeness, "not_stated");
          assert.equal(shown.target, null);
          assert.deepEqual(shown.gaps, []);
          const labour = viewOf(group, { measure: "cost_labour" });
          assert.deepEqual(
            projectMaintenanceCost(cost, labour, null).groups,
            [],
          );
          assert.deepEqual(maintenanceCostEvidence(cost, labour), []);
        }
        // Neither a full earlier answer nor a full later one gives it away.
        for (const [now, before] of [
          [all, cost],
          [cost, all],
        ] as const) {
          const compared = compareMaintenanceCost(
            now,
            before,
            viewOf("work_type"),
          );
          assert.equal(compared.change, 0);
          assert.equal(compared.current.total.value, 3900);
          assert.equal(compared.previous.total.value, 3900);
          assert.ok(!compared.groups.some(({ key }) => key === "inspection"));
        }
      }
    },
  );

  await t.test(
    "a role change, then no access, reaches kept answers",
    async () => {
      const kept = await p.read("manager");
      assert.equal(reconciled(kept).total, 5900);
      const become = (roles: Role[], from: Role[]) =>
        p.api("admin", "PATCH", `/api/people/${p.people.manager}/roles`, {
          scope: "site",
          site_id: p.site.id,
          roles,
          from,
        });
      await become(["Viewer"], ["Manager", "Planner"]);
      const now = await p.reader.recheck(p.people.manager, p.site.id, kept);
      assert.ok("postings" in now);
      assert.equal(reconciled(now).total, 3900);
      assert.equal(reconciled(await p.read("manager")).total, 3900);

      await p.api(
        "admin",
        "POST",
        `/api/people/${p.people.manager}/end-access`,
        {},
      );
      assert.deepEqual(
        await p.reader.recheck(p.people.manager, p.site.id, kept),
        { error: "not_found" },
      );
      assert.deepEqual(
        await p.reader.read(p.people.manager, p.site.id, {
          kind: "days",
          days: 7,
        }),
        { error: "not_found" },
      );
    },
  );
});

test("time with no rate and parts with no price make a subtotal, told only to those who may know", async (t) => {
  const p = await plant(t, { currency: "USD" });
  const at = todayAt();
  const pump = await p.asset("Example Pump");
  const repair = await p.job(pump, "corrective");
  const service = await p.job(pump, "preventive");
  await p.time(service, at(2), at(3)); // no rate yet
  await p.rate("100.00");
  await p.time(repair, at(4), at(5)); // $100
  await p.spend(repair, "40.00");

  const coverage = async (person: "admin" | "manager" | "supervisor") => {
    const cost = await p.read(person);
    const shown = projectMaintenanceCost(cost, viewOf("work_type"), null);
    return {
      total: shown.total.value,
      completeness: shown.completeness,
      unpriced: shown.unpriced,
      groups: shown.group_coverage.map((group, i) => [
        group.key,
        shown.groups[i]?.value,
        group.completeness,
        group.unpriced,
      ]),
    };
  };
  await t.test("missing rates alone", async () => {
    assert.deepEqual(await coverage("admin"), {
      total: 140,
      completeness: "subtotal",
      unpriced: 1,
      groups: [
        ["corrective", 140, "complete", 0],
        ["preventive", 0, "subtotal", 1],
      ],
    });
    assert.deepEqual(await coverage("manager"), {
      total: 140,
      completeness: "not_stated",
      unpriced: 0,
      groups: [
        ["corrective", 140, "not_stated", 0],
        ["preventive", 0, "not_stated", 0],
      ],
    });
    assert.deepEqual(await coverage("supervisor"), {
      total: 40,
      completeness: "not_stated",
      unpriced: 0,
      groups: [["corrective", 40, "not_stated", 0]],
    });
  });

  await t.test("an Admin's kept answer tells a Manager no more", async () => {
    const kept = await p.read("admin");
    const now = await p.reader.recheck(p.people.manager, p.site.id, kept);
    assert.deepEqual(now, { ...(await p.read("manager")), as_of: kept.as_of });
    assert.ok(!("states_missing_rates" in now));
  });

  await t.test("a missing part price is no secret", async () => {
    const gasket = await p.part("Example Gasket", null);
    await p.issue(gasket.bin, 1, { work_order_id: repair });
    const counts = [];
    for (const person of ["admin", "manager", "supervisor"] as const) {
      const { completeness, unpriced, total } = await coverage(person);
      counts.push([completeness, unpriced, total]);
      reconciled(await p.read(person));
    }
    assert.deepEqual(counts, [
      ["subtotal", 2, 140],
      ["subtotal", 1, 140],
      ["subtotal", 1, 40],
    ]);
  });
});

test("roll-ups, routes, several lines and a recharged part each count once", async (t) => {
  const p = await plant(t);
  const at = todayAt();
  const frame = await p.asset("Example Frame");
  const drive = await p.asset("Example Drive", frame);
  const fan = await p.asset("Example Fan");
  const seal = await p.part("Example Seal", 10);
  await p.rate("60.00");

  const repair = await p.job(drive, "breakdown");
  await p.issue(seal.bin, 1, { work_order_id: repair }); // 10
  await p.issue(seal.bin, 2, { work_order_id: repair }); // 20
  await p.spend(repair, "5.00");
  await p.spend(repair, "6.00");
  await p.time(repair, at(1), at(2)); // 60
  await p.time(repair, at(3), at(4)); // 60

  const today = dayIn("UTC", new Date());
  const { open_work_order: route } = await p.api<{
    open_work_order: { id: string };
  }>("manager", "POST", `${p.at}/routes`, {
    location_id: p.hall.id,
    title: "Example Inspection Round",
    interval_days: 10,
    start_on: dayIn("UTC", new Date(Date.parse(today) - 5 * 24 * HOUR)),
    lead_days: 7,
    checkpoints: [{ asset_id: drive }, { asset_id: fan }],
  });
  await p.assign(route.id);
  const stops = await p.h.pool.query<{
    id: string;
    asset_id: string;
    work_type: string;
  }>(
    `SELECT c.id, c.asset_id, w.work_type FROM work_order_checkpoint c
     JOIN work_order w ON w.id = c.work_order_id WHERE w.id = $1`,
    [route.id],
  );
  for (const [asset, units] of [
    [drive, 3],
    [fan, 4],
  ] as const)
    await p.issue(seal.bin, units, {
      work_order_id: route.id,
      checkpoint_id: stops.rows.find(({ asset_id }) => asset_id === asset)?.id,
    }); // 30 and 40
  await p.time(route.id, at(5), at(6)); // 60, on the route's location

  // A part issued offline to a job that was cancelled first: it waits for
  // review, then a Supervisor's Admin charges it to an asset instead.
  const dropped = await p.job(frame, "improvement");
  await p.api("manager", "POST", `/api/work-orders/${dropped}/cancel`, {
    from: "approved",
    reason: "Example change of plan",
  });
  const late = await p.offline("part_movement", new Date().toISOString(), {
    part_bin_id: seal.bin,
    quantity: 7,
    work_order_id: dropped,
  }); // 70
  assert.equal(late.receipt.outcome, "late");
  const pending = reconciled(await p.read("admin"));
  assert.equal(pending.work_type.improvement, 70);

  assert.ok(late.receipt.outcome === "late");
  const decided = await p.api<PushResponse>("admin", "POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        table: "sync_conflict",
        op: "command",
        record_id: late.receipt.review_id,
        site_id: p.site.id,
        base: {},
        fields: {
          kind: "reject",
          reason: "Used on the fan",
          recharge: { asset_id: fan },
        },
        made_at: new Date().toISOString(),
        made_offline: false,
      },
    ],
  });
  assert.equal(decided.receipts[0]?.outcome, "applied");
  await p.pastUndo();

  const cost = await p.read("admin");
  const all = reconciled(cost);
  const routeType = stops.rows[0]?.work_type ?? "";
  assert.equal(pending.total, all.total);
  assert.deepEqual(all, {
    total: 361,
    asset: { [drive]: 191, [fan]: 110, null: 60 },
    work_type: { breakdown: 161, [routeType]: 130, direct: 70 },
  });
  // The parent's figure is its child's, and siblings don't overlap.
  assert.deepEqual(reconciled(cost, { asset: frame }), {
    total: 191,
    asset: { [drive]: 191 },
    work_type: { breakdown: 161, [routeType]: 30 },
  });
  assert.equal(reconciled(cost, { asset: fan }).total, 110);
  assert.equal(reconciled(cost, { location: p.hall.id }).total, 361);
});

test("work type follows the job when it is corrected", async (t) => {
  const p = await plant(t);
  const job = await p.job(await p.asset("Example Pump"), "corrective");
  await p.spend(job, "12.00");
  assert.deepEqual(reconciled(await p.read("manager")).work_type, {
    corrective: 12,
  });
  await p.api("manager", "PATCH", `/api/work-orders/${job}`, {
    work_type: "safety",
  });
  assert.deepEqual(reconciled(await p.read("manager")).work_type, {
    safety: 12,
  });
});

test("charges land on the site's own day, across midnight and a clock change", async (t) => {
  // Chicago's clocks went back an hour at 07:00Z on 1 November 2026.
  const p = await plant(t, { zone: "America/Chicago", currency: "USD" });
  const pump = await p.asset("Example Pump");
  const job = await p.job(pump, "corrective");
  const seal = await p.part("Example Seal", 1);
  const spent = (recorded_at: string, amount: string) =>
    p.offline("work_order_other_cost", recorded_at, {
      work_order_id: job,
      description: "Example hire",
      amount,
      category_key: "equipment_hire",
      recorded_at,
    });
  await spent("2026-11-01T04:59:59.000Z", "1.00"); // 31 Oct 23:59:59, UTC-5
  await spent("2026-11-01T05:00:00.000Z", "2.00"); // 1 Nov 00:00:00, UTC-5
  await spent("2026-11-02T05:59:59.000Z", "4.00"); // 1 Nov 23:59:59, UTC-6
  await spent("2026-11-02T06:00:00.000Z", "8.00"); // 2 Nov 00:00:00, UTC-6
  const day = async (from: string, to = from) =>
    reconciled(await p.read("manager", from, to)).total;
  assert.equal(await day("2026-10-31"), 1);
  assert.equal(await day("2026-11-01"), 6);
  assert.equal(await day("2026-11-02"), 8);
  assert.equal(await day("2026-10-31", "2026-11-02"), 15);

  await t.test("time counts on the day it started", async () => {
    await p.time(job, "2026-11-02T05:30:00.000Z", "2026-11-02T07:30:00.000Z");
    const labour = async (on: string) =>
      (await p.read("admin", on)).postings.filter(
        ({ kind }) => kind === "labour",
      ).length;
    assert.equal(await labour("2026-11-01"), 1);
    assert.equal(await labour("2026-11-02"), 0);
  });

  await t.test(
    "an issue and its later return keep their own periods",
    async () => {
      const issue = await p.offline(
        "part_movement",
        "2026-10-01T04:59:59.000Z",
        {
          part_bin_id: seal.bin,
          quantity: 9,
          work_order_id: job,
        },
      ); // 30 Sep 23:59:59
      await p.offline("part_movement", "2026-10-01T05:00:00.000Z", {
        issue_id: issue.id,
        quantity: 2,
        seen_returned: 0,
      }); // 1 Oct 00:00:00
      assert.equal(await day("2026-09-01", "2026-09-30"), 9);
      assert.equal(await day("2026-10-01", "2026-10-30"), -2);
      assert.equal(await day("2026-09-01", "2026-10-30"), 7);
    },
  );
});

test("charges from before the site changed its currency stay in their own", async (t) => {
  const p = await plant(t); // EUR
  const at = todayAt();
  const pump = await p.asset("Example Pump");
  const job = await p.job(pump, "corrective");
  const seal = await p.part("Example Seal", 10);
  const offer = await p.offer(seal.id, "70.00");
  await p.rate("30.00");
  await p.time(job, at(1), at(2)); // EUR 30
  await p.issue(seal.bin, 2, { work_order_id: job }); // EUR 20
  const hire = await p.spend(job, "5.00"); // EUR 5
  const fixed = await p.spend(job, "6.00"); // EUR 6, corrected below
  const receive = await p.order(job, "service", offer); // ordered at EUR 70
  assert.equal(reconciled(await p.read("admin")).total, 61);

  await p.useCurrency("USD");
  await receive();
  // That seal can't move again: its cost book stays in EUR, and Hum refuses it.
  const gasket = await p.part("Example Gasket", 9);
  await p.issue(gasket.bin, 1, { work_order_id: job }); // USD 9
  await p.spend(job, "100.00"); // USD 100
  const correct = (id: string, description: string, amount: string) =>
    p.api("supervisor", "POST", `/api/other-costs/${id}/correct`, {
      replaces: id,
      description,
      amount,
      category_key: "equipment_hire",
      receipt_media_id: null,
      reason: "Example correction",
    });
  await correct(hire, "Example crane hire", "5.00"); // words only: still EUR 5
  await correct(fixed, "Example lift hire", "7.00"); // typed as USD 7

  const cost = await p.read("admin");
  const shown = projectMaintenanceCost(cost, viewOf("work_type"), "50");
  assert.equal(reconciled(cost).total, 116);
  assert.deepEqual(shown.other_currencies, [
    { currency: "EUR", value: 30 + 20 + 5 + 70, records: 4 },
  ]);
  assert.deepEqual(shown.total, { value: 116, records: 7, counted: 3 });
  assert.equal(shown.completeness, "subtotal");
  assert.equal(shown.target, null);

  const seen = await p.read("supervisor");
  assert.deepEqual(
    projectMaintenanceCost(seen, viewOf("work_type"), null).other_currencies,
    [{ currency: "EUR", value: 95, records: 3 }],
  );

  await p.useCurrency("EUR");
  const back = await p.read("admin");
  assert.equal(reconciled(back).total, 125);
  assert.deepEqual(
    projectMaintenanceCost(back, viewOf(null), null).other_currencies,
    [{ currency: "USD", value: 116, records: 3 }],
  );
});

test("time and other cost stay in the currency their money was set in", async (t) => {
  const p = await plant(t); // EUR
  const at = todayAt();
  const pump = await p.asset("Example Pump");
  const job = await p.job(pump, "corrective");
  const byHand = (from: string, to: string, made_at = to) =>
    p.offline("work_order_time", made_at, {
      work_order_id: job,
      person_id: p.people.worker,
      kind: "manual",
      started_at: from,
      ended_at: to,
      category: "normal",
    });
  const mark = (kind: "start" | "stop", when: string, work_order_id = job) =>
    p.offline("work_order_time", when, {
      work_order_id,
      person_id: p.people.worker,
      kind,
      ...(kind === "start" ? { started_at: when } : { ended_at: when }),
    });
  const hired = (recorded_at: string, amount: string) =>
    p.offline("work_order_other_cost", recorded_at, {
      work_order_id: job,
      description: "Example hire",
      amount,
      category_key: "equipment_hire",
      recorded_at,
    });
  /** Each charge as it reads on a job: its amount and its own currency. */
  const charged = async (source: string) =>
    (await p.read("admin")).postings
      .filter((line) => line.source === source)
      .map((line) => [line.at, line.amount, line.currency ?? "USD"])
      .sort();

  await p.rate("30.00"); // EUR 30 an hour
  await p.useCurrency("USD");

  const offline = await byHand(at(1), at(2));
  await t.test("time worked before the change and sent after it", async () => {
    assert.deepEqual(await charged("time"), [[at(1), "30.00", "EUR"]]);
    const shown = projectMaintenanceCost(
      await p.read("admin"),
      viewOf("work_type"),
      null,
    );
    assert.deepEqual(shown.other_currencies, [
      { currency: "EUR", value: 30, records: 1 },
    ]);
  });

  await t.test("a category corrected after the change", async () => {
    await p.api(
      "supervisor",
      "POST",
      `/api/work-order-time/${offline.id}/category`,
      {
        replaces: (
          await p.h.pool.query<{ id: string }>(
            "SELECT id FROM work_order_time_cost WHERE time_id = $1",
            [offline.id],
          )
        ).rows[0]?.id,
        category: "overtime",
        reason: "Example correction",
      },
    );
    assert.deepEqual(await charged("time"), [[at(1), "45.00", "EUR"]]);
  });

  await t.test(
    "a start or an end that moves as late marks arrive",
    async () => {
      await mark("start", at(5));
      await mark("stop", at(8));
      const first = [at(1), "45.00", "EUR"];
      assert.deepEqual(await charged("time"), [first, [at(5), "90.00", "EUR"]]);
      await mark("start", at(4));
      assert.deepEqual(await charged("time"), [
        first,
        [at(4), "120.00", "EUR"],
      ]);
      // Started before the change and stopped after it: its start prices it.
      const other = await p.job(pump, "preventive");
      const started = at(11);
      await mark("start", started, other);
      await mark("stop", new Date().toISOString(), other);
      const [when, , currency] = (await charged("time"))[2] ?? [];
      assert.deepEqual([when, currency], [started, "EUR"]);
    },
  );

  await t.test(
    "a rate set after the change also prices that morning",
    async () => {
      await p.rate("40.00"); // USD 40 an hour, from today
      await byHand(at(2), at(3));
      assert.deepEqual((await charged("time"))[1], [at(2), "40.00", "USD"]);
    },
  );

  await t.test("other cost is in the currency it was typed in", async () => {
    await hired(at(1), "900.00"); // typed while the site used EUR
    await hired(new Date().toISOString(), "100.00");
    const spent = (await charged("other_cost")).map(([, ...rest]) => rest);
    assert.deepEqual(spent, [
      ["900.00", "EUR"],
      ["100.00", "USD"],
    ]);
  });
});

/**
 * How long each stretch below lasts. The database refuses work that hasn't
 * ended yet, so work begun after a change can only be this short.
 */
const STRETCH = 100;

/**
 * Everyone whose time Hum prices from a different source, each on one job:
 * their own rate, the site's default, a guest's own and the guest default.
 */
async function pricedFourWays(t: TestContext) {
  const p = await plant(t); // EUR
  const pump = await p.asset("Example Pump");
  const job = await p.job(pump, "corrective");
  const [known, visiting] = [
    await p.invite("Example Known Guest"),
    await p.invite("Example Visiting Guest"),
  ];
  const { worker, supervisor } = p.people;
  await p.api("manager", "PATCH", `/api/work-orders/${job}`, {
    lead_id: worker,
    assignee_ids: [supervisor, known, visiting],
  });
  const own = (person_id: string) => ({ kind: "person", person_id });
  const who = [worker, supervisor, known, visiting];
  /** One rate for each of them, from what a stretch of work is to cost. */
  async function rates(...costs: [number, number, number, number]) {
    const [person, site, guest, visitor] = costs.map((cost) =>
      ((cost * HOUR) / STRETCH).toFixed(2),
    ) as [string, string, string, string];
    await p.rate(person, own(worker));
    await p.rate(site);
    await p.rate(guest, own(known));
    await p.rate(visitor, { kind: "guest_default" });
  }
  /** A stretch of work by each of them, begun now unless told when. */
  async function work(begun?: string) {
    const from = begun ?? new Date().toISOString();
    if (!begun) await sleep(STRETCH + 20);
    for (const person of who)
      await p.api(person, "POST", `/api/work-orders/${job}/time`, {
        kind: "manual",
        started_at: from,
        ended_at: new Date(Date.parse(from) + STRETCH).toISOString(),
      });
    return from;
  }
  /** What each of them was charged at for work begun then. */
  async function charged(from: string) {
    const { rows } = await p.h.pool.query<{ person_id: string; id: string }>(
      "SELECT person_id, id FROM work_order_time WHERE started_at = $1",
      [from],
    );
    const { postings } = await p.read("admin");
    return who.map((person) => {
      const id = rows.find((row) => row.person_id === person)?.id;
      const line = postings.find((posting) => posting.id === id);
      assert.ok(line);
      return `${line.currency ?? "own"} ${line.amount}`;
    });
  }
  return { ...p, pump, job, rates, work, charged };
}

test("labour keeps the currency its rate was typed in, whenever the work was done", async (t) => {
  const p = await pricedFourWays(t);
  const at = todayAt();
  const inEuros = ["EUR 20.00", "EUR 30.00", "EUR 40.00", "EUR 50.00"];
  // Typed today, so they price this morning too.
  await p.rates(20, 30, 40, 50);
  await p.useCurrency("USD");

  await t.test("work from before the change, sent after it", async () => {
    assert.deepEqual(await p.charged(await p.work(at(1))), inEuros);
  });
  await t.test("work after the change, at a rate from before it", async () => {
    assert.deepEqual(await p.charged(await p.work()), inEuros);
  });
  await t.test("a rate typed after the change, for work after it", async () => {
    await p.rates(21, 31, 41, 51);
    const from = await p.work();
    assert.deepEqual(await p.charged(from), [
      "own 21.00",
      "own 31.00",
      "own 41.00",
      "own 51.00",
    ]);
  });
  await t.test("and for that morning, before it", async () => {
    assert.deepEqual(await p.charged(await p.work(at(3))), [
      "own 21.00",
      "own 31.00",
      "own 41.00",
      "own 51.00",
    ]);
  });
  await t.test("the site back in its first currency", async () => {
    await p.useCurrency("EUR");
    assert.deepEqual(await p.charged(await p.work()), [
      "USD 21.00",
      "USD 31.00",
      "USD 41.00",
      "USD 51.00",
    ]);
  });
});

test("work with no rate is in the currency of its own day, and a tie goes to the new one", async (t) => {
  const p = await pricedFourWays(t); // EUR
  const at = todayAt();
  await p.useCurrency("USD");
  const unpriced = (currency: string) => Array(4).fill(`${currency} 0.00`);
  assert.deepEqual(await p.charged(await p.work(at(1))), unpriced("EUR"));
  assert.deepEqual(await p.charged(await p.work()), unpriced("own"));

  // Hum never lets anyone date these, so this one goes in with triggers off.
  await p.rates(20, 30, 40, 50);
  const client = await p.h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(
      `UPDATE labour_rate SET created_at = (
         SELECT max(created_at) FROM audit_entry
         WHERE table_name = 'site' AND record_id = $1
           AND before_value ->> 'currency' <> after_value ->> 'currency')
       WHERE site_id = $1`,
      [p.site.id],
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  assert.deepEqual(await p.charged(await p.work(at(2))), [
    "own 20.00",
    "own 30.00",
    "own 40.00",
    "own 50.00",
  ]);
});

test("a part with no price stays one after the site changes its currency, and hours stay secret", async (t) => {
  const p = await pricedFourWays(t); // EUR
  const today = dayIn(p.zone, new Date());
  const at = todayAt();
  const coupling = await p.part("Example Coupling", null);
  const seal = await p.part("Example Seal", 10);
  await p.issue(coupling.bin, 1, { work_order_id: p.job });
  await p.issue(seal.bin, 2, { work_order_id: p.job }); // EUR 20
  const fan = await p.asset("Example Fan");
  await p.issue(coupling.bin, 1, { asset_id: fan, reason: "Bench swap" });
  await p.work(at(1)); // no rate
  await p.useCurrency("USD");
  await p.spend(p.job, "7.00"); // USD 7

  const read = async (who: "admin" | "manager" | "supervisor") =>
    parseCostPageAnswer(
      await p.api(who, "GET", `${p.at}/cost-report?from=${today}&to=${today}`),
    );
  for (const who of ["admin", "manager", "supervisor"] as const) {
    const answer = await read(who);
    const posted = answer.current.postings.filter(
      ({ name }) => name === "Example Coupling",
    );
    assert.deepEqual(
      posted.map(({ amount, currency, no_cost }) => [
        Number(amount),
        currency,
        no_cost,
      ]),
      [
        [0, "EUR", true],
        [0, "EUR", true],
      ],
      who,
    );
    const view = costPage(answer, openingCostPlace);
    assert.equal(view.total, "$7");
    assert.equal(view.title, "What maintenance cost, known so far");
    assert.deepEqual(
      view.leftOut.map(({ text }) => text),
      ["€20 Example Seal is not in this total."],
    );
    assert.ok(
      view.missing.some(({ text }) => text === "2 part charges have no price"),
    );
    assert.equal(
      view.assets.find(({ name }) => name.endsWith("Example Fan"))?.gap,
      "1 part",
    );
    const said = JSON.stringify([
      view,
      costPageFile(answer, openingCostPlace),
      costCharges(answer, openingCostPlace, { by: "all" }),
      costCharges(answer, openingCostPlace, { by: "asset", key: fan }),
    ]);
    assert.doesNotMatch(said, /€\s?0(?![\d.]*[1-9])/, who);
    // Only an Admin may know that this work has no rate.
    const hint = /Example Spend Worker|Example Known Guest|hours? |no rate/i;
    if (who === "admin") assert.match(said, hint);
    else {
      // Why a Manager gets no comparison is the same whatever has a rate.
      const why = who === "manager" ? (view.withheld ?? "") : "";
      if (why)
        assert.match(
          why,
          /^Not compared with .*, because only an Admin can see whether every hour has a rate\.$/,
        );
      assert.equal(why !== "", who === "manager");
      const rest = why ? said.replaceAll(why, "") : said;
      assert.doesNotMatch(JSON.stringify(answer) + rest, hint, who);
    }
  }
});

test("the session check refuses a guest Cost, as the page does, even where labour is open", async (t) => {
  const p = await pricedFourWays(t);
  const guest = await p.invite("Example Check Guest");
  const { setting } = await p.api<{
    setting: { version: number; categories: Record<string, unknown>[] };
  }>("admin", "GET", `${p.at}/labour`);
  await p.api("admin", "PUT", `${p.at}/labour`, {
    version: setting.version,
    labour_cost_open: true,
    categories: setting.categories.map(
      ({ key, name, multiplier, retired_at }) => ({
        key,
        name,
        multiplier,
        retired: retired_at !== null,
      }),
    ),
  });
  const said = async (who: string) => {
    const reply = await p.status(who);
    assert.equal(reply.status, 204);
    return reply.headers.get("x-hum-labour");
  };
  assert.equal(await said("worker"), "cost");
  assert.equal(await said(guest), "refused");
});

test("the Cost page, a Home pin and a saved report with its files all name that currency", async (t) => {
  const p = await pricedFourWays(t); // EUR
  const today = dayIn(p.zone, new Date());
  await p.rates(1020, 1030, 1040, 1050);
  await p.useCurrency("USD");
  await p.work(); // EUR 4,140, at rates from before the change
  await p.spend(p.job, "7.00"); // USD 7

  const answer = parseCostPageAnswer(
    await p.api(
      "admin",
      "GET",
      `${p.at}/cost-report?from=${today}&to=${today}&compare=none`,
    ),
  );
  const page = costPage(answer, openingCostPlace);
  assert.equal(page.total, "$7");
  assert.deepEqual(
    page.leftOut.map(({ text }) => text),
    ["€4,140 from 4 charges is not in this total."],
  );
  const { rows } = costPageFile(answer, openingCostPlace);
  for (const amount of ["€1,020", "€1,030", "€1,040", "€1,050"])
    assert.ok(
      rows.some((row) => row.includes(amount) && row.includes("EUR")),
      amount,
    );

  const report = randomUUID();
  const plain = newReportChart(randomUUID(), "cost_total");
  assert.ok(!isReportBacklogChart(plain));
  const chart = groupReportChart(
    { ...plain, dates: { kind: "inherit" } },
    "kind",
  );
  await p.api("admin", "PUT", `${p.at}/reports/${report}`, {
    name: "Example spend",
    revision: 0,
    definition: {
      charts: [chart],
      dates: {
        period: { kind: "fixed", from: today, to: today },
        comparison: { kind: "none" },
      },
    },
  });
  const inEuros = (result: ReportResult | null | undefined) => {
    assert.ok(result);
    const { total } = projectReportChart(result);
    assert.equal(total.value, 7);
    assert.deepEqual(
      total.other_currencies?.map(({ currency, value }) => [currency, value]),
      [["EUR", 4140]],
    );
  };
  /** Reads again until Hum has made it. */
  async function ready<T extends { state: string }>(
    path: string,
    read: (body: unknown) => T,
  ) {
    for (let tries = 0; tries < 500; tries += 1) {
      const now = read(await p.api("admin", "GET", path));
      if (now.state === "ready") return now;
      assert.match(now.state, /^(running|preparing)$/);
      await sleep(10);
    }
    throw new Error("it never finished");
  }

  const pin = randomUUID();
  await p.api("admin", "PUT", `${p.at}/home-report-pins/${pin}`, {
    report_id: report,
    chart_id: chart.id,
  });
  const pinned = await p.api<{ data: { result: ReportResult } }>(
    "admin",
    "GET",
    `${p.at}/monitor/pins/${pin}`,
  );
  inEuros(pinned.data.result);

  const run = randomUUID();
  await p.api("admin", "POST", `${p.at}/report-runs`, {
    id: run,
    source: { kind: "report", report_id: report, view_id: null },
  });
  const made = await ready(`${p.at}/report-runs/${run}`, parseReportRun);
  inEuros(made.results?.[0]);
  for (const format of ["summary_csv", "detail_csv"] as const) {
    const exports = `${p.at}/report-runs/${run}/exports`;
    const { id } = parseReportExport(
      await p.api("admin", "POST", exports, {
        id: randomUUID(),
        format,
        handoff: "download",
        charts: [chart.id],
      }),
    );
    await ready(`${exports}/${id}`, parseReportExport);
    const file = await p.h.app.request(`${exports}/${id}/file`, {
      headers: p.h.bearer((await p.h.signIn(p.people.admin)).token),
    });
    assert.equal(file.status, 200);
    const lines = (await file.text()).split("\n");
    if (format === "summary_csv") {
      const total = lines.find((line) => line.includes('"Total"'));
      assert.match(total ?? "", /"Total","7","USD".*another currency: €4,140/);
    } else
      for (const amount of [1020, 1030, 1040, 1050])
        assert.ok(
          lines.some((line) => line.includes(`"${amount}","EUR","No"`)),
          `${amount}`,
        );
  }
});

test("an answer kept before work types still reads for its reader", async (t) => {
  const p = await plant(t);
  const pump = await p.asset("Example Pump");
  const job = await p.job(pump, "corrective");
  const seal = await p.part("Example Seal", 10);
  await p.spend(job, "25.00");
  await p.issue(seal.bin, 1, { asset_id: pump, reason: "Bench swap" });
  const fresh = await p.read("admin");
  const { states_missing_rates: _, ...rest } = fresh;
  const old = parseMaintenanceCost(
    JSON.parse(
      JSON.stringify({
        ...rest,
        postings: fresh.postings.map(({ work_order, ...posting }) => ({
          ...posting,
          work_order: work_order && {
            id: work_order.id,
            code: work_order.code,
          },
        })),
      }),
    ),
  );
  const seen = await p.reader.recheck(p.people.admin, p.site.id, old);
  assert.ok("postings" in seen);
  assert.deepEqual(reconciled(seen), {
    total: 35,
    asset: { [pump]: 35 },
    work_type: { direct: 10, unknown: 25 },
  });
});
