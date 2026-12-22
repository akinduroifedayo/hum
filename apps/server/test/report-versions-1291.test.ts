import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import {
  groupReportChart,
  isUnresolvedReportChart,
  newReportChart,
  parseReportRun,
  parseReportVersion,
  parseReportVersions,
  parseSavedReport,
  parseSavedReportDraft,
  parseSavedReportDrafts,
  type ReportDefinition,
  type ReportDraftDefinition,
  type ReportRunSource,
  replaceReportChart,
  suggestReportReplacements,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { createBacklogService } from "../src/backlog.ts";
import { createNotificationsService } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { createPmComplianceService } from "../src/pm-compliance.ts";
import { createReportBuilderService } from "../src/report-builder.ts";
import { createReportRuns } from "../src/report-runs.ts";
import { createReportVersionsService } from "../src/report-versions.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let north = "";
let south = "";
const people = { owner: "", colleague: "" };
const tokens = { owner: "", colleague: "", admin: "" };

before(async () => {
  h = await startSyncHarness();
  people.owner = await h.person("Sample Owner");
  people.colleague = await h.person("Sample Colleague");
  const both = [people.owner, people.colleague];
  north = (await h.createSite("Example Bottling 1", both)).id;
  south = (await h.createSite("Example Bottling 2", both)).id;
  tokens.owner = (await h.signIn(people.owner)).token;
  tokens.colleague = (await h.signIn(people.colleague)).token;
  tokens.admin = (await h.signIn(h.admin)).token;
});
after(() => h?.close());

type Who = keyof typeof tokens;

async function call(
  who: Who,
  method: string,
  rest: string,
  body?: unknown,
  site = north,
) {
  const res = await h.app.request(`/api/sites/${site}/${rest}`, {
    method,
    headers: { ...h.bearer(tokens[who]), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const answers = (
  res: { status: number; body: unknown },
  status: number,
  error: string,
) => assert.deepEqual([res.status, res.body], [status, { error }]);

const byPriority = ({ charts }: ReportDefinition): ReportDefinition => ({
  charts: charts.map((chart) => groupReportChart(chart, "priority")),
});

/** Revision 1 has one chart; revision 2 groups it and has another name. */
async function twoVersions() {
  const id = randomUUID();
  const name = `First ${id}`;
  const definition: ReportDefinition = {
    charts: [newReportChart(randomUUID(), "backlog_count")],
  };
  const now = { name: `Second ${id}`, definition: byPriority(definition) };
  for (const [revision, content] of [{ name, definition }, now].entries()) {
    const res = await call("owner", "PUT", `reports/${id}`, {
      ...content,
      revision,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  }
  return { id, name, definition, now };
}

const share = async (id: string, access: "viewer" | "editor") => {
  const to = `reports/${id}/grants/${people.colleague}`;
  assert.equal((await call("owner", "PUT", to, { access })).status, 200);
};
const shareSite = async (id: string, access: "viewer" | "editor") => {
  const to = `reports/${id}/audiences`;
  const body = { audience: { kind: "site" }, access };
  assert.equal((await call("owner", "PUT", to, body)).status, 200);
};
const block = async (id: string, blocked: boolean) => {
  const to = `reports/${id}/blocks/${people.colleague}`;
  const res = await call("owner", blocked ? "PUT" : "DELETE", to);
  assert.equal(res.status, 200);
};
const versions = async (who: Who, id: string, query = "") => {
  const res = await call(who, "GET", `reports/${id}/versions${query}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parseReportVersions(res.body);
};
const restore = (
  who: Who,
  id: string,
  over: object = {},
  revision = 1,
  site = north,
) =>
  call(
    who,
    "POST",
    `reports/${id}/versions/${revision}/restore`,
    { draft_id: randomUUID(), base: 2, revision: 0, ...over },
    site,
  );
async function restored(who: Who, id: string, over: object = {}, revision = 1) {
  const res = await restore(who, id, over, revision);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parseSavedReportDraft(res.body);
}
const publish = (who: Who, draft: { id: string; revision: number }) =>
  call(who, "POST", `report-drafts/${draft.id}/publish`, {
    revision: draft.revision,
  });
const opened = async (who: Who, id: string) =>
  parseSavedReport((await call(who, "GET", `reports/${id}`)).body);

async function finishedRun(who: Who, source: object) {
  const id = randomUUID();
  const started = await call(who, "POST", "report-runs", { id, source });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 200; tries += 1) {
    const run = parseReportRun(
      (await call(who, "GET", `report-runs/${id}`)).body,
    );
    if (run.state !== "running") {
      assert.equal(run.state, "ready");
      return run;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}

it("shows who changed what and when, the newest first", async () => {
  const report = await twoVersions();
  const [chart] = report.definition.charts;
  const { versions: listed, next } = await versions("owner", report.id);
  assert.equal(next, null);
  assert.deepEqual(
    listed.map(({ at: _, ...rest }) => rest),
    [
      {
        revision: 2,
        name: report.now.name,
        by: "Sample Owner",
        changes: {
          renamed_from: report.name,
          rearranged: false,
          charts: [
            {
              id: chart?.id,
              title: null,
              change: "changed",
              settings: ["presentation", "group"],
            },
          ],
        },
      },
      { revision: 1, name: report.name, by: "Sample Owner", changes: null },
    ],
  );
  const [second, first] = listed.map(({ at }) => Date.parse(at));
  assert.ok(first !== undefined && second !== undefined && first <= second);
  const older = await versions("owner", report.id, "?before=2");
  assert.deepEqual(
    older.versions.map((v) => v.revision),
    [1],
  );
  const wrong = await call(
    "owner",
    "GET",
    `reports/${report.id}/versions?before=x`,
  );
  assert.deepEqual(
    [wrong.status, wrong.body],
    [400, { error: "bad_request", field: "revision" }],
  );
});

it("pages through a long history without a gap", async () => {
  const report = await twoVersions();
  await withActor(h.appPool, people.owner, async (tx) => {
    for (let n = 3; n <= 52; n += 1)
      await updateRecord(tx, "report", report.id, {
        name: `${n} ${report.id}`,
      });
  });
  const first = await versions("owner", report.id);
  assert.equal(first.versions.length, 50);
  assert.equal(first.next, 3);
  const rest = await versions("owner", report.id, `?before=${first.next}`);
  assert.deepEqual(
    rest.versions.map((v) => v.revision),
    [2, 1],
  );
  assert.equal(rest.next, null);
});

it("previews and restores a whole version, and viewers see it only once published", async () => {
  const report = await twoVersions();
  await share(report.id, "viewer");
  const past = await call("owner", "GET", `reports/${report.id}/versions/1`);
  assert.partialDeepStrictEqual(parseReportVersion(past.body), {
    revision: 1,
    name: report.name,
    definition: report.definition,
  });
  const preview = await finishedRun("owner", {
    kind: "version",
    report_id: report.id,
    revision: 1,
  });
  assert.equal(preview.report_id, report.id);
  assert.equal(preview.results?.[0]?.chart.group, null);

  const draft = await restored("owner", report.id);
  const { id, name, definition, now } = report;
  assert.deepEqual(
    [draft.report_id, draft.name, draft.definition],
    [id, name, definition],
  );
  assert.deepEqual(await opened("colleague", id), {
    ...now,
    id,
    revision: 2,
    access: "viewer",
  });

  assert.equal((await publish("owner", draft)).status, 200);
  assert.deepEqual(await opened("colleague", id), {
    id,
    name,
    definition,
    revision: 3,
    access: "viewer",
  });
  const { versions: listed } = await versions("owner", id);
  assert.deepEqual(
    listed.map((v) => [v.revision, v.name]),
    [
      [3, name],
      [2, now.name],
      [1, name],
    ],
  );
});

it("keeps a link to a chart working across a restore", async () => {
  const report = await twoVersions();
  const [chart] = report.definition.charts;
  assert.ok(chart?.measure === "backlog_count");
  const { id, measure, filters, dates, sort } = chart;
  const view = randomUUID();
  const saved = await call(
    "owner",
    "PUT",
    `reports/${report.id}/views/${view}`,
    {
      name: "Titles only",
      revision: 0,
      definition: {
        charts: [{ id, measure, filters, dates, sort, columns: ["status"] }],
      },
    },
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const linked = async () => {
    const run = await finishedRun("owner", {
      kind: "report",
      report_id: report.id,
      view_id: view,
    });
    const shown = run.results?.[0]?.chart;
    return [run.report_id, shown?.id, shown?.columns];
  };
  const before = await linked();
  assert.deepEqual(before, [report.id, id, ["status"]]);
  const draft = await restored("owner", report.id);
  assert.equal((await publish("owner", draft)).status, 200);
  assert.deepEqual(await linked(), before);
});

it("keeps a retired measure unresolved in a private draft until it is replaced", async () => {
  const report = await twoVersions();
  const [chart] = report.definition.charts;
  assert.ok(chart);
  await withActor(h.appPool, people.owner, async (tx) => {
    const fields = (definition: object) => ({
      definition: JSON.stringify(definition),
    });
    await updateRecord(
      tx,
      "report",
      report.id,
      fields({ charts: [{ ...chart, measure: "backlog_age" }] }),
    );
    await updateRecord(tx, "report", report.id, fields(report.now.definition));
  });
  await share(report.id, "editor");
  const live = await opened("owner", report.id);
  assert.equal(live.revision, 4);
  const past = { kind: "version", report_id: report.id, revision: 3 };
  answers(
    await call("owner", "POST", "report-runs", {
      id: randomUUID(),
      source: past,
    }),
    409,
    "chart_unresolved",
  );

  const draft = await restored("owner", report.id, { base: 4 }, 3);
  const unresolved = draft.definition.charts.find(isUnresolvedReportChart);
  assert.ok(unresolved);
  assert.equal(unresolved.id, chart.id);
  assert.equal(unresolved.unresolved.measure, "backlog_age");
  const drafts = async (who: Who) =>
    parseSavedReportDrafts((await call(who, "GET", "report-drafts")).body);
  assert.deepEqual(
    (await drafts("owner")).filter((d) => d.report_id === report.id),
    [draft],
  );
  assert.ok(
    !(await drafts("colleague")).some((d) => d.report_id === report.id),
  );
  const source = { kind: "draft", draft_id: draft.id };
  answers(await publish("owner", draft), 409, "chart_unresolved");
  answers(
    await call("owner", "POST", "report-runs", { id: randomUUID(), source }),
    409,
    "chart_unresolved",
  );
  assert.deepEqual(await opened("owner", report.id), live);

  const [replacement] = suggestReportReplacements(unresolved);
  assert.ok(replacement);
  const save = async (revision: number, definition: ReportDraftDefinition) => {
    const { report_id, base, name } = draft;
    const res = await call("owner", "PUT", `report-drafts/${draft.id}`, {
      report_id,
      base,
      name,
      revision,
      definition,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseSavedReportDraft(res.body);
  };
  const replaced = replaceReportChart(draft.definition, replacement);
  await save(1, replaced);
  const undone = await save(2, draft.definition);
  assert.deepEqual(undone.definition, draft.definition);
  const settled = await save(3, replaced);

  const preview = await finishedRun("owner", source);
  assert.equal(preview.results?.[0]?.chart.id, chart.id);
  assert.equal((await publish("owner", settled)).status, 200);
  assert.deepEqual((await opened("colleague", report.id)).definition, {
    charts: [replacement],
  });
});

it("restores under the rights held now", async () => {
  const report = await twoVersions();
  const reads = [
    `reports/${report.id}/versions`,
    `reports/${report.id}/versions/1`,
  ];
  const source = { kind: "version", report_id: report.id, revision: 1 };
  const refusedAll = async (
    who: Who,
    status: number,
    error: string,
    site = north,
  ) => {
    for (const to of reads)
      answers(await call(who, "GET", to, undefined, site), status, error);
    answers(await restore(who, report.id, {}, 1, site), status, error);
    const body = { id: randomUUID(), source };
    answers(await call(who, "POST", "report-runs", body, site), status, error);
  };
  await refusedAll("colleague", 404, "not_found");
  await refusedAll("admin", 404, "not_found");
  await refusedAll("owner", 404, "not_found", south);
  await share(report.id, "viewer");
  await refusedAll("colleague", 403, "access_refused");

  await share(report.id, "editor");
  assert.equal((await versions("colleague", report.id)).versions.length, 2);
  const draft = await restored("colleague", report.id);
  assert.equal(draft.name, report.now.name);
  assert.deepEqual(draft.definition, report.definition);

  await share(report.id, "viewer");
  answers(await publish("colleague", draft), 403, "access_refused");
  await share(report.id, "editor");
  assert.equal((await publish("colleague", draft)).status, 200);
  const [latest] = (await versions("owner", report.id)).versions;
  assert.equal(latest?.by, "Sample Colleague");
  assert.equal(latest?.changes?.renamed_from, null);

  await call(
    "owner",
    "DELETE",
    `reports/${report.id}/grants/${people.colleague}`,
  );
  await refusedAll("colleague", 404, "not_found");

  await shareSite(report.id, "editor");
  assert.equal((await versions("colleague", report.id)).versions.length, 3);
  await restored("colleague", report.id, { base: 3 });
  await block(report.id, true);
  await refusedAll("colleague", 404, "not_found");
  await block(report.id, false);
  await shareSite(report.id, "viewer");
  await refusedAll("colleague", 403, "access_refused");
});

/** The app's pool, running `change` once, right after a person's report access is read. */
function changedAfterAccess(change: () => Promise<void>): Pool {
  let waiting = true;
  const watch = <T extends Pool | PoolClient>(db: T): T =>
    new Proxy(db, {
      get(target, key) {
        if (key === "query")
          return async (text: string, values?: unknown[]) => {
            const result = await target.query(text, values);
            if (waiting && text.includes("hum_report_access")) {
              waiting = false;
              await change();
            }
            return result;
          };
        if (key === "connect")
          return async () => watch(await (target as Pool).connect());
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  return watch(h.appPool);
}

it("never shows an editor what is published after they are made a viewer", async () => {
  const reports = createReportBuilderService({ pool: h.appPool });
  const racing = async () => {
    const report = await twoVersions();
    await share(report.id, "editor");
    let changed = false;
    const pool = changedAfterAccess(async () => {
      await share(report.id, "viewer");
      await withActor(h.appPool, people.owner, (tx) =>
        updateRecord(tx, "report", report.id, { name: `Third ${report.id}` }),
      );
      changed = true;
    });
    return {
      id: report.id,
      service: createReportVersionsService({ pool, reports }),
      async settled() {
        assert.ok(changed, "the downgrade and publication landed mid-call");
        assert.equal((await opened("owner", report.id)).revision, 3);
        answers(
          await call("colleague", "GET", `reports/${report.id}/versions`),
          403,
          "access_refused",
        );
      },
    };
  };

  const list = await racing();
  const listed = await list.service.list(
    people.colleague,
    north,
    list.id,
    null,
  );
  await list.settled();
  assert.ok("versions" in listed, JSON.stringify(listed));
  assert.deepEqual(
    listed.versions.map((v) => v.revision),
    [2, 1],
  );

  const open = await racing();
  const later = await open.service.open(people.colleague, north, open.id, 3);
  await open.settled();
  assert.deepEqual(later, { error: "not_found" });

  for (const [revision, error] of [
    [3, "not_found"],
    [2, "access_refused"],
  ] as const) {
    const back = await racing();
    const draft_id = randomUUID();
    const refused = await back.service.restore(
      people.colleague,
      north,
      back.id,
      revision,
      { draft_id, base: 2, revision: 0 },
    );
    await back.settled();
    assert.deepEqual(refused, { error });
    const kept = await h.pool.query(
      "SELECT 1 FROM report_draft WHERE id = $1",
      [draft_id],
    );
    assert.equal(kept.rowCount, 0);
  }
});

for (const [how, give] of [
  ["their own grant", share],
  ["a grant to the site", shareSite],
] as const)
  it(`hides unpublished and past results from an editor made a viewer by ${how}`, async () => {
    const pool = h.appPool;
    const jobs: (() => void)[] = [];
    const runs = createReportRuns({
      pool,
      backlog: createBacklogService({ pool }),
      pmCompliance: createPmComplianceService({ pool }),
      backgroundAbove: -1,
      schedule: (job) => {
        jobs.push(job);
      },
    });
    const begin = async (source: ReportRunSource) => {
      const id = randomUUID();
      const run = await runs.start(people.colleague, north, id, source);
      assert.ok(!("error" in run), JSON.stringify(run));
      return id;
    };
    const finish = async () => {
      for (const job of jobs.splice(0)) job();
      await runs.idle();
    };
    const polled = async (id: string) =>
      (await call("colleague", "GET", `report-runs/${id}`)).status;
    const inbox = createNotificationsService({ pool });
    const notices = async (ids: string[]) => {
      await dispatchEvents(pool);
      const page = await inbox.list(people.colleague, "all", null);
      assert.ok("notifications" in page);
      return page.notifications.filter((n) => ids.includes(n.record_id));
    };

    const report = await twoVersions();
    await give(report.id, "editor");
    const past: ReportRunSource = {
      kind: "version",
      report_id: report.id,
      revision: 1,
    };
    const draft = await restored("colleague", report.id);
    const version = await begin(past);
    await finish();
    const preview = await begin({ kind: "draft", draft_id: draft.id });
    await finish();
    const live = await begin({
      kind: "report",
      report_id: report.id,
      view_id: null,
    });
    await finish();
    const all = [version, preview, live];
    for (const id of all) assert.equal(await polled(id), 200);
    const told = await notices(all);
    assert.equal(told.length, 3);

    const untold = await begin(past);
    await finish();
    const running = await begin(past);
    await give(report.id, "viewer");
    for (const id of [version, preview, untold, running]) {
      answers(
        await call("colleague", "GET", `report-runs/${id}`),
        404,
        "not_found",
      );
      answers(
        await call("colleague", "POST", `report-runs/${id}/cancel`),
        404,
        "not_found",
      );
    }
    assert.equal(await polled(live), 200);
    assert.deepEqual(await runs.start(people.colleague, north, running, past), {
      error: "access_refused",
    });

    await finish();
    const stored = await h.pool.query(
      "SELECT state, content FROM report_run WHERE id = $1",
      [running],
    );
    assert.deepEqual(stored.rows, [{ state: "failed", content: null }]);
    const left = await notices([...all, untold, running]);
    assert.deepEqual(
      left.map((n) => n.record_id),
      [live],
    );
    for (const { id, record_id } of told) {
      const notice = await inbox.get(people.colleague, id);
      assert.equal(notice !== null, record_id === live);
    }
  });

it("never restores over newer work", async () => {
  const report = await twoVersions();
  answers(await restore("owner", report.id, { base: 1 }), 409, "changed");
  answers(await restore("owner", report.id, {}, 9), 404, "not_found");
  answers(
    await call("owner", "GET", `reports/${report.id}/versions/none`),
    404,
    "not_found",
  );

  const draft = await restored("owner", report.id);
  assert.deepEqual(
    await restored("owner", report.id, { draft_id: draft.id }),
    draft,
    "a repeat after a lost answer",
  );
  answers(await restore("owner", report.id), 409, "changed");
  answers(
    await restore("owner", report.id, { draft_id: draft.id }, 2),
    409,
    "changed",
  );
  const over = { draft_id: draft.id, revision: 1 };
  const swapped = await restored("owner", report.id, over, 2);
  assert.deepEqual(
    [swapped.revision, swapped.definition],
    [2, report.now.definition],
  );

  await share(report.id, "editor");
  const theirs = await restored("colleague", report.id);
  assert.equal((await publish("colleague", theirs)).status, 200);
  const live = await opened("owner", report.id);
  answers(await publish("owner", swapped), 409, "changed");
  assert.deepEqual(await opened("owner", report.id), live);
});
