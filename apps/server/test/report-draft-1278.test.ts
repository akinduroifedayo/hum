import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  parseReportDraftReply,
  parseReportRun,
  projectReportChart,
  type ReportChart,
  type ReportDefinition,
  type ReportDraftAsk,
  type ReportRun,
} from "@hum/session";
import {
  type AiGateway,
  type AiSendResult,
  projectPayload,
} from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createReportDraftAsks } from "../src/report-draft-asks.ts";
import {
  count,
  noonZone,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const HOUR = 3_600_000;
const PRIVATE_TYPE = "Example Hidden Press";

let h: SyncHarness;
let app: ReturnType<typeof createApp>;
let site = "";
let other = "";
let pump = "";
let member = "";
let foreignAsset = "";
let token = "";
let outsider = "";

let ready = true;
let sent: Record<string, unknown>[] = [];
let answer: () => AiSendResult | Promise<AiSendResult>;

const answering =
  (body: unknown, status = 200) =>
  () => ({
    sent: true as const,
    status,
    body,
  });
const gateway: AiGateway = {
  ready: async () => ready,
  async send(_site, feature, input) {
    assert.equal(feature, "report_drafts");
    assert.ok(projectPayload(feature, input).ok);
    sent.push(input);
    return answer();
  },
};
const byDowntime = answering({
  kind: "draft",
  changes: {
    measure: "downtime",
    group: "asset",
    sort: { field: "hours", direction: "desc" },
    dates: { kind: "to_date", unit: "quarter" },
    equipment_type: "Pump",
  },
});

const asking = (
  request: string,
  over: Partial<ReportDraftAsk> = {},
): ReportDraftAsk => ({
  request,
  earlier: [],
  chart: null,
  picked: { measure: null, asset_type: null },
  ...over,
});

async function call(who: string, method: string, to: string, body?: unknown) {
  const res = await app.request(`/api/${to}`, {
    method,
    headers: { ...h.bearer(who), "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}
const ask = (body: unknown, who = token, at = site) =>
  call(who, "POST", `sites/${at}/report-drafts/ask`, body);
async function replyTo(body: unknown) {
  const res = await ask(body);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parseReportDraftReply(res.body);
}
const written = () =>
  count(
    h.pool,
    `SELECT (SELECT count(*) FROM audit_entry)
       + (SELECT count(*) FROM report) + (SELECT count(*) FROM report_draft)
       + (SELECT count(*) FROM report_run) AS n`,
  );

before(async () => {
  h = await startSyncHarness();
  const person = await h.person("Example Draft Author");
  const stranger = await h.person("Example Draft Outsider");
  const zone = noonZone();
  const here = await h.createSite("Example Drafts 1", [], [], zone);
  const there = await h.createSite("Example Drafts 2", [stranger], ["Viewer"]);
  site = here.id;
  other = there.id;
  const hour = Math.floor(Date.now() / HOUR) * HOUR;
  const at = (ago: number) => new Date(hour - ago * HOUR).toISOString();
  await withActor(h.pool, h.admin, async (tx) => {
    member = (
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles: ["Viewer"],
      })
    ).id;
    const type = async (name: string) => {
      const known = await tx.client.query<{ id: string }>(
        "SELECT id FROM asset_type WHERE organisation_id = $1 AND lower(name) = lower($2)",
        [here.organisation_id, name],
      );
      return (
        known.rows[0]?.id ??
        (
          await createRecord(tx, "asset_type", {
            organisation_id: here.organisation_id,
            name,
          })
        ).id
      );
    };
    pump = await type("Pump");
    const motor = await type("Motor");
    const hidden = await type(PRIVATE_TYPE);
    const place = async (site_id: string) =>
      (await createRecord(tx, "location", { site_id, name: "Example Line" }))
        .id;
    const line = await place(site);
    const asset = async (
      site_id: string,
      location_id: string,
      asset_type_id: string,
      name: string,
    ) =>
      (
        await createRecord(tx, "asset", {
          site_id,
          location_id,
          asset_type_id,
          name,
        })
      ).id;
    foreignAsset = await asset(
      other,
      await place(other),
      hidden,
      "Example Far",
    );
    for (const [name, kind, hours] of [
      ["Example Booster", pump, 1],
      ["Example Coolant", pump, 3],
      ["Example Drive", motor, 4],
    ] as const) {
      const asset_id = await asset(site, line, kind, name);
      const order = await createRecord(tx, "work_order", {
        site_id: site,
        asset_id,
        code: `WO-1278-${hours}`,
        title: `Repair ${name}`,
        status: "approved",
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: at(9),
        finish_by: at(1),
      });
      await createRecord(tx, "asset_downtime", {
        site_id: site,
        asset_id,
        work_order_id: order.id,
        stopped_at: at(8),
        restarted_at: at(8 - hours),
      });
    }
  });
  token = (await h.signIn(person)).token;
  outsider = (await h.signIn(stranger)).token;
  app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...services(h.appPool),
      reportDraftAsks: createReportDraftAsks({ pool: h.appPool, gateway }),
    },
  });
});
after(() => h?.close());
beforeEach(() => {
  ready = true;
  sent = [];
  answer = byDowntime;
});

async function run(
  chart: ReportChart,
  dates?: ReportDefinition["dates"],
): Promise<ReportRun> {
  const id = randomUUID();
  const started = await call(token, "POST", `sites/${site}/report-runs`, {
    id,
    source: {
      kind: "definition",
      name: "Example preview",
      definition: { charts: [chart], ...(dates && { dates }) },
    },
  });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 200; tries += 1) {
    const res = await call(token, "GET", `sites/${site}/report-runs/${id}`);
    const found = parseReportRun(res.body);
    if (found.state !== "running") return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}

it("drafts pumps by downtime, writes nothing, and runs sorted on pumps alone", async () => {
  const before = await written();
  const reply = await replyTo(asking("Pumps by downtime this quarter"));
  assert.ok(reply.kind === "draft", JSON.stringify(reply));
  assert.equal(await written(), before);
  assert.equal(sent.length, 1);
  assert.doesNotMatch(
    JSON.stringify(sent),
    /Example (Booster|Coolant|Drive|Far|Hidden Press|Draft Author)/,
  );

  // The quarter can start today, so the figures use dates that hold the stops.
  const finished = await run({
    ...reply.chart,
    dates: { kind: "days", days: 7 },
  } as ReportChart);
  const [result] = finished.results ?? [];
  assert.ok(result, finished.state);
  const shown = projectReportChart(result);
  assert.deepEqual(
    shown.groups.map(({ value }) => value),
    [3, 1],
  );
  assert.equal(shown.scope, "subset");
});

it("asks which measure matters for the worst pumps", async () => {
  const reply = await replyTo(asking("Show me the worst pumps"));
  assert.deepEqual(reply, {
    kind: "ask",
    about: "measure",
    choices: ["downtime", "time_to_repair", "time_between_stops"],
  });
});

it("never names equipment only another site has", async () => {
  answer = answering({
    kind: "draft",
    changes: { measure: "downtime", equipment_type: PRIVATE_TYPE },
  });
  const res = await ask(asking("Downtime"));
  assert.equal(res.status, 200);
  const reply = parseReportDraftReply(res.body);
  assert.ok(reply.kind === "ask" && reply.about === "equipment");
  assert.deepEqual(
    reply.choices.map(({ name }) => name),
    ["Motor", "Pump"],
  );
});

it("sends nothing while AI is off, and a hand-made chart still runs", async () => {
  ready = false;
  assert.deepEqual(await replyTo(asking("Pump downtime")), {
    kind: "none",
    reason: "ai_off",
  });
  assert.equal(sent.length, 0);

  ready = true;
  const drafted = await replyTo(asking("Pumps by downtime"));
  assert.ok(drafted.kind === "draft");
  ready = false;
  assert.equal((await run(drafted.chart)).state, "ready");
});

it("refines a chart on the report's shared dates, and runs it on pumps alone", async () => {
  const dates = {
    period: { kind: "rolling", days: 7 },
    comparison: { kind: "none" },
  } as const;
  answer = answering({
    kind: "draft",
    changes: {
      measure: "downtime",
      group: "asset",
      sort: { field: "hours", direction: "desc" },
      equipment_type: "Pump",
    },
  });
  const made = await replyTo(asking("Pumps by downtime", { dates }));
  assert.ok(made.kind === "draft", JSON.stringify(made));
  assert.deepEqual(made.chart.dates, { kind: "inherit" });

  answer = answering({ kind: "draft", changes: { presentation: "table" } });
  const table = await replyTo(
    asking("As a table", { chart: made.chart, dates }),
  );
  assert.ok(table.kind === "draft", JSON.stringify(table));
  assert.deepEqual(table.chart, { ...made.chart, presentation: "table" });

  const finished = await run(table.chart, dates);
  const [result] = finished.results ?? [];
  assert.ok(result?.source === "asset_stops", finished.state);
  assert.deepEqual(
    projectReportChart(result).groups.map(({ value }) => value),
    [3, 1],
  );
});

it("keeps historical dates, and refuses to refine them while AI is off", async () => {
  const november = {
    kind: "fixed",
    from: "2026-11-01",
    to: "2026-11-30",
  } as const;
  answer = answering({
    kind: "draft",
    changes: { measure: "downtime", dates: november, equipment_type: "Pump" },
  });
  const made = await replyTo(asking("Pump downtime in November"));
  assert.ok(made.kind === "draft", JSON.stringify(made));
  answer = answering({ kind: "draft", changes: { group: "asset" } });
  const refine = asking("By asset", { chart: made.chart });
  const grouped = await replyTo(refine);
  assert.ok(grouped.kind === "draft", JSON.stringify(grouped));
  assert.deepEqual(grouped.chart.dates, november);
  assert.deepEqual(grouped.chart.filters, made.chart.filters);

  ready = false;
  sent = [];
  assert.deepEqual(await replyTo(refine), { kind: "none", reason: "ai_off" });
  assert.equal(sent.length, 0);
  const finished = await run(grouped.chart);
  assert.equal(finished.state, "ready");
  assert.deepEqual(finished.results?.[0]?.chart.dates, november);
});

it("says drafting is unavailable for any failed or unreadable answer", async () => {
  for (const failed of [
    answering({ kind: "draft", changes: {} }, 500),
    answering("Sure! Here is your chart."),
    answering({ kind: "draft", changes: { measure: "wages" } }),
    () => ({ sent: false as const, reason: "unreachable" as const }),
    () => ({ sent: false as const, reason: "unavailable" as const }),
  ]) {
    answer = failed;
    assert.deepEqual(await replyTo(asking("Pump downtime")), {
      kind: "none",
      reason: "unavailable",
    });
  }
  answer = () => ({ sent: false, reason: "feature_off" });
  assert.deepEqual(await replyTo(asking("Pump downtime")), {
    kind: "none",
    reason: "ai_off",
  });
});

it("refuses a stranger, a foreign record and a malformed request before sending", async () => {
  const refused = await ask(asking("Pump downtime"), outsider);
  assert.deepEqual(
    [refused.status, refused.body],
    [404, { error: "not_found" }],
  );
  const drafted = await replyTo(asking("Pumps by downtime"));
  assert.ok(drafted.kind === "draft");
  sent = [];
  const foreign = await ask(
    asking("Show a table", {
      chart: {
        ...drafted.chart,
        filters: { asset: foreignAsset, asset_type: pump },
      } as ReportChart,
    }),
  );
  assert.deepEqual(
    [foreign.status, foreign.body],
    [409, { error: "record_not_here" }],
  );
  assert.equal((await ask({ request: "Pump downtime" })).status, 400);
  assert.equal(sent.length, 0);
});

it("gives nothing back once access ends while the AI is answering", async () => {
  answer = async () => {
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member, { roles: ["Requester"] }),
    );
    return byDowntime();
  };
  const res = await ask(asking("Pumps by downtime"));
  assert.deepEqual([res.status, res.body], [404, { error: "not_found" }]);
});
