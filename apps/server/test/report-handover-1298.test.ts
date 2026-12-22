import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  newReportChart,
  parseHandoverDraft,
  parseReportHandovers,
  parseReportRun,
  parseSavedReportHandover,
  projectReportHandover,
  type ReportResult,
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
): Promise<{ id: string; results: ReportResult[] }> {
  const id = randomUUID();
  const started = await call(who, "POST", "report-runs", { id, source });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 200; tries += 1) {
    const res = await call(who, "GET", `report-runs/${id}`);
    const { results, state } = parseReportRun(res.body);
    if (state !== "running") {
      assert.ok(results);
      return { id, results };
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}
const run = (asset: string | null = null) =>
  finished("owner", {
    kind: "definition",
    name: "Handover",
    definition: definition(asset),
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
const texts = (handover: SavedReportHandover, results: ReportResult[]) =>
  projectReportHandover(handover, results).summary?.statements.map(
    ({ text }) => text,
  );
const decide = (
  line: string | undefined,
  decision: "confirmed" | "edited" | "rejected",
  words: string | null = null,
) => ({ decisions: [{ line, decision, words }] });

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
  const made = await call("owner", "PUT", `reports/${id}`, {
    name: `Report ${id}`,
    revision: 0,
    definition: definition(),
  });
  assert.equal(made.status, 200, JSON.stringify(made.body));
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
    source: { kind: "report", report_id: id, view_id: null },
  };
}

it("saves a draft from the reader's run, and withholds it once the filter changes", async () => {
  const whole = await run();
  const { id } = await started({ commentary: "Two people short." });
  const made = await drafted("owner", id, whole.id);
  assert.equal(made.commentary, "Two people short.");
  assert.deepEqual(texts(made, whole.results), ["Backlog: 3 work orders"]);
  assert.equal(made.summary[0]?.decision, "drafted");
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
    assert.doesNotMatch(JSON.stringify(res.body), /basis|words/);
    const now = savedFrom(res);
    assert.deepEqual(now.summary, []);
    assert.equal(now.commentary, "Two people short.");
    return now.withheld.map(({ reason }) => reason);
  };
  const filtered = await run(conveyor);
  assert.deepEqual(await withheld(filtered.id), ["outdated"]);
  assert.deepEqual(await withheld(), ["not_checked"]);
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
  const { id: which, results } = await run();
  const { id } = await started({ commentary: "Private remark" });
  const line = (await drafted("owner", id, which)).summary[0]?.id;
  const step = async (revision: number, over: object) =>
    savedFrom(
      await save("owner", id, {
        run: which,
        revision,
        commentary: "Private remark",
        ...over,
      }),
    );
  const confirmed = await step(1, decide(line, "confirmed"));
  assert.equal(confirmed.summary[0]?.decision, "confirmed");
  const words = "Still {figure} to clear.";
  const edited = await step(2, decide(line, "edited", words));
  assert.deepEqual(texts(edited, results), ["Still 3 work orders to clear."]);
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
          [value.figure, value.words],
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
  const lines = await withActor(h.appPool, people.owner, async (tx) => {
    const scope = { site_id: at, person_id: people.owner };
    const handover = await createRecord(tx, "report_handover", scope);
    const made: string[] = [];
    for (const place of [1, 2, 3, 4]) {
      const line = await createRecord(tx, "report_handover_line", {
        ...scope,
        handover_id: handover.id,
        place,
        figure: JSON.stringify({ chart: CHART, group: null, basis: "[]" }),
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
    await set(first, { decision: "confirmed" });
    await set(second, { decision: "edited", words: "Now {figure}" });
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

it("refuses a value the results don't support, typed or outdated", async () => {
  const whole = await run();
  const filtered = await run(conveyor);
  const { id } = await started();
  const made = await drafted("owner", id, whole.id);
  const line = made.summary[0]?.id;
  for (const words of [
    "Conveyor 04 has {figure}",
    "Down by seven to {figure}",
    "Backlog fell to 7",
  ]) {
    const over = { run: whole.id, revision: 1 };
    const res = await save("owner", id, {
      ...over,
      ...decide(line, "edited", words),
    });
    assert.deepEqual(
      [res.status, res.body],
      [400, { error: "bad_request", field: "handover" }],
      words,
    );
  }
  for (const decision of [
    decide(line, "confirmed"),
    decide(line, "edited", "Now {figure}"),
  ])
    answers(
      await save("owner", id, { run: filtered.id, revision: 1, ...decision }),
      409,
      "unsupported_figure",
    );
  assert.deepEqual(savedFrom(await open("owner", id, whole.id)), made);

  const rejected = { revision: 1, ...decide(line, "rejected") };
  assert.equal((await save("owner", id, rejected)).status, 200);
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
  const { id } = await started({ commentary: "Mine alone" });
  for (const who of ["colleague", "admin"] as const) {
    for (const res of [
      await open(who, id),
      await save(who, id, { commentary: "Taken over" }),
      await save(who, id, { revision: 1, commentary: "Taken over" }),
      await draft(who, id, which),
      await discard(who, id),
    ])
      answers(res, 404, "not_found");
    const listed = await call(who, "GET", "report-handovers");
    assert.deepEqual(parseReportHandovers(listed.body), []);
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

  await withActor(h.appPool, "system:reports", async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
    await updateRecord(tx, "report_run", which, {
      state: "expired",
      content: null,
    });
  });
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
  await assert.rejects(
    withActor(h.appPool, people.colleague, (tx) =>
      updateRecord(tx, "report_handover_line", line ?? "", {
        decision: "confirmed",
      }),
    ),
    /report_handover_not_open/,
  );

  await report.share();
  answers(await open("colleague", id, mine.id), 409, "run_not_ready");
  const again = await finished("colleague", report.source);
  const back = savedFrom(await open("colleague", id, again.id));
  assert.deepEqual(texts(back, again.results), ["Backlog: 3 work orders"]);
});

it("has the database hold a handover to its author and a draft to what Hum chose", async () => {
  const { id: which } = await run();
  const { id } = await started();
  const line = (await drafted("owner", id, which)).summary[0]?.id ?? "";
  const change = (
    actor: string,
    table: string,
    record: string,
    fields: Record<string, unknown>,
  ) =>
    withActor(h.appPool, actor, (tx) =>
      updateRecord(tx, table, record, fields),
    );
  const LINES = "report_handover_line";
  await assert.rejects(
    change(people.colleague, "report_handover", id, { commentary: "Theirs" }),
    /report_not_owner/,
  );
  await assert.rejects(
    change(people.colleague, LINES, line, { decision: "confirmed" }),
    /report_not_owner/,
  );
  await assert.rejects(
    change(people.owner, LINES, line, { figure: "{}" }),
    /report_handover_line_kept/,
  );
  await assert.rejects(
    change(people.owner, LINES, line, { decision: "edited" }),
    /report_handover_line_words/,
  );
  await change(people.owner, LINES, line, { decision: "rejected" });
  await assert.rejects(
    change(people.owner, LINES, line, { decision: "confirmed" }),
    /report_handover_line_final/,
  );
  await assert.rejects(
    withActor(h.appPool, people.owner, (tx) =>
      createRecord(tx, LINES, {
        site_id: site,
        person_id: people.owner,
        handover_id: id,
        place: 2,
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
