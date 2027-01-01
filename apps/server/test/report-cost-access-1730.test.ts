import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  groupReportChart,
  isReportBacklogChart,
  newReportChart,
  parseReportExport,
  parseReportRun,
  previousReportResult,
  projectReportChart,
  type ReportChart,
  type ReportResult,
  type Role,
} from "@hum/session";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** 09:00 on 15 December at the site. */
const NOW = Date.parse("2026-12-15T15:00:00.000Z");
const WORKER = "Example Access Fitter";
/** One in each period, and too long to turn up in an id or a time by chance. */
const LABOUR = ["71113.00", "93337.00"];
/** Parts issued while the site was in dollars, one in each period. */
const IN_DOLLARS = ["8.0000", "5.0000"];
const FORMATS = ["summary_csv", "detail_csv", "pdf"] as const;

let h: SyncHarness;
let site = "";
let member = "";
let chart: ReportChart;
const people = { owner: "", reader: "" };
const tokens = { owner: "", reader: "" };
type Who = keyof typeof tokens;

before(async () => {
  h = await startSyncHarness({ now: () => NOW });
  people.owner = await h.person("Example Access Owner");
  people.reader = await h.person("Example Access Reader");
  const worker = await h.person(WORKER);
  const made = await h.createSite(
    "Example Access Plant",
    [people.owner],
    ["Admin"],
    "America/Chicago",
  );
  site = made.id;
  await withActor(h.pool, h.admin, async (tx) => {
    const joined = await createRecord(tx, "site_member", {
      site_id: site,
      person_id: people.reader,
      roles: ["Manager"],
    });
    member = joined.id;
  });
  await seed(made.organisation_id, worker);
  const plain = newReportChart(randomUUID(), "cost_total");
  assert.ok(!isReportBacklogChart(plain));
  chart = groupReportChart({ ...plain, dates: { kind: "inherit" } }, "kind");
  for (const who of ["owner", "reader"] as const)
    tokens[who] = (await h.signIn(people[who])).token;
});
after(() => h?.close());

/** In each period: parts in euros and in dollars, time with a rate, and time without one. */
async function seed(organisation_id: string, worker: string) {
  const order = await withActor(h.pool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Example Line",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name: "Example Filler",
    });
    const job = await createRecord(tx, "work_order", {
      site_id: site,
      asset_id: asset.id,
      title: "Example Seal Change",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-11-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
    });
    const room = await createRecord(tx, "storeroom", {
      site_id: site,
      name: "Example Stores",
    });
    const shelf = await createRecord(tx, "storeroom_bin", {
      site_id: site,
      storeroom_id: room.id,
      name: "A1",
    });
    const part = await createRecord(tx, "part", {
      site_id: site,
      organisation_id,
      name: "Example Seal Kit",
      stock_unit: "each",
    });
    const bin = await createRecord(tx, "part_bin", {
      site_id: site,
      storeroom_id: room.id,
      bin_id: shelf.id,
      part_id: part.id,
      on_hand: "50.000",
    });
    for (const [made_at, amount] of [
      ["2026-11-10T15:00:00Z", "6.0000"],
      ["2026-11-11T15:00:00Z", IN_DOLLARS[0]],
      ["2026-12-10T15:00:00Z", "32.0000"],
      ["2026-12-11T15:00:00Z", IN_DOLLARS[1]],
    ])
      await createRecord(tx, "part_movement", {
        id: randomUUID(),
        site_id: site,
        part_id: part.id,
        part_bin_id: bin.id,
        quantity: "1.000",
        unit_cost: amount,
        amount,
        currency: "EUR",
        no_cost: false,
        made_at,
        pending: false,
        cost_centre: "Example Training",
        reason: "Practice set",
      });
    return job.id;
  });
  // Rates and currencies can't be backdated, so these go in with triggers off.
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    for (const [from, to, rate] of [
      ["2026-11-12T10:00:00Z", "2026-11-12T11:00:00Z", LABOUR[0]],
      ["2026-11-12T12:00:00Z", "2026-11-12T13:00:00Z", null],
      ["2026-12-08T10:00:00Z", "2026-12-08T11:00:00Z", LABOUR[1]],
      ["2026-12-08T12:00:00Z", "2026-12-08T13:00:00Z", null],
    ] as const) {
      const id = randomUUID();
      await client.query(
        `INSERT INTO work_order_time (id, site_id, work_order_id, person_id,
           kind, started_at, ended_at, created_by)
         VALUES ($1, $2, $3, $4, 'manual', $5, $6, $4::uuid::text)`,
        [id, site, order, worker, from, to],
      );
      if (rate)
        await client.query(
          `INSERT INTO work_order_time_cost (site_id, work_order_id, time_id,
             person_id, kind, worked_at, rate, rate_source, category_key,
             multiplier, created_by)
           VALUES ($1, $2, $3, $4, 'recorded', $5, $6, 'site_default',
             'normal', 1, $4::uuid::text)`,
          [site, order, id, worker, from, rate],
        );
    }
    await client.query(
      "UPDATE part_movement SET currency = 'USD' WHERE site_id = $1 AND amount = ANY($2::numeric[])",
      [site, IN_DOLLARS],
    );
    await client.query(
      "UPDATE audit_entry SET created_at = '2026-10-20T15:00:00Z' WHERE site_id = $1",
      [site],
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

const send = (who: Who, method: string, to: string, body?: unknown) =>
  h.app.request(`/api/sites/${site}/${to}`, {
    method,
    headers: { ...h.bearer(tokens[who]), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
async function done(who: Who, method: string, to: string, body?: unknown) {
  const res = await send(who, method, to, body);
  const text = await res.text();
  assert.ok(res.ok, `${method} ${to} ${text}`);
  return JSON.parse(text);
}
async function until<T extends { state: string }>(read: () => Promise<T>) {
  for (let tries = 0; tries < 500; tries += 1) {
    const now = await read();
    if (now.state === "ready") return now;
    assert.match(now.state, /^(running|preparing)$/);
    await sleep(10);
  }
  throw new Error("it never finished");
}
const become = (role: Role) =>
  withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", member, { roles: [role] }),
  );

async function runOf(who: Who, report: string) {
  const id = randomUUID();
  await done(who, "POST", "report-runs", {
    id,
    source: { kind: "report", report_id: report, view_id: null },
  });
  await until(async () =>
    parseReportRun(await done(who, "GET", `report-runs/${id}`)),
  );
  return id;
}
async function exported(who: Who, run: string, format: string) {
  const started = await done(who, "POST", `report-runs/${run}/exports`, {
    id: randomUUID(),
    format,
    handoff: "download",
    charts: [chart.id],
  });
  const path = `report-runs/${run}/exports/${parseReportExport(started).id}`;
  await until(async () => parseReportExport(await done(who, "GET", path)));
  return `${path}/file`;
}
async function textOf(res: Response) {
  assert.equal(res.status, 200, await res.clone().text());
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (String.fromCharCode(...bytes.slice(0, 4)) !== "%PDF")
    return new TextDecoder().decode(bytes);
  const pdf = await getDocument({ data: bytes }).promise;
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    pages.push(items.map((item) => ("str" in item ? item.str : "")).join(" "));
  }
  return pages.join(" ");
}

const figures = (result: ReportResult | null | undefined) => {
  assert.ok(result);
  const { total, groups } = projectReportChart(result);
  return {
    total: total.value,
    usd: total.other_currencies?.map(({ value }) => Number(value)),
    groups: groups.map(({ key, value }) => [key, value]),
  };
};
const bothSides = (results: readonly ReportResult[] | null | undefined) => {
  const [result] = results ?? [];
  assert.ok(result);
  return [figures(result), figures(previousReportResult(result))];
};
const MANAGER = [
  {
    total: 93369,
    usd: [5],
    groups: [
      ["labour", 93337],
      ["parts", 32],
    ],
  },
  {
    total: 71119,
    usd: [8],
    groups: [
      ["labour", 71113],
      ["parts", 6],
    ],
  },
];
const NO_LABOUR = [
  { total: 32, usd: [5], groups: [["parts", 32]] },
  { total: 6, usd: [8], groups: [["parts", 6]] },
];
/** Any trace of the time worked, its money, or that some of it had no rate. */
const HINTS =
  /Example Access Fitter|\b(71,?1(13|19|27)|93,?3(37|69|74))\b|"labour"|"time"|states_missing_rates|no_rate|no price or rate/;

it("takes labour out of both sides of a saved comparison wherever it is read, then everything", async () => {
  const report = randomUUID();
  await done("owner", "PUT", `reports/${report}`, {
    name: "Example spend",
    revision: 0,
    definition: {
      charts: [chart],
      dates: {
        period: { kind: "fixed", from: "2026-12-01", to: "2026-12-15" },
        comparison: { kind: "custom", from: "2026-11-01", to: "2026-11-15" },
      },
    },
  });
  const grant = `reports/${report}/grants/${people.reader}`;
  await done("owner", "PUT", grant, { access: "viewer" });
  const [theirs, own] = [
    await runOf("owner", report),
    await runOf("reader", report),
  ];
  const shared = randomUUID();
  const snapshot = `report-snapshots/${shared}`;
  await done("owner", "PUT", snapshot, {
    name: "Example kept spend",
    run_id: theirs,
  });
  await done("owner", "PUT", `${snapshot}/readers/${people.reader}`);
  const pin = `monitor/pins/${randomUUID()}`;
  await done("reader", "PUT", pin.replace("monitor/pins", "home-report-pins"), {
    report_id: report,
    chart_id: chart.id,
  });
  const files = new Map<string, string>();
  for (const format of FORMATS)
    files.set(format, await exported("reader", own, format));

  const pages = (run: string) => [
    `report-runs/${run}`,
    `report-runs/${run}?limit=1`,
    snapshot,
    `${snapshot}?limit=1`,
  ];
  const evidence = (run: string) =>
    [`report-runs/${run}`, snapshot].flatMap((kept) =>
      ["", "&period=previous"].map(
        (period) => `${kept}/evidence?chart=${chart.id}${period}`,
      ),
    );
  const asked = (run: string) =>
    `report-runs/${run}/explanation?chart=${chart.id}`;
  const sides = async (to: string) => {
    const body = await done("reader", "GET", to);
    return {
      text: JSON.stringify(body),
      shown: bothSides(body.results ?? body.content?.results),
    };
  };

  for (const to of pages(own)) {
    const { text, shown } = await sides(to);
    assert.deepEqual(shown, MANAGER, to);
    assert.doesNotMatch(text, /states_missing_rates|"no_cost":true/, to);
  }
  for (const [format, path] of files) {
    const text = await textOf(await send("reader", "GET", path));
    assert.match(text, HINTS, format);
    assert.doesNotMatch(text, /no price or rate/, format);
  }
  for (const to of [asked(own), pin]) {
    const text = JSON.stringify(await done("reader", "GET", to));
    assert.match(text, HINTS, to);
    assert.doesNotMatch(text, /states_missing_rates|no price or rate/, to);
  }

  await become("Supervisor");
  for (const to of pages(own)) {
    const { text, shown } = await sides(to);
    assert.deepEqual(shown, NO_LABOUR, to);
    assert.doesNotMatch(text, HINTS, to);
  }
  for (const to of [...evidence(own), asked(own), pin, "performance/cost"]) {
    const text = JSON.stringify(await done("reader", "GET", to));
    assert.doesNotMatch(text, HINTS, to);
  }
  for (const [format, path] of files) {
    const res = await send("reader", "GET", path);
    assert.ok(!res.ok, `${format} made with labour is still handed over`);
    assert.doesNotMatch(await res.text(), HINTS);
    const remade = await exported("reader", own, format);
    assert.doesNotMatch(
      await textOf(await send("reader", "GET", remade)),
      HINTS,
      format,
    );
  }
  const fresh = await runOf("reader", report);
  const { text, shown } = await sides(`report-runs/${fresh}`);
  assert.deepEqual(shown, NO_LABOUR);
  assert.doesNotMatch(text, HINTS);

  const gone = async (reads: string[]) => {
    for (const to of reads) {
      const res = await send("reader", "GET", to);
      assert.equal(res.status, 404, to);
      assert.deepEqual(await res.json(), { error: "not_found" }, to);
    }
  };
  const all = [...pages(own), ...evidence(own), asked(own), ...files.values()];
  await done("owner", "DELETE", grant);
  await gone([snapshot, ...evidence(own).filter((to) => to.includes("snap"))]);
  assert.equal((await done("reader", "GET", pin)).data.result, null);
  await done("owner", "PUT", grant, { access: "viewer" });
  await become("Requester");
  await gone([...all, pin]);
});
