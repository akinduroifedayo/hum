import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  groupReportChart,
  newReportChart,
  parseHandoverDraft,
  parseReportHandovers,
  parseReportRun,
  parseSavedReportHandover,
  projectReportHandover,
  type ReportHandoverRun,
  readHandoverAnswer,
  type SavedReportHandover,
} from "@hum/session";
import type { AiGateway, AiSendResult } from "../src/ai.ts";
import { createAiAcceptance } from "../src/ai-acceptance.ts";
import { createApp } from "../src/app.ts";
import { createReportHandovers } from "../src/report-handover.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

let h: SyncHarness;
let app: ReturnType<typeof createApp>;
let site = "";
let south = "";
let conveyor = "";
const people = { owner: "", colleague: "" };
const tokens = { owner: "", colleague: "", admin: "" };
type Who = keyof typeof tokens;

let ready = true;
let sends: { feature: string; input: Record<string, unknown> }[] = [];
const cites = (...figures: unknown[]): AiSendResult => ({
  sent: true,
  status: 200,
  body: { figures },
});
let reply: () => Promise<AiSendResult> = async () => cites("f1");
const gateway: AiGateway = {
  ready: async () => ready,
  send(_site, feature, input) {
    sends.push({ feature, input });
    return reply();
  },
};

before(async () => {
  h = await startSyncHarness();
  people.owner = await h.person("Sample Owner");
  people.colleague = await h.person("Sample Colleague");
  const both = [people.owner, people.colleague];
  site = (await h.createSite("Example Bottling 1", both)).id;
  south = (await h.createSite("Example Bottling 2", [people.owner])).id;
  tokens.owner = (await h.signIn(people.owner)).token;
  tokens.colleague = (await h.signIn(people.colleague)).token;
  tokens.admin = (await h.signIn(h.admin)).token;
  const all = services(h.appPool);
  app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...all,
      reportHandovers: createReportHandovers({
        pool: h.appPool,
        runs: all.reportRuns,
        gateway,
      }),
    },
  });
  conveyor = await addAsset("Conveyor 04");
  await addOrder(conveyor);
  await addOrder(conveyor);
  await addOrder(await addAsset("Filler F-1"));
});
after(() => h?.close());
beforeEach(() => {
  ready = true;
  sends = [];
  reply = async () => cites("f1");
});

const addAsset = (name: string) =>
  withActor(h.appPool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: `Line of ${name}`,
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name,
    });
    return asset.id;
  });

const addOrder = (asset: string) =>
  withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "work_order", {
      id: randomUUID(),
      site_id: site,
      asset_id: asset,
      title: "Sample repair",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
    }),
  );

async function call(
  who: Who,
  method: string,
  rest: string,
  body: unknown = {},
  at = site,
) {
  const res = await app.request(`/api/sites/${at}/${rest}`, {
    method,
    headers: { ...h.bearer(tokens[who]), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
type Answer = Awaited<ReturnType<typeof call>>;
const answers = (res: Answer, status: number, error: string) =>
  assert.deepEqual([res.status, res.body], [status, { error }]);

const CHART = randomUUID();
function definition(asset: string | null = null) {
  const chart = newReportChart(CHART, "backlog_count");
  assert.ok(chart.measure === "backlog_count");
  return { charts: [{ ...chart, filters: { ...chart.filters, asset } }] };
}

async function finished(
  who: Who,
  source: object,
  at = site,
): Promise<ReportHandoverRun> {
  const id = randomUUID();
  const asked = { id, source };
  const started = await call(who, "POST", "report-runs", asked, at);
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 200; tries += 1) {
    const res = await call(who, "GET", `report-runs/${id}`, {}, at);
    const { report_id, results, state } = parseReportRun(res.body);
    if (state !== "running") {
      assert.ok(results);
      return { id, report_id, results };
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}
/** A run of a report never saved. */
const run = (asset: string | null = null, at = site) =>
  finished(
    "owner",
    { kind: "definition", name: "Handover", definition: definition(asset) },
    at,
  );

async function saveReport(
  id: string,
  revision = 0,
  asset: string | null = null,
) {
  const made = await call("owner", "PUT", `reports/${id}`, {
    name: `Report ${id}`,
    revision,
    definition: definition(asset),
  });
  assert.equal(made.status, 200, JSON.stringify(made.body));
}
const reportSource = (report_id: string) => ({
  kind: "report",
  report_id,
  view_id: null,
});
const reportRun = (id: string) => finished("owner", reportSource(id));

const asReports = (id: string, change: Record<string, unknown>) =>
  withActor(h.appPool, "system:reports", async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
    await updateRecord(tx, "report_run", id, change);
  });

const save = (who: Who, id: string, over: object = {}, at = site) =>
  call(
    who,
    "PUT",
    `report-handovers/${id}`,
    {
      report_id: null,
      run: null,
      revision: 0,
      commentary: null,
      decisions: [],
      ...over,
    },
    at,
  );
const open = (who: Who, id: string, which?: string, at = site) =>
  call(
    who,
    "GET",
    `report-handovers/${id}${which ? `?run=${which}` : ""}`,
    {},
    at,
  );
const draft = (who: Who, id: string, which: string) =>
  call(who, "POST", `report-handovers/${id}/summary`, { run: which });
const discard = (who: Who, id: string) =>
  call(who, "DELETE", `report-handovers/${id}`);

function savedFrom(res: Answer): SavedReportHandover {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parseSavedReportHandover(res.body);
}
async function started(
  over: object = {},
  who: Who = "owner",
): Promise<SavedReportHandover> {
  return savedFrom(await save(who, randomUUID(), over));
}
async function drafted(
  who: Who,
  id: string,
  which: string,
): Promise<SavedReportHandover> {
  const res = await draft(who, id, which);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const { handover } = parseHandoverDraft(res.body);
  assert.ok(handover);
  return handover;
}
const texts = (handover: SavedReportHandover, against: ReportHandoverRun) =>
  projectReportHandover(handover, against).summary?.statements.map(
    ({ checked }) => checked.text,
  );
const reasons = ({ withheld }: SavedReportHandover) =>
  withheld.map(({ reason }) => reason);
const decide = (
  line: string | undefined,
  decision: "confirmed" | "edited" | "rejected",
  note: string | null = null,
) => ({ decisions: [{ line, decision, note }] });
const changeLine = (
  line: string | undefined,
  fields: Record<string, unknown>,
  actor = people.owner,
) =>
  withActor(h.appPool, actor, (tx) =>
    updateRecord(tx, "report_handover_line", line ?? "", fields),
  );

const auditOf = async (table: string, id: string | undefined) =>
  (
    await h.pool.query<{
      action: string;
      created_by: string;
      before_value: Record<string, unknown> | null;
      after_value: Record<string, unknown>;
    }>(
      `SELECT action, created_by, before_value, after_value FROM audit_entry
       WHERE table_name = $1 AND record_id = $2 ORDER BY id`,
      [table, id],
    )
  ).rows;

async function setRoles(person: string, roles: string[]) {
  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [site, person],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
  );
}

async function sharedReport() {
  const id = randomUUID();
  await saveReport(id);
  const grant = `reports/${id}/grants/${people.colleague}`;
  const share = async () => {
    const res = await call("owner", "PUT", grant, { access: "viewer" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  await share();
  return {
    id,
    share,
    revoke: () => call("owner", "DELETE", grant),
    source: reportSource(id),
  };
}

it("saves a draft from the reader's run, and withholds it on any other", async () => {
  const whole = await run();
  const { id } = await started({ commentary: "Two people short." });
  const made = await drafted("owner", id, whole.id);
  assert.equal(made.commentary, "Two people short.");
  assert.deepEqual(texts(made, whole), ["Backlog: 3 work orders"]);
  assert.equal(made.summary[0]?.decision, "drafted");
  assert.equal(made.summary[0]?.run, whole.id);
  assert.equal(sends.length, 1);
  assert.equal(sends[0]?.feature, "ask_hum");
  assert.deepEqual(Object.keys(sends[0]?.input ?? {}).sort(), [
    "question",
    "sources",
  ]);
  assert.doesNotMatch(JSON.stringify(sends), /Sample|Conveyor|short/);

  assert.deepEqual(savedFrom(await open("owner", id, whole.id)), made);
  const withheld = async (which?: string) => {
    const res = await open("owner", id, which);
    assert.doesNotMatch(JSON.stringify(res.body), /evidence|"note"/);
    const now = savedFrom(res);
    assert.deepEqual(now.summary, []);
    assert.equal(now.commentary, "Two people short.");
    return reasons(now);
  };
  for (const other of [await run(), await run(conveyor)])
    assert.deepEqual(await withheld(other.id), ["other_report"]);
  assert.deepEqual(await withheld(), ["not_checked"]);
});

it("refuses a run of any other report as evidence, however alike the figures", async () => {
  const [mine, twin] = [randomUUID(), randomUUID()];
  await saveReport(mine);
  await saveReport(twin);
  const own = await reportRun(mine);
  const about = { report_id: mine };
  const { id } = await started(about);
  const made = await drafted("owner", id, own.id);
  const line = made.summary[0]?.id;
  const never = await started();
  const neverRun = await run();
  const neverMade = await drafted("owner", never.id, neverRun.id);
  const neverLine = neverMade.summary[0]?.id;

  const refuses = async (
    handover: string,
    which: string,
    report_id: string | null,
    of: string | undefined,
  ) => {
    for (const decision of [
      decide(of, "confirmed"),
      decide(of, "edited", "Looks right"),
    ]) {
      const over = { report_id, run: which, revision: 1, ...decision };
      answers(await save("owner", handover, over), 409, "unsupported_figure");
    }
    const opened = savedFrom(await open("owner", handover, which));
    assert.deepEqual([opened.summary, reasons(opened)], [[], ["other_report"]]);
    await assert.rejects(
      changeLine(of, { decision: "confirmed", decided_run_id: which }),
      /report_handover_other_run/,
    );
  };
  const twinRun = await reportRun(twin);
  const unsavedTwin = await run();
  for (const other of [twinRun, unsavedTwin]) {
    await refuses(id, other.id, mine, line);
    answers(await draft("owner", id, other.id), 404, "not_found");
  }
  for (const other of [twinRun, unsavedTwin])
    await refuses(never.id, other.id, null, neverLine);
  await assert.rejects(
    withActor(h.appPool, people.owner, (tx) =>
      createRecord(tx, "report_handover_line", {
        site_id: site,
        person_id: people.owner,
        handover_id: id,
        place: 2,
        run_id: twinRun.id,
        figure: "{}",
      }),
    ),
    /report_handover_other_run/,
  );

  const fresh = await reportRun(mine);
  const over = { ...about, run: fresh.id, revision: 1 };
  const confirmed = savedFrom(
    await save("owner", id, { ...over, ...decide(line, "confirmed") }),
  );
  assert.deepEqual(texts(confirmed, fresh), ["Backlog: 3 work orders"]);
});

it("refuses a saved report's line once the report's filter changes", async () => {
  const report_id = randomUUID();
  await saveReport(report_id);
  const { id } = await started({ report_id });
  const whole = await reportRun(report_id);
  const line = (await drafted("owner", id, whole.id)).summary[0]?.id;
  await saveReport(report_id, 1, conveyor);
  const filtered = await reportRun(report_id);
  for (const { id: which } of [whole, filtered]) {
    const now = savedFrom(await open("owner", id, which));
    assert.deepEqual([now.summary, reasons(now)], [[], ["outdated"]]);
    const over = { report_id, run: which, revision: 1 };
    for (const decision of [
      decide(line, "confirmed"),
      decide(line, "edited", "Looks right"),
    ])
      answers(
        await save("owner", id, { ...over, ...decision }),
        409,
        "unsupported_figure",
      );
  }

  await saveReport(report_id, 2);
  const back = savedFrom(await open("owner", id, whole.id));
  assert.deepEqual(texts(back, whole), ["Backlog: 3 work orders"]);
  await saveReport(report_id, 3, conveyor);
  const rejected = { report_id, revision: 1, ...decide(line, "rejected") };
  assert.equal((await save("owner", id, rejected)).status, 200);
});

for (const { saved, legacy } of [
  { saved: "now", legacy: false },
  { saved: "before evidence named its grouping", legacy: true },
])
  for (const [from, to] of [
    [null, "priority"],
    ["priority", null],
  ] as const)
    it(`refuses a whole figure saved ${saved} once its chart goes from ${from ?? "no"} grouping to ${to ?? "none"}`, async () => {
      const report_id = randomUUID();
      const saveGroup = async (revision: number, group: "priority" | null) => {
        const res = await call("owner", "PUT", `reports/${report_id}`, {
          name: `Report ${report_id}`,
          revision,
          definition: {
            charts: definition().charts.map((chart) =>
              groupReportChart(chart, group),
            ),
          },
        });
        assert.equal(res.status, 200, JSON.stringify(res.body));
      };
      await saveGroup(0, from);
      const first = await reportRun(report_id);
      const { id } = await started({ report_id });
      if (legacy) {
        const [chosen] = readHandoverAnswer({ figures: ["f1"] }, first) ?? [];
        assert.ok(chosen);
        const { run: run_id, evidence, ...ref } = chosen;
        await withActor(h.appPool, people.owner, (tx) =>
          createRecord(tx, "report_handover_line", {
            site_id: site,
            person_id: people.owner,
            handover_id: id,
            place: 1,
            run_id,
            figure: JSON.stringify({
              ...ref,
              evidence: { ...evidence, grouping: null },
            }),
          }),
        );
      } else await drafted("owner", id, first.id);

      const again = await reportRun(report_id);
      for (const same of [first, again]) {
        const shown = savedFrom(await open("owner", id, same.id));
        assert.deepEqual(texts(shown, same), ["Backlog: 3 work orders"]);
        assert.equal(shown.summary[0]?.evidence.grouping, from);
      }
      const line = savedFrom(await open("owner", id, first.id)).summary[0]?.id;

      await saveGroup(1, to);
      const regrouped = await reportRun(report_id);
      const now = savedFrom(await open("owner", id, regrouped.id));
      assert.deepEqual([now.summary, reasons(now)], [[], ["outdated"]]);
      for (const decision of [
        decide(line, "confirmed"),
        decide(line, "edited", "Looks right"),
      ])
        answers(
          await save("owner", id, {
            report_id,
            run: regrouped.id,
            revision: 1,
            ...decision,
          }),
          409,
          "unsupported_figure",
        );
    });

it("withholds a confirmed line from every answer once the filter changes", async () => {
  const report_id = randomUUID();
  await saveReport(report_id);
  const { id } = await started({ report_id });
  const { id: which } = await reportRun(report_id);
  const line = (await drafted("owner", id, which)).summary[0]?.id;
  const over = { report_id, run: which };
  const confirm = { ...over, revision: 1, ...decide(line, "confirmed") };
  const confirmed = savedFrom(await save("owner", id, confirm));
  assert.equal(confirmed.summary[0]?.decision, "confirmed");
  await saveReport(report_id, 1, conveyor);

  const { revision } = confirmed;
  const asked = sends.length;
  for (const handover of [
    savedFrom(await open("owner", id, which)),
    savedFrom(await save("owner", id, confirm)),
    await drafted("owner", id, which),
    savedFrom(
      await save("owner", id, { ...over, revision, commentary: "Two short." }),
    ),
  ])
    assert.deepEqual([handover.summary, reasons(handover)], [[], ["outdated"]]);
  assert.equal(sends.length, asked);
});

it("drafts nothing from a run whose report has a new filter", async () => {
  const report_id = randomUUID();
  await saveReport(report_id);
  const { id } = await started({ report_id });
  const { id: which } = await reportRun(report_id);
  const nothing = { handover: null, reason: "no_figures" };
  reply = async () => {
    await saveReport(report_id, 1, conveyor);
    return cites("f1");
  };
  assert.deepEqual((await draft("owner", id, which)).body, nothing);
  assert.equal(sends.length, 1);
  assert.deepEqual((await draft("owner", id, which)).body, nothing);
  assert.equal(sends.length, 1);
  const kept = savedFrom(await open("owner", id, which));
  assert.deepEqual([kept.summary, kept.withheld], [[], []]);
});

it("takes a run of the author's own view or draft until that changes", async () => {
  const report_id = randomUUID();
  await saveReport(report_id);
  const view_id = randomUUID();
  const draft_id = randomUUID();
  const saveView = (revision: number, asset: string | null) => {
    const charts = definition(asset).charts.map(
      ({ id, measure, filters, dates, sort, columns }) => ({
        id,
        measure,
        filters,
        dates,
        sort,
        columns,
      }),
    );
    return call("owner", "PUT", `reports/${report_id}/views/${view_id}`, {
      name: "Conveyor only",
      revision,
      definition: { charts },
    });
  };
  const saveDraft = (revision: number, asset: string | null) =>
    call("owner", "PUT", `report-drafts/${draft_id}`, {
      report_id,
      base: 1,
      name: `Report ${report_id}`,
      revision,
      definition: definition(asset),
    });
  for (const [change, source] of [
    [saveView, { kind: "report", report_id, view_id }],
    [saveDraft, { kind: "draft", draft_id }],
  ] as const) {
    const made = await change(0, conveyor);
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const { id } = await started({ report_id });
    const which = await finished("owner", source);
    const line = (await drafted("owner", id, which.id)).summary[0]?.id;
    const shown = savedFrom(await open("owner", id, which.id));
    assert.deepEqual(texts(shown, which), [
      "Backlog (filtered): 2 work orders",
    ]);

    assert.equal((await change(1, null)).status, 200);
    const now = savedFrom(await open("owner", id, which.id));
    assert.deepEqual([now.summary, reasons(now)], [[], ["outdated"]]);
    const over = { report_id, run: which.id, revision: 1 };
    answers(
      await save("owner", id, { ...over, ...decide(line, "confirmed") }),
      409,
      "unsupported_figure",
    );
  }
});

/** A saved report with its reader's own unsaved filters. */
const filteredSource = (report_id: string, asset: string | null) => ({
  kind: "filtered",
  report_id,
  filters: {
    view: {
      charts: definition(asset).charts.map(
        ({ id, measure, filters, dates, sort, columns }) => ({
          id,
          measure,
          filters,
          dates,
          sort,
          columns,
        }),
      ),
    },
    dates: null,
  },
});

it("checks a saved report's handover again under its reader's own filters", async () => {
  const report = await sharedReport();
  const about = { report_id: report.id, commentary: "Two short." };
  const whole = await finished("colleague", report.source);
  const { id } = await started(about, "colleague");
  const first = (await drafted("colleague", id, whole.id)).summary[0]?.id;

  const narrowed = await finished(
    "colleague",
    filteredSource(report.id, conveyor),
  );
  assert.equal(narrowed.report_id, report.id);
  const now = savedFrom(await open("colleague", id, narrowed.id));
  assert.deepEqual(
    [now.summary, reasons(now), now.commentary],
    [[], ["outdated"], "Two short."],
  );
  const over = { ...about, run: narrowed.id, revision: 1 };
  answers(
    await save("colleague", id, { ...over, ...decide(first, "confirmed") }),
    409,
    "unsupported_figure",
  );
  savedFrom(
    await save("colleague", id, { ...over, ...decide(first, "rejected") }),
  );

  const redone = await drafted("colleague", id, narrowed.id);
  const filtered = ["Backlog (filtered): 2 work orders"];
  assert.deepEqual(texts(redone, narrowed), filtered);
  const confirmed = savedFrom(
    await save("colleague", id, {
      ...over,
      revision: redone.revision,
      ...decide(redone.summary[0]?.id, "confirmed"),
    }),
  );
  assert.equal(confirmed.summary[0]?.decision, "confirmed");
  const again = await finished(
    "colleague",
    filteredSource(report.id, conveyor),
  );
  const same = savedFrom(await open("colleague", id, again.id));
  assert.deepEqual(texts(same, again), filtered);
  const unfiltered = savedFrom(await open("colleague", id, whole.id));
  assert.deepEqual(
    [unfiltered.summary, reasons(unfiltered)],
    [[], ["outdated"]],
  );

  await publish(
    report.id,
    { charts: [newReportChart(randomUUID(), "backlog_count")] },
    `Report ${report.id}`,
  );
  const behind = savedFrom(await open("colleague", id, narrowed.id));
  assert.deepEqual([behind.summary, reasons(behind)], [[], ["outdated"]]);
  answers(
    await call("colleague", "POST", "report-runs", {
      id: randomUUID(),
      source: filteredSource(report.id, conveyor),
    }),
    409,
    "view_outdated",
  );
});

it("takes a filtered run's report from Hum, never from the request", async () => {
  const mine = randomUUID();
  await saveReport(mine);
  const start = (who: Who, source: object, at = site) =>
    call(who, "POST", "report-runs", { id: randomUUID(), source }, at);
  answers(
    await start("colleague", filteredSource(mine, null)),
    404,
    "not_found",
  );
  answers(
    await start("owner", filteredSource(randomUUID(), null)),
    404,
    "not_found",
  );
  answers(
    await start("owner", filteredSource(mine, null), south),
    404,
    "not_found",
  );
  answers(
    await start("owner", filteredSource(mine, randomUUID())),
    409,
    "record_not_here",
  );
  for (const claimed of [
    { name: "Another report" },
    { definition: definition() },
  ])
    assert.equal(
      (await start("owner", { ...filteredSource(mine, null), ...claimed }))
        .status,
      400,
    );

  const { id } = await finished("owner", filteredSource(mine, conveyor));
  const { rows } = await h.pool.query(
    `SELECT report_id, name, published, editors_only FROM report_run
     WHERE id = $1`,
    [id],
  );
  assert.deepEqual(rows, [
    {
      report_id: mine,
      name: `Report ${mine}`,
      published: false,
      editors_only: false,
    },
  ]);
});

it("keeps a handover's lines when its filtered run is prepared again", async () => {
  const report = await sharedReport();
  const first = await finished(
    "colleague",
    filteredSource(report.id, conveyor),
  );
  const { id } = await started({ report_id: report.id }, "colleague");
  await drafted("colleague", id, first.id);

  const again = await finished("colleague", { kind: "run", run_id: first.id });
  assert.equal(again.report_id, report.id);
  const twice = await finished("colleague", { kind: "run", run_id: again.id });
  for (const repeated of [again, twice]) {
    const shown = savedFrom(await open("colleague", id, repeated.id));
    assert.deepEqual(texts(shown, repeated), [
      "Backlog (filtered): 2 work orders",
    ]);
    assert.deepEqual(reasons(shown), []);
  }

  assert.equal((await report.revoke()).status, 200);
  answers(
    await call("colleague", "POST", "report-runs", {
      id: randomUUID(),
      source: { kind: "run", run_id: again.id },
    }),
    404,
    "not_found",
  );
});

it("closes a filtered run and its handover when the report's grant goes", async () => {
  const report = await sharedReport();
  const mine = await finished("colleague", filteredSource(report.id, conveyor));
  const { id } = await started({ report_id: report.id }, "colleague");
  await drafted("colleague", id, mine.id);
  assert.equal((await report.revoke()).status, 200);
  for (const res of [
    await open("colleague", id, mine.id),
    await call("colleague", "GET", `report-runs/${mine.id}`),
    await call(
      "colleague",
      "GET",
      `report-runs/${mine.id}/evidence?chart=${CHART}&from=0&limit=10`,
    ),
  ])
    answers(res, 404, "not_found");
  await report.share();
  answers(await open("colleague", id, mine.id), 409, "run_not_ready");
});

it("withholds a line once the report's shared dates change, not its comparison", async () => {
  const report_id = randomUUID();
  const saveDates = async (revision: number, days: number, kind: string) => {
    const res = await call("owner", "PUT", `reports/${report_id}`, {
      name: `Report ${report_id}`,
      revision,
      definition: {
        ...definition(),
        dates: { period: { kind: "rolling", days }, comparison: { kind } },
      },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  await saveDates(0, 7, "none");
  const { id } = await started({ report_id });
  const which = await reportRun(report_id);
  const line = (await drafted("owner", id, which.id)).summary[0]?.id;

  await saveDates(1, 7, "full_previous");
  const compared = savedFrom(await open("owner", id, which.id));
  assert.match(
    texts(compared, which)?.[0] ?? "",
    /^Backlog, .+ to .+: 3 work orders$/,
  );

  await saveDates(2, 30, "full_previous");
  const moved = savedFrom(await open("owner", id, which.id));
  assert.deepEqual([moved.summary, reasons(moved)], [[], ["outdated"]]);
  const over = { report_id, run: which.id, revision: 1 };
  answers(
    await save("owner", id, { ...over, ...decide(line, "confirmed") }),
    409,
    "unsupported_figure",
  );
});

async function pinnedTo(
  report_id: string,
  pin: string = randomUUID(),
): Promise<string> {
  const pinned = await call("colleague", "PUT", `home-report-pins/${pin}`, {
    report_id,
    chart_id: CHART,
  });
  assert.equal(pinned.status, 200, JSON.stringify(pinned.body));
  return pin;
}
const homeRun = (...widgets: string[]) =>
  finished("colleague", { kind: "home", widgets });

/** The colleague's finished PDF of a handover, by its path. */
async function homePdf(which: string, handover: string): Promise<string> {
  const exports = `report-runs/${which}/exports`;
  const id = randomUUID();
  const asked = await call("colleague", "POST", exports, {
    id,
    format: "pdf",
    handoff: "preview",
    handover,
  });
  assert.equal(asked.status, 202, JSON.stringify(asked.body));
  let state = "preparing";
  for (let tries = 0; tries < 200 && state === "preparing"; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    state = (await call("colleague", "GET", `${exports}/${id}`)).body.state;
  }
  assert.equal(state, "ready");
  return `${exports}/${id}`;
}
const pdfStatus = async (path: string) =>
  (
    await app.request(`/api/sites/${site}/${path}/file`, {
      headers: h.bearer(tokens.colleague),
    })
  ).status;

/** Publishes the owner's next version of a report others can already open. */
async function publish(report_id: string, next: object, name: string) {
  const now = await call("owner", "GET", `reports/${report_id}`);
  assert.equal(now.status, 200, JSON.stringify(now.body));
  const path = `report-drafts/${randomUUID()}`;
  const kept = await call("owner", "PUT", path, {
    report_id,
    base: now.body.revision,
    revision: 0,
    name,
    definition: next,
  });
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  const { revision } = kept.body;
  const made = await call("owner", "POST", `${path}/publish`, { revision });
  assert.equal(made.status, 200, JSON.stringify(made.body));
}
const datedOver = (days: number, kind = "none") => ({
  ...definition(),
  dates: { period: { kind: "rolling", days }, comparison: { kind } },
});

for (const { change, next, runsAgain } of [
  { change: "its dates change", next: () => datedOver(30), runsAgain: true },
  {
    change: "its chart is taken out",
    next: () => ({
      charts: [newReportChart(randomUUID(), "backlog_count")],
    }),
    runsAgain: false,
  },
])
  it(`stops an old Home run's handover and PDF once a pinned report is published and ${change}`, async () => {
    const report = await sharedReport();
    await publish(report.id, datedOver(7), `Report ${report.id}`);
    const pin = await pinnedTo(report.id);
    const home = await homeRun(pin);
    const { id } = await started({ commentary: "Two short." }, "colleague");
    const made = await drafted("colleague", id, home.id);
    const path = await homePdf(home.id, id);

    const [chart] = definition().charts;
    const unrelated = {
      ...datedOver(7, "full_previous"),
      charts: [
        { ...chart, title: "Retitled" },
        newReportChart(randomUUID(), "backlog_hours"),
      ],
    };
    await publish(report.id, unrelated, `Renamed ${report.id}`);
    assert.deepEqual(savedFrom(await open("colleague", id, home.id)), made);
    assert.equal(await pdfStatus(path), 200);

    const racing = await started({}, "colleague");
    const nothing = { handover: null, reason: "no_figures" };
    reply = async () => {
      await publish(report.id, next(), `Renamed ${report.id}`);
      return cites("f1");
    };
    const asked = sends.length;
    for (let tries = 0; tries < 2; tries += 1) {
      const late = await draft("colleague", racing.id, home.id);
      assert.deepEqual([late.status, late.body], [200, nothing]);
    }
    assert.equal(sends.length, asked + 1);

    const line = made.summary[0]?.id;
    for (const decision of [
      decide(line, "confirmed"),
      decide(line, "edited", "Looks right"),
    ])
      answers(
        await save("colleague", id, {
          run: home.id,
          revision: 1,
          commentary: "Two short.",
          ...decision,
        }),
        409,
        "unsupported_figure",
      );
    for (const now of [
      savedFrom(await open("colleague", id, home.id)),
      await drafted("colleague", id, home.id),
    ])
      assert.deepEqual([now.summary, reasons(now)], [[], ["outdated"]]);
    answers(await call("colleague", "GET", `${path}/file`), 409, "changed");
    const again = await homePdf(home.id, id);
    const { rows } = await h.pool.query(
      "SELECT charts FROM report_export WHERE id = $1",
      [again.split("/").at(-1)],
    );
    assert.deepEqual(rows, [{ charts: [] }]);

    const old = await call("colleague", "GET", `report-runs/${home.id}`);
    assert.deepEqual(parseReportRun(old.body).results, home.results);
    if (runsAgain) {
      reply = async () => cites("f1");
      const fresh = await homeRun(pin);
      const redone = await drafted("colleague", racing.id, fresh.id);
      assert.match(
        texts(redone, fresh)?.[0] ?? "",
        /^Backlog, .+ to .+: 3 work orders$/,
      );
    } else
      answers(
        await call("colleague", "POST", "report-runs", {
          id: randomUUID(),
          source: { kind: "home", widgets: [pin] },
        }),
        404,
        "not_found",
      );
  });

it("withholds only the Home charts whose filters or pin changed", async () => {
  const report = await sharedReport();
  const pin = await pinnedTo(report.id);
  const widget = randomUUID();
  const saveWidget = async (revision: number, title: string) => {
    const made = await call("colleague", "PUT", `home-widgets/${widget}`, {
      revision,
      chart: { ...newReportChart(widget, "backlog_count"), title },
      home: ["asset"],
    });
    assert.equal(made.status, 200, JSON.stringify(made.body));
  };
  await saveWidget(0, "My backlog");
  const home = await homeRun(widget, pin);
  reply = async () => cites("f1", "f2");
  const { id } = await started({}, "colleague");
  await drafted("colleague", id, home.id);
  const shows = async (shown: string[], withheld: string[]) => {
    const now = savedFrom(await open("colleague", id, home.id));
    assert.deepEqual(
      [now.summary, now.withheld].map((lines) =>
        lines.map(({ chart }) => chart),
      ),
      [shown, withheld],
    );
    assert.deepEqual(
      reasons(now),
      withheld.map(() => "outdated"),
    );
  };
  const patch = async (path: string, filters: object) => {
    const res = await call("colleague", "PATCH", path, { filters });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  await shows([widget, pin], []);

  await saveWidget(1, "Renamed backlog");
  await pinnedTo(report.id);
  await patch("home-filters", { priority: "1" });
  await shows([widget, pin], []);

  const ownFilter = `home-report-pins/${pin}/filters`;
  await patch(ownFilter, { asset: { from: "own", value: conveyor } });
  await shows([widget], [pin]);
  await patch(ownFilter, { asset: null });
  await patch("home-filters", { asset: conveyor });
  await shows([pin], [widget]);
  await patch("home-filters", { asset: null, priority: null });
  await shows([widget, pin], []);

  const removed = await call("colleague", "DELETE", `home-pins/${pin}`);
  assert.equal(removed.status, 204);
  await shows([widget], [pin]);
});

const addWidget = async (id: string) => {
  const made = await call("colleague", "PUT", `home-widgets/${id}`, {
    revision: 0,
    chart: { ...newReportChart(id, "backlog_count"), title: "My backlog" },
    home: [],
  });
  assert.equal(made.status, 200, JSON.stringify(made.body));
};
const addPin = async (id: string) => {
  await pinnedTo((await sharedReport()).id, id);
};
const unsavedSource = async (made: object) => ({
  kind: "definition",
  name: "Conveyor only",
  definition: made,
});
const draftSource = async (made: object) => {
  const draft_id = randomUUID();
  const kept = await call("colleague", "PUT", `report-drafts/${draft_id}`, {
    report_id: randomUUID(),
    base: 0,
    revision: 0,
    name: `Draft ${draft_id}`,
    definition: made,
  });
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  return { kind: "draft", draft_id };
};

for (const { from, sourceOf } of [
  { from: "an unsaved report", sourceOf: unsavedSource },
  { from: "a draft never published", sourceOf: draftSource },
])
  for (const { on, add } of [
    { on: "report pin", add: addPin },
    { on: "widget", add: addWidget },
  ])
    it(`keeps the evidence of ${from} when a Home ${on} has its chart's id, and still withholds the Home run`, async () => {
      const shared = randomUUID();
      const charts = definition(conveyor).charts.map((chart) => ({
        ...chart,
        id: shared,
      }));
      const unsaved = await finished("colleague", await sourceOf({ charts }));
      const mine = await started({}, "colleague");
      const made = await drafted("colleague", mine.id, unsaved.id);
      const filtered = ["Backlog (filtered): 2 work orders"];
      assert.deepEqual(texts(made, unsaved), filtered);

      await add(shared);
      const home = await homeRun(shared);
      const other = await started({}, "colleague");
      const shown = await drafted("colleague", other.id, home.id);
      assert.equal(shown.summary.length, 1);
      assert.deepEqual(
        savedFrom(await open("colleague", mine.id, unsaved.id)),
        made,
      );

      const removed = await call("colleague", "DELETE", `home-pins/${shared}`);
      assert.equal(removed.status, 204);
      const stale = savedFrom(await open("colleague", other.id, home.id));
      assert.deepEqual([stale.summary, reasons(stale)], [[], ["outdated"]]);
      answers(
        await save("colleague", other.id, {
          run: home.id,
          revision: 1,
          ...decide(shown.summary[0]?.id, "confirmed"),
        }),
        409,
        "unsupported_figure",
      );

      const confirmed = savedFrom(
        await save("colleague", mine.id, {
          run: unsaved.id,
          revision: 1,
          ...decide(made.summary[0]?.id, "confirmed"),
        }),
      );
      assert.equal(confirmed.summary[0]?.decision, "confirmed");
      assert.deepEqual(texts(confirmed, unsaved), filtered);
    });

it("closes a Home run's handover evidence and PDF when a pinned report's grant goes", async () => {
  const report = await sharedReport();
  const home = await homeRun(await pinnedTo(report.id));
  assert.equal(home.report_id, null);
  const { id } = await started({ commentary: "Two short." }, "colleague");
  const made = await drafted("colleague", id, home.id);
  assert.match(texts(made, home)?.[0] ?? "", /^Backlog.*: 3 work orders$/);

  const path = await homePdf(home.id, id);

  const racing = await started({}, "colleague");
  reply = async () => {
    assert.equal((await report.revoke()).status, 200);
    return cites("f1");
  };
  answers(await draft("colleague", racing.id, home.id), 404, "not_found");
  const saved = await h.pool.query(
    "SELECT 1 FROM report_handover_line WHERE handover_id = $1",
    [racing.id],
  );
  assert.equal(saved.rowCount, 0);

  const confirm = {
    run: home.id,
    revision: 1,
    commentary: "Two short.",
    ...decide(made.summary[0]?.id, "confirmed"),
  };
  for (const res of [
    await open("colleague", id, home.id),
    await save("colleague", id, confirm),
    await call("colleague", "GET", path),
    await call("colleague", "GET", `${path}/file`),
  ])
    answers(res, 404, "not_found");
  const own = await open("colleague", id);
  assert.doesNotMatch(JSON.stringify(own.body), /evidence|work orders/);
  const kept = savedFrom(own);
  assert.deepEqual(
    [kept.summary, reasons(kept), kept.commentary],
    [[], ["not_checked"], "Two short."],
  );

  await report.share();
  answers(await open("colleague", id, home.id), 409, "run_not_ready");
});

it("refuses a run past its expiry before the sweep clears it", async () => {
  const which = await run();
  const { id } = await started();
  const line = (await drafted("owner", id, which.id)).summary[0]?.id;
  await asReports(which.id, { expires_at: new Date(Date.now() - 1000) });
  const over = { run: which.id, revision: 1, ...decide(line, "confirmed") };
  answers(await save("owner", id, over), 409, "run_not_ready");
  await assert.rejects(
    changeLine(line, { decision: "confirmed", decided_run_id: which.id }),
    /report_handover_other_run/,
  );
});

it("answers a repeated draft with the saved lines, and drafts again once they're rejected", async () => {
  const { id: which } = await run();
  const { id } = await started();
  const [one, two] = await Promise.all([
    drafted("owner", id, which),
    drafted("owner", id, which),
  ]);
  assert.deepEqual(one, two);
  const asked = sends.length;
  assert.deepEqual(await drafted("owner", id, which), one);
  assert.equal(sends.length, asked);

  const over = { revision: 1, ...decide(one.summary[0]?.id, "rejected") };
  assert.deepEqual(savedFrom(await save("owner", id, over)).summary, []);
  const again = await drafted("owner", id, which);
  assert.notEqual(again.summary[0]?.id, one.summary[0]?.id);
  assert.equal(sends.length, asked + 1);
});

it("records who confirmed, edited or rejected each line, and none of the content", async () => {
  const source = await run();
  const { id } = await started({ commentary: "Private remark" });
  const line = (await drafted("owner", id, source.id)).summary[0]?.id;
  const step = async (revision: number, over: object) =>
    savedFrom(
      await save("owner", id, {
        run: source.id,
        revision,
        commentary: "Private remark",
        ...over,
      }),
    );
  const confirmed = await step(1, decide(line, "confirmed"));
  assert.equal(confirmed.summary[0]?.decision, "confirmed");
  const note = "Still a quadrillion to clear.";
  const edited = await step(2, decide(line, "edited", note));
  assert.deepEqual(texts(edited, source), ["Backlog: 3 work orders"]);
  assert.equal(edited.summary[0]?.note, note);
  assert.deepEqual((await step(3, decide(line, "rejected"))).summary, []);

  const trail = await auditOf("report_handover_line", line);
  assert.deepEqual(
    trail.map((row) => [row.created_by, row.after_value.decision]),
    ["drafted", "confirmed", "edited", "rejected"].map((decision) => [
      people.owner,
      decision,
    ]),
  );
  for (const row of trail)
    for (const value of [row.before_value, row.after_value])
      if (value)
        assert.deepEqual(
          [value.figure, value.note],
          ["[redacted]", "[redacted]"],
        );
  const handover = await auditOf("report_handover", id);
  assert.ok(handover.length > 0);
  for (const row of handover)
    assert.equal(row.after_value.commentary, "[redacted]");
  assert.doesNotMatch(
    JSON.stringify([trail, handover]),
    /Private remark|to clear|backlog_count/,
  );

  const list = await call("admin", "GET", "audit");
  assert.equal(list.status, 200);
  assert.doesNotMatch(
    JSON.stringify(list.body),
    /Private remark|to clear|report_handover/,
  );
});

it("counts decided lines for Managers and Admins, and no undecided one", async () => {
  const at = (await h.createSite("Example Bottling 3", [people.owner])).id;
  const { id: run_id } = await run(null, at);
  const lines = await withActor(h.appPool, people.owner, async (tx) => {
    const scope = { site_id: at, person_id: people.owner };
    const handover = await createRecord(tx, "report_handover", scope);
    const made: string[] = [];
    for (const place of [1, 2, 3, 4]) {
      const line = await createRecord(tx, "report_handover_line", {
        ...scope,
        handover_id: handover.id,
        place,
        run_id,
        figure: "{}",
      });
      made.push(line.id);
    }
    return made;
  });
  const kept = async () => {
    const answer = await createAiAcceptance(h.appPool, gateway)(h.admin, at);
    assert.ok("features" in answer);
    return answer.features.find(({ feature }) => feature === "ask_hum")?.kept;
  };
  assert.equal(await kept(), null);
  const [first = "", second = "", third = ""] = lines;
  await withActor(h.appPool, people.owner, async (tx) => {
    const set = (id: string, change: Record<string, unknown>) =>
      updateRecord(tx, "report_handover_line", id, change);
    const against = { decided_run_id: run_id };
    await set(first, { decision: "confirmed", ...against });
    await set(second, { decision: "edited", note: "Rising", ...against });
    await set(third, { decision: "rejected" });
  });
  assert.deepEqual(await kept(), {
    days: 90,
    drafted: 3,
    confirmed: 1,
    edited: 1,
    cleared: 1,
  });
});

it("keeps whatever a person types out of the checked text", async () => {
  const source = await run();
  const { id } = await started();
  const made = await drafted("owner", id, source.id);
  const line = made.summary[0]?.id;
  const notes = ["Really a quadrillion", "Down by seven to {figure}", "0"];
  for (const [at, note] of notes.entries()) {
    const over = { run: source.id, revision: at + 1 };
    const res = await save("owner", id, {
      ...over,
      ...decide(line, "edited", note),
    });
    const edited = savedFrom(res);
    assert.deepEqual(edited.summary, [
      { ...made.summary[0], decision: "edited", note },
    ]);
    const shown = projectReportHandover(edited, source).summary?.statements[0];
    assert.equal(shown?.checked.text, "Backlog: 3 work orders");
    assert.deepEqual(shown?.note, {
      source: "person",
      label: "Note, not checked against the report",
      text: note,
    });
  }
});

it("repeats a save safely, never over a newer one, and keeps a rejection", async () => {
  const { id: which } = await run();
  const { id } = await started({ commentary: "First" });
  const line = (await drafted("owner", id, which)).summary[0]?.id;
  const next = {
    run: which,
    revision: 1,
    commentary: "Second",
    ...decide(line, "confirmed"),
  };
  const landed = savedFrom(await save("owner", id, next));
  assert.equal(landed.revision, 2);
  assert.deepEqual(savedFrom(await save("owner", id, next)), landed);
  answers(
    await save("owner", id, { revision: 1, commentary: "Late" }),
    409,
    "changed",
  );
  const gone = {
    revision: 2,
    commentary: "Second",
    ...decide(line, "rejected"),
  };
  assert.equal((await save("owner", id, gone)).status, 200);
  answers(await save("owner", id, { ...next, revision: 3 }), 409, "changed");
  const stray = { revision: 3, ...decide(randomUUID(), "rejected") };
  answers(await save("owner", id, stray), 404, "not_found");
});

it("discards a handover, counting its undecided lines as rejected", async () => {
  const { id: which } = await run();
  const { id } = await started({ commentary: "Gone soon" });
  const line = (await drafted("owner", id, which)).summary[0]?.id;
  assert.equal((await discard("owner", id)).status, 204);
  assert.equal((await discard("owner", id)).status, 204);
  assert.equal(
    (await auditOf("report_handover_line", line)).at(-1)?.after_value.decision,
    "rejected",
  );
  for (const res of [
    await open("owner", id, which),
    await save("owner", id, { revision: 1 }),
    await draft("owner", id, which),
  ])
    answers(res, 404, "not_found");
  const listed = await call("owner", "GET", "report-handovers");
  assert.ok(!parseReportHandovers(listed.body).some((each) => each.id === id));
});

it("keeps commentary by hand and sends nothing while AI is off", async () => {
  const { id: which } = await run();
  ready = false;
  const { id } = await started({ commentary: "Written by hand, 4 short." });
  const answer = await draft("owner", id, which);
  assert.deepEqual(
    [answer.status, answer.body],
    [200, { handover: null, reason: "ai_off" }],
  );
  assert.equal(sends.length, 0);
  const kept = savedFrom(await open("owner", id));
  assert.deepEqual(
    [kept.summary, kept.withheld, kept.commentary],
    [[], [], "Written by hand, 4 short."],
  );
});

it("saves nothing from an answer it can't support or a provider that fails", async () => {
  const { id: which } = await run();
  const { id } = await started();
  for (const [sent, reason] of [
    [cites("f1", "f9"), "unavailable"],
    [
      { sent: true, status: 200, body: { text: "Backlog fell to 7" } },
      "unavailable",
    ],
    [{ ...cites("f1"), status: 500 }, "unavailable"],
    [{ sent: false, reason: "unreachable" }, "unavailable"],
    [{ sent: false, reason: "feature_off" }, "ai_off"],
    [cites(), "no_figures"],
  ] as [AiSendResult, string][]) {
    reply = async () => sent;
    assert.deepEqual((await draft("owner", id, which)).body, {
      handover: null,
      reason,
    });
  }
  assert.deepEqual(savedFrom(await open("owner", id, which)).summary, []);
});

it("keeps a handover and a run from anyone else, any other site, and an ended run", async () => {
  const { id: which } = await run();
  const readers = ["colleague", "admin"] as const;
  const before = new Map<string, ReturnType<typeof parseReportHandovers>>();
  for (const who of readers) {
    const listed = await call(who, "GET", "report-handovers");
    before.set(who, parseReportHandovers(listed.body));
  }
  const { id } = await started({ commentary: "Mine alone" });
  for (const who of readers) {
    for (const res of [
      await open(who, id),
      await save(who, id, { commentary: "Taken over" }),
      await save(who, id, { revision: 1, commentary: "Taken over" }),
      await draft(who, id, which),
      await discard(who, id),
    ])
      answers(res, 404, "not_found");
    const listed = await call(who, "GET", "report-handovers");
    assert.deepEqual(parseReportHandovers(listed.body), before.get(who));
  }
  const theirs = await started({}, "colleague");
  answers(await draft("colleague", theirs.id, which), 404, "not_found");
  answers(await open("colleague", theirs.id, which), 404, "not_found");
  answers(await open("owner", id, undefined, south), 404, "not_found");
  answers(await save("owner", id, { revision: 1 }, south), 404, "not_found");
  answers(await open("owner", "not-an-id"), 404, "not_found");
  assert.equal((await open("owner", id, "not-an-id")).status, 400);

  const report = await sharedReport();
  const away = { report_id: report.id };
  answers(await save("owner", randomUUID(), away, south), 404, "not_found");
  answers(await save("admin", randomUUID(), away), 404, "not_found");
  answers(await save("owner", id, { ...away, revision: 1 }), 404, "not_found");

  await asReports(which, { state: "expired", content: null });
  answers(await draft("owner", id, which), 409, "run_not_ready");
  answers(await open("owner", id, which), 409, "run_not_ready");
  assert.equal(sends.length, 0);
  assert.equal(savedFrom(await open("owner", id)).commentary, "Mine alone");
});

it("closes a handover when the report's grant is taken away", async () => {
  const report = await sharedReport();
  const mine = await finished("colleague", report.source);
  const over = { report_id: report.id, commentary: "From the shared report" };
  const { id } = await started(over, "colleague");
  const line = (await drafted("colleague", id, mine.id)).summary[0]?.id;
  const unsaved = await started({}, "colleague");
  answers(await draft("colleague", unsaved.id, mine.id), 404, "not_found");

  assert.equal((await report.revoke()).status, 200);
  for (const res of [
    await open("colleague", id),
    await open("colleague", id, mine.id),
    await save("colleague", id, { ...over, revision: 1, commentary: "Late" }),
    await save("colleague", randomUUID(), over),
    await draft("colleague", id, mine.id),
    await discard("colleague", id),
  ])
    answers(res, 404, "not_found");
  const listed = await call("colleague", "GET", "report-handovers");
  assert.deepEqual(
    parseReportHandovers(listed.body).map((each) => each.id === id),
    parseReportHandovers(listed.body).map(() => false),
  );
  const confirm = { decision: "confirmed", decided_run_id: mine.id };
  await assert.rejects(
    changeLine(line, confirm, people.colleague),
    /report_handover_not_open/,
  );

  await report.share();
  answers(await open("colleague", id, mine.id), 409, "run_not_ready");
  const late = { ...over, run: mine.id, revision: 1 };
  answers(
    await save("colleague", id, { ...late, ...decide(line, "confirmed") }),
    409,
    "run_not_ready",
  );
  await assert.rejects(
    changeLine(line, confirm, people.colleague),
    /report_handover_other_run/,
  );
  const again = await finished("colleague", report.source);
  const back = savedFrom(await open("colleague", id, again.id));
  assert.deepEqual(texts(back, again), ["Backlog: 3 work orders"]);
});

it("has the database hold a handover to its author and a draft to what Hum chose", async () => {
  const { id: which } = await run();
  const { id } = await started();
  const line = (await drafted("owner", id, which)).summary[0]?.id;
  const { id: other } = await run();
  await assert.rejects(
    withActor(h.appPool, people.colleague, (tx) =>
      updateRecord(tx, "report_handover", id, { commentary: "Theirs" }),
    ),
    /report_not_owner/,
  );
  await assert.rejects(
    changeLine(line, { decision: "confirmed" }, people.colleague),
    /report_not_owner/,
  );
  const against = { decided_run_id: which };
  for (const [fields, rule] of [
    [{ figure: "{}" }, /report_handover_line_kept/],
    [{ run_id: other }, /report_handover_line_kept/],
    [{ decision: "confirmed" }, /report_handover_line_evidence/],
    [{ decision: "edited", ...against }, /report_handover_line_note/],
    [
      { decision: "confirmed", note: "Beside", ...against },
      /report_handover_line_note/,
    ],
  ] as const)
    await assert.rejects(changeLine(line, fields), rule);
  await changeLine(line, { decision: "rejected" });
  await assert.rejects(
    changeLine(line, { decision: "confirmed", ...against }),
    /report_handover_line_final/,
  );
  await assert.rejects(
    withActor(h.appPool, people.owner, (tx) =>
      createRecord(tx, "report_handover_line", {
        site_id: site,
        person_id: people.owner,
        handover_id: id,
        place: 2,
        run_id: which,
        figure: "{}",
        decision: "confirmed",
      }),
    ),
    /report_handover_line_undecided/,
  );
});

it("saves nothing when site access ends while the AI is thinking", async () => {
  const { id: which } = await run();
  const { id } = await started({ commentary: "Before" });
  reply = async () => {
    await setRoles(people.owner, ["Requester"]);
    return cites("f1");
  };
  answers(await draft("owner", id, which), 404, "not_found");
  assert.equal(sends.length, 1);
  answers(await open("owner", id), 404, "not_found");
  answers(await call("owner", "GET", "report-handovers"), 404, "not_found");
  const lines = await h.pool.query(
    "SELECT 1 FROM report_handover_line WHERE handover_id = $1",
    [id],
  );
  assert.equal(lines.rowCount, 0);
  await setRoles(people.owner, ["Viewer"]);
  assert.equal(savedFrom(await open("owner", id)).commentary, "Before");
});
