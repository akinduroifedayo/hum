import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import { dayIn } from "@hum/session";
import {
  parseSiteBreakdown,
  parseSitePerformance,
  type SiteFigure,
  type SiteFigureId,
  siteExceptions,
} from "@hum/session/site-performance";
import { createBacklogService } from "../src/backlog.ts";
import { createLabourService } from "../src/labour.ts";
import { createPmComplianceService } from "../src/pm-compliance.ts";
import { createMaintenanceCostReader } from "../src/report-cost.ts";
import { createSitePerformanceService } from "../src/site-performance.ts";
import {
  noCloseOutRequired,
  noonZone,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const HOUR = 3_600_000;
const CLOCK = new Date();
const ZONE = noonZone(CLOCK);
const MIDNIGHT = Math.floor(CLOCK.getTime() / HOUR) * HOUR - 12 * HOUR;
const at = (hour: number) => new Date(MIDNIGHT + hour * HOUR).toISOString();

let h: SyncHarness;
let site = "";
let manager = "";
let viewer = "";
let leaver = "";
let requester = "";
let outsider = "";
let job = "";
let jobCode = "";
let labourOnly = "";
const tokens = new Map<string, string>();

before(async () => {
  h = await startSyncHarness();
  manager = await h.person("Sample Manager");
  viewer = await h.person("Sample Viewer");
  leaver = await h.person("Sample Leaver");
  requester = await h.person("Sample Requester");
  outsider = await h.person("Sample Outsider");
  const worker = await h.person("Sample Worker");
  const made = await h.createSite(
    "Example Performance",
    [manager],
    ["Manager"],
    ZONE,
  );
  site = made.id;
  await h.createSite("Example Elsewhere", [outsider], ["Manager"], ZONE);
  await noCloseOutRequired(h.pool, site);
  await withActor(h.pool, h.admin, async (tx) => {
    for (const [person, role] of [
      [viewer, "Viewer"],
      [leaver, "Manager"],
      [requester, "Requester"],
      [worker, "Technician"],
    ])
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles: [role],
      });
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Example Line",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name: "Example Filler",
    });
    const order = (title: string) =>
      createRecord<RecordFields & { code: string }>(tx, "work_order", {
        site_id: site,
        asset_id: asset.id,
        title,
        status: "approved",
        work_type: "corrective",
        lead_id: worker,
        urgency: "normal",
        priority: 3,
        target_from: at(8),
        finish_by: at(18),
      });
    ({ id: job, code: jobCode } = await order("Example Seal Change"));
    labourOnly = (await order("Example Alignment")).id;
    await createRecord(tx, "asset_downtime", {
      site_id: site,
      asset_id: asset.id,
      work_order_id: job,
      stopped_at: at(2),
      restarted_at: at(4),
    });
    await updateRecord(tx, "site", site, { backlog_count_limit: 1 });
  });
  for (const person of [manager, viewer, leaver, requester, outsider, worker])
    tokens.set(person, (await h.signIn(person)).token);

  const labour = createLabourService({ pool: h.appPool });
  const rated = await labour.setRate(h.admin, site, {
    target: { kind: "site_default" },
    rate: "50.00",
    from: dayIn(ZONE, CLOCK),
  });
  assert.ok("rates" in rated, JSON.stringify(rated));
  const timed = await h.app.request(`/api/work-orders/${labourOnly}/time`, {
    method: "POST",
    headers: {
      ...h.bearer(tokens.get(worker) ?? ""),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      kind: "manual",
      started_at: at(5),
      ended_at: at(6),
    }),
  });
  assert.equal(timed.status, 201, await timed.text());
  const hired = await labour.addOtherCost(worker, job, {
    id: randomUUID(),
    description: "Example lift hire",
    amount: "30.00",
    category_key: "equipment_hire",
    receipt_media_id: null,
  });
  assert.ok("lines" in hired, JSON.stringify(hired));
});
after(() => h?.close());

const path = (measure = "") =>
  `/api/sites/${site}/performance${measure && `/${measure}`}`;
const ask = (person: string, to: string, method = "GET") =>
  h.app.request(to, {
    method,
    headers: {
      ...h.bearer(tokens.get(person) ?? ""),
      "content-type": "application/json",
    },
  });
async function read(person: string) {
  const res = await ask(person, path());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  return parseSitePerformance(await res.json());
}
async function open(person: string, measure: string) {
  const res = await ask(person, path(measure));
  assert.equal(res.status, 200);
  return parseSiteBreakdown(await res.json());
}
function shown(figures: readonly SiteFigure[], id: SiteFigureId) {
  const figure = figures.find((each) => each.id === id);
  assert.ok(figure?.state === "read", `${id} was not read`);
  return figure;
}

const setTargets = (targets: Record<string, number | string | null>) =>
  withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "site", site, targets),
  );

type Options = Parameters<typeof createSitePerformanceService>[0];
const service = (over: Partial<Options> = {}) =>
  createSitePerformanceService({
    pool: h.appPool,
    backlog: createBacklogService({ pool: h.appPool }),
    pmCompliance: createPmComplianceService({ pool: h.appPool }),
    ...over,
  });

it("answers all six measures over 30 days, with stored targets and honest gaps", async () => {
  const { figures, range } = await read(manager);
  assert.equal(range.to, dayIn(ZONE, CLOCK));
  assert.deepEqual(
    figures.map(({ id }) => id),
    [
      "pm_compliance",
      "time_to_repair",
      "time_between_stops",
      "backlog_count",
      "backlog_hours",
      "downtime",
      "cost",
    ],
  );
  assert.partialDeepStrictEqual(shown(figures, "pm_compliance"), {
    value: null,
    target: { state: "no_target_set" },
  });
  assert.partialDeepStrictEqual(shown(figures, "backlog_count"), {
    value: 2,
    target: { state: "off_target", applied: 1 },
  });
  assert.equal(shown(figures, "backlog_hours").value, null);
  assert.partialDeepStrictEqual(shown(figures, "downtime"), {
    value: 2,
    target: { state: "no_target_set" },
  });
  assert.equal(shown(figures, "time_to_repair").value, 2);
  // The site was made just now, so no earlier period is on record.
  for (const figure of figures)
    assert.equal(shown(figures, figure.id).change.state, "missing_history");
  assert.deepEqual(
    siteExceptions(figures).map(({ id }) => id),
    ["backlog_count"],
  );
});

it("gives cost with labour only to someone who may see it, and its target to nobody else", async () => {
  const full = shown((await read(manager)).figures, "cost");
  assert.partialDeepStrictEqual(full, {
    value: 80,
    target: { state: "no_target_set" },
    money: { currency: "EUR", excludes_labour: false },
  });
  const part = shown((await read(viewer)).figures, "cost");
  assert.partialDeepStrictEqual(part, {
    value: 30,
    target: null,
    money: { currency: "EUR", excludes_labour: true },
  });
  const breakdown = await open(viewer, "cost");
  assert.deepEqual(
    breakdown.groups.map(({ key }) => key),
    ["other"],
  );
  assert.deepEqual(
    breakdown.jobs.map(({ id }) => id),
    [job],
  );
  assert.deepEqual(
    (await open(manager, "cost")).jobs.map(({ id }) => id).sort(),
    [job, labourOnly].sort(),
  );

  await setTargets({ cost_target_monthly: "1.00" });
  try {
    const hidden = await read(viewer);
    assert.equal(shown(hidden.figures, "cost").target, null);
    assert.ok(!siteExceptions(hidden.figures).some(({ id }) => id === "cost"));
    const seen = await read(manager);
    assert.equal(siteExceptions(seen.figures)[0]?.id, "cost");
  } finally {
    await setTargets({ cost_target_monthly: null });
  }
});

it("ranks a reliability miss against the site's stored target", async () => {
  await setTargets({ time_to_repair_target_hours: 0.5 });
  try {
    const { figures } = await read(manager);
    assert.deepEqual(
      siteExceptions(figures).map(({ id }) => id),
      ["time_to_repair", "backlog_count"],
    );
  } finally {
    await setTargets({ time_to_repair_target_hours: null });
  }
});

it("opens the figures, their parts and the jobs behind them", async () => {
  const backlog = await open(viewer, "backlog");
  assert.equal(shown(backlog.figures, "backlog_count").value, 2);
  assert.deepEqual(
    backlog.groups.map(({ key, values }) => [key, values.backlog_count]),
    [["3", 2]],
  );
  assert.deepEqual(
    backlog.jobs.map(({ id }) => id).sort(),
    [job, labourOnly].sort(),
  );
  const downtime = await open(viewer, "downtime");
  assert.deepEqual(
    downtime.groups.map(({ values }) => values.downtime),
    [2],
  );
  assert.deepEqual(downtime.jobs, [
    { id: job, code: jobCode, title: "Example Seal Change" },
  ]);
  const compliance = await open(viewer, "pm_compliance");
  assert.deepEqual([compliance.groups, compliance.jobs], [[], []]);
  assert.equal((await ask(viewer, path("stock"))).status, 404);
});

it("writes nothing and offers no write", async () => {
  const entries = async () =>
    (
      await h.pool.query<{ count: string }>(
        "SELECT count(*) FROM audit_entry WHERE site_id = $1",
        [site],
      )
    ).rows[0]?.count;
  const recorded = await entries();
  await read(viewer);
  for (const measure of ["pm_compliance", "backlog", "downtime", "cost"])
    await open(viewer, measure);
  assert.equal(await entries(), recorded);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"])
    for (const to of [path(), path("backlog")])
      assert.equal((await ask(viewer, to, method)).status, 404);
  assert.equal(await entries(), recorded);
});

it("fails one source without the others, and never as zero", async () => {
  const answer = await service({
    reliability: {
      read: async () => {
        throw new Error("sample failure");
      },
    },
  }).read(manager, site);
  assert.ok(!("error" in answer));
  assert.deepEqual(
    answer.figures.flatMap(({ id, state }) => (state === "failed" ? [id] : [])),
    ["time_to_repair", "time_between_stops", "downtime"],
  );
  assert.equal(shown(answer.figures, "cost").value, 80);
});

async function setRole(person: string, role: string) {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, person],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles: [role] }),
  );
}

async function openLabourCost(labour_cost_open: boolean) {
  const labour = createLabourService({ pool: h.appPool });
  const setting = await labour.categories(h.admin, site);
  assert.ok("version" in setting, JSON.stringify(setting));
  const saved = await labour.saveSetting(h.admin, site, {
    version: setting.version,
    labour_cost_open,
    categories: setting.categories.map((category) => ({
      key: category.key,
      name: category.name,
      multiplier: category.multiplier,
      retired: category.retired_at !== null,
    })),
  });
  assert.ok("setting" in saved, JSON.stringify(saved));
}

/** The service, with `change` made once, straight after its first cost `step`. */
function changedAfter(step: "read" | "recheck", change: () => Promise<void>) {
  const costs = createMaintenanceCostReader({ pool: h.appPool });
  let changed = false;
  const stepped = async <T>(on: typeof step, answer: Promise<T>) => {
    const result = await answer;
    if (on === step && !changed) {
      changed = true;
      await change();
    }
    return result;
  };
  return service({
    maintenanceCost: {
      read: (...args) => stepped("read", costs.read(...args)),
      recheck: (...args) => stepped("recheck", costs.recheck(...args)),
    },
  });
}

const reductions = [
  {
    name: "a Manager made a Viewer",
    person: () => leaver,
    allow: () => setRole(leaver, "Manager"),
    reduce: () => setRole(leaver, "Viewer"),
    restore: () => setRole(leaver, "Manager"),
  },
  {
    name: "a Viewer whose site closes labour cost",
    person: () => viewer,
    allow: () => openLabourCost(true),
    reduce: () => openLabourCost(false),
    restore: () => openLabourCost(false),
  },
];
for (const { name, person, allow, reduce, restore } of reductions)
  it(`withholds labour cost from ${name} during the read`, async () => {
    await setTargets({ cost_target_monthly: "1.00" });
    try {
      await allow();
      const full = await read(person());
      assert.equal(shown(full.figures, "cost").value, 80);
      assert.equal(siteExceptions(full.figures)[0]?.id, "cost");
      const answer = await changedAfter("read", reduce).read(person(), site);
      assert.ok(!("error" in answer));
      assert.deepEqual(answer.figures, (await read(person())).figures);
      assert.partialDeepStrictEqual(shown(answer.figures, "cost"), {
        value: 30,
        target: null,
        money: { excludes_labour: true },
      });
      assert.deepEqual(
        siteExceptions(answer.figures).map(({ id }) => id),
        ["backlog_count"],
      );
      assert.deepEqual(
        answer.figures.filter(({ id }) => id !== "cost"),
        full.figures.filter(({ id }) => id !== "cost"),
      );

      for (const step of ["read", "recheck"] as const) {
        await allow();
        assert.equal((await open(person(), "cost")).jobs.length, 2);
        const parts = await changedAfter(step, reduce).breakdown(
          person(),
          site,
          "cost",
        );
        assert.ok(!("error" in parts));
        const now = await open(person(), "cost");
        assert.deepEqual({ ...parts, as_of: now.as_of }, now);
        assert.deepEqual(
          parts.groups.map(({ key }) => key),
          ["other"],
        );
        assert.deepEqual(
          parts.jobs.map(({ id }) => id),
          [job],
        );
      }
    } finally {
      await restore();
      await setTargets({ cost_target_monthly: null });
    }
  });

it("fails cost alone when its last access check fails", async () => {
  const costs = createMaintenanceCostReader({ pool: h.appPool });
  const unchecked = service({
    maintenanceCost: {
      read: costs.read,
      recheck: async () => {
        throw new Error("sample failure");
      },
    },
  });
  const answer = await unchecked.read(manager, site);
  assert.ok(!("error" in answer));
  assert.deepEqual(
    answer.figures.flatMap(({ id, state }) => (state === "failed" ? [id] : [])),
    ["cost"],
  );
  await assert.rejects(
    unchecked.breakdown(manager, site, "cost"),
    /sample failure/,
  );
});

it("answers only people who read the site, checked on each read and once more at the end", async () => {
  for (const person of [requester, outsider])
    for (const to of [path(), path("cost")])
      assert.equal((await ask(person, to)).status, 404);

  assert.equal((await ask(leaver, path())).status, 200);
  const leaving = changedAfter("read", () => setRole(leaver, "Requester"));
  assert.deepEqual(await leaving.read(leaver, site), { error: "not_found" });
  for (const to of [path(), path("downtime")])
    assert.equal((await ask(leaver, to)).status, 404);
});
