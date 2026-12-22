import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  groupReportChart,
  newReportChart,
  parseReportActivity,
  parseReportDeletion,
  parseReportExport,
  parseReportRun,
  parseReportSnapshot,
  parseReportsAwaitingOwner,
  parseReportTransfer,
  parseSavedReport,
  parseSavedReportDraft,
  parseSavedReportDrafts,
  parseSavedReports,
  parseTrashedReport,
  parseTrashedReports,
  REPORT_TRASH_DAYS,
  type ReportDefinition,
  type ReportDependentChoice,
  startReportPages,
} from "@hum/session";
import {
  createReportTrash,
  type ReportDependentSource,
} from "../src/report-trash.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

let h: SyncHarness;
let north = "";
const people = { owner: "", reader: "" };
const tokens = { owner: "", reader: "", admin: "" };
type Who = keyof typeof tokens;

before(async () => {
  h = await startSyncHarness();
  people.owner = await h.person("Sample Owner");
  people.reader = await h.person("Sample Reader");
  north = (
    await h.createSite("Example Bottling 1", [people.owner, people.reader])
  ).id;
  tokens.owner = (await h.signIn(people.owner)).token;
  tokens.reader = (await h.signIn(people.reader)).token;
  tokens.admin = (await h.signIn(h.admin)).token;
});
after(() => h?.close());

async function call(who: Who, method: string, rest: string, body?: unknown) {
  const res = await h.app.request(`/api/sites/${north}/${rest}`, {
    method,
    headers: { ...h.bearer(tokens[who]), "content-type": "application/json" },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
type Answer = Awaited<ReturnType<typeof call>>;

const answers = (res: Answer, status: number, error: string) =>
  assert.deepEqual([res.status, res.body], [status, { error }]);
function ok(res: Answer) {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}

const plain = (): ReportDefinition => ({
  charts: [newReportChart(randomUUID(), "backlog_count")],
});
function linkingTo(report: string): ReportDefinition {
  const chart = groupReportChart(
    newReportChart(randomUUID(), "backlog_count"),
    "asset",
  );
  return {
    charts: [chart],
    pages: {
      ...startReportPages([chart], randomUUID),
      links: [{ from: chart.id, report, pass: { dates: false, filters: [] } }],
    },
  };
}
const targets = ({ definition }: { definition: ReportDefinition }) =>
  definition.pages?.links.map(({ report }) => report);

async function make(who: Who, definition = plain(), id: string = randomUUID()) {
  return parseSavedReport(
    ok(
      await call(who, "PUT", `reports/${id}`, {
        name: `Report ${id}`,
        revision: 0,
        definition,
      }),
    ),
  );
}
const share = async (
  who: Who,
  id: string,
  person: string,
  access: "viewer" | "editor",
) => ok(await call(who, "PUT", `reports/${id}/grants/${person}`, { access }));

const open = (who: Who, id: string) => call(who, "GET", `reports/${id}`);
const opened = async (who: Who, id: string) =>
  parseSavedReport(ok(await open(who, id)));
const preview = async (who: Who, id: string) =>
  parseReportDeletion(ok(await call(who, "GET", `reports/${id}/dependents`)));
const trash = (
  who: Who,
  id: string,
  choices: readonly ReportDependentChoice[] = [],
  revision = 1,
) => call(who, "POST", `reports/${id}/trash`, { revision, choices });
const restore = (who: Who, id: string) =>
  call(who, "POST", `report-trash/${id}/restore`);
const trashOf = async (who: Who) =>
  parseTrashedReports(ok(await call(who, "GET", "report-trash"))).map(
    ({ id }) => id,
  );
async function setRoles(person: string, roles: string[]) {
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [north, person],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", rows[0]?.id ?? "", { roles }),
  );
}

it("shows the links a deletion affects, and nothing about hidden ones", async () => {
  const report = await make("owner");
  await share("owner", report.id, people.reader, "viewer");
  const mine = await make("owner", linkingTo(report.id));
  const theirs = await make("reader", linkingTo(report.id));
  assert.deepEqual(await preview("owner", report.id), {
    revision: 1,
    dependents: [
      {
        kind: "link",
        id: mine.id,
        name: mine.name,
        actions: ["leave", "replace", "copy", "remove"],
      },
    ],
  });

  await share("reader", theirs.id, people.owner, "viewer");
  const seen = await preview("owner", report.id);
  assert.deepEqual(
    seen.dependents.find(({ id }) => id === theirs.id),
    { kind: "link", id: theirs.id, name: theirs.name, actions: ["leave"] },
  );

  const asked = `reports/${report.id}/dependents`;
  answers(await call("reader", "GET", asked), 403, "access_refused");
  answers(await call("admin", "GET", asked), 404, "not_found");
  answers(await trash("reader", report.id), 403, "access_refused");
  answers(await trash("admin", report.id), 404, "not_found");
});

it("replaces, copies or removes each link as the report goes to the trash", async () => {
  const report = await make("owner");
  const other = await make("owner");
  const replaced = await make("owner", linkingTo(report.id));
  const removed = await make("owner", linkingTo(report.id));
  const copied = [
    await make("owner", linkingTo(report.id)),
    await make("owner", linkingTo(report.id)),
  ];
  const left = await make("owner", linkingTo(report.id));
  const name = `Copy of ${report.id}`;
  const choices: ReportDependentChoice[] = [
    { kind: "link", id: replaced.id, action: "replace", report: other.id },
    { kind: "link", id: removed.id, action: "remove" },
    ...copied.map(
      ({ id }) => ({ kind: "link", id, action: "copy", name }) as const,
    ),
    { kind: "link", id: left.id, action: "leave" },
  ];
  const gone = parseTrashedReport(ok(await trash("owner", report.id, choices)));
  assert.equal(gone.id, report.id);
  assert.deepEqual(
    parseTrashedReport(ok(await trash("owner", report.id, choices))),
    gone,
    "a repeat answers the same",
  );
  answers(await open("owner", report.id), 404, "not_found");

  assert.deepEqual(targets(await opened("owner", replaced.id)), [other.id]);
  assert.deepEqual(targets(await opened("owner", removed.id)), []);
  const { reports } = ok(await call("owner", "GET", "reports"));
  const copies = parseSavedReports({ reports }).filter((r) => r.name === name);
  assert.equal(copies.length, 1);
  const [copy] = copies;
  assert.ok(copy);
  assert.notEqual(
    copy.definition.charts[0]?.id,
    report.definition.charts[0]?.id,
  );
  for (const { id } of copied)
    assert.deepEqual(targets(await opened("owner", id)), [copy.id]);

  assert.deepEqual(targets(await opened("owner", left.id)), [report.id]);
  ok(await restore("owner", report.id));
  assert.deepEqual(targets(await opened("owner", left.id)), [report.id]);
  assert.deepEqual(targets(await opened("owner", replaced.id)), [other.id]);
});

it("changes nothing when a choice is stale or refused", async () => {
  const report = await make("owner");
  const first = await make("owner", linkingTo(report.id));
  const theirs = await make("reader", linkingTo(report.id));
  await share("reader", theirs.id, people.owner, "viewer");
  const hidden = await make("reader");
  const unrelated = await make("owner");
  const leave = (id: string) =>
    ({ kind: "link", id, action: "leave" }) as const;
  const seen = [leave(first.id), leave(theirs.id)];

  answers(await trash("owner", report.id), 409, "changed");
  answers(await trash("owner", report.id, seen, 2), 409, "changed");
  answers(
    await trash("owner", report.id, [...seen, leave(unrelated.id)]),
    409,
    "changed",
  );
  answers(
    await trash("owner", report.id, [
      leave(first.id),
      { kind: "link", id: theirs.id, action: "remove" },
    ]),
    403,
    "access_refused",
  );
  for (const to of [hidden.id, report.id, randomUUID()])
    answers(
      await trash("owner", report.id, [
        { kind: "link", id: first.id, action: "replace", report: to },
        leave(theirs.id),
      ]),
      409,
      "replacement_refused",
    );

  const second = await make("owner", linkingTo(report.id));
  const name = `Rolled back ${report.id}`;
  const copyThen = (last: ReportDependentChoice) =>
    trash("owner", report.id, [
      { kind: "link", id: first.id, action: "copy", name },
      last,
      leave(theirs.id),
    ]);
  answers(
    await copyThen({
      kind: "link",
      id: second.id,
      action: "replace",
      report: hidden.id,
    }),
    409,
    "replacement_refused",
  );
  answers(
    await copyThen({
      kind: "link",
      id: second.id,
      action: "copy",
      name: unrelated.name,
    }),
    409,
    "name_taken",
  );
  const { reports } = ok(await call("owner", "GET", "reports"));
  assert.ok(!parseSavedReports({ reports }).some((r) => r.name === name));
  assert.deepEqual(await opened("owner", first.id), first);
  assert.deepEqual(await opened("owner", report.id), report);
});

it("refuses a replacement that can't take what the link passes", async () => {
  const report = await make("owner");
  const chart = groupReportChart(
    newReportChart(randomUUID(), "backlog_count"),
    "priority",
  );
  const linking = await make("owner", {
    charts: [chart],
    pages: {
      ...startReportPages([chart], randomUUID),
      links: [
        {
          from: chart.id,
          report: report.id,
          pass: { dates: false, filters: [] },
        },
      ],
    },
  });
  const compliance = await make("owner", {
    charts: [newReportChart(randomUUID(), "pm_compliance")],
  });
  answers(
    await trash("owner", report.id, [
      {
        kind: "link",
        id: linking.id,
        action: "replace",
        report: compliance.id,
      },
    ]),
    409,
    "replacement_refused",
  );
});

it("lets an editor of a shared report change its link", async () => {
  const report = await make("owner");
  const theirs = await make("reader", linkingTo(report.id));
  await share("reader", theirs.id, people.owner, "editor");
  ok(
    await trash("owner", report.id, [
      { kind: "link", id: theirs.id, action: "remove" },
    ]),
  );
  const now = await opened("reader", theirs.id);
  assert.deepEqual([now.revision, targets(now)], [2, []]);
});

it("keeps trash through day 29 and ends it exactly at its expiry", async () => {
  const report = await make("owner");
  ok(await trash("owner", report.id));
  await withActor(h.pool, people.owner, (tx) =>
    tx.client.query("UPDATE report SET deleted_at = $2 WHERE id = $1", [
      report.id,
      "2026-12-01T08:00:00.285999Z",
    ]),
  );
  const start = Date.parse("2026-12-01T08:00:00.285Z");
  const at = (days: number, ms = 0) =>
    createReportTrash({
      pool: h.appPool,
      now: () => start + days * DAY_MS + ms,
    });
  const listed = async (service: ReturnType<typeof at>) => {
    const res = await service.list(people.owner, north);
    assert.ok("trashed" in res);
    return res.trashed.find(({ id }) => id === report.id);
  };

  const shown = {
    id: report.id,
    name: report.name,
    deleted_at: new Date(start).toISOString(),
    expires_at: new Date(start + REPORT_TRASH_DAYS * DAY_MS).toISOString(),
  };
  assert.deepEqual(await listed(at(29)), shown);
  assert.deepEqual(await listed(at(30, -1)), shown);
  for (const late of [at(30), at(30, 1), at(31)]) {
    assert.equal(await listed(late), undefined);
    assert.deepEqual(await late.restore(people.owner, north, report.id), {
      error: "not_found",
    });
  }
  const back = await at(30, -1).restore(people.owner, north, report.id);
  assert.ok(!("error" in back));
  assert.deepEqual(back.definition, report.definition);
  assert.deepEqual(await opened("owner", report.id), back);
  assert.equal(await listed(at(0)), undefined);
});

it("restores for its owner alone, under the permissions of that moment", async () => {
  const report = await make("owner");
  await share("owner", report.id, people.reader, "viewer");
  ok(await trash("owner", report.id));
  assert.ok((await trashOf("owner")).includes(report.id));
  for (const who of ["reader", "admin"] as const) {
    answers(await open(who, report.id), 404, "not_found");
    assert.deepEqual(await trashOf(who), []);
    answers(await restore(who, report.id), 404, "not_found");
  }

  await setRoles(people.owner, ["Requester"]);
  answers(await call("owner", "GET", "report-trash"), 404, "not_found");
  answers(await restore("owner", report.id), 404, "not_found");
  await setRoles(people.owner, ["Viewer"]);

  await setRoles(people.reader, ["Requester"]);
  const back = parseSavedReport(ok(await restore("owner", report.id)));
  assert.deepEqual(
    parseSavedReport(ok(await restore("owner", report.id))),
    back,
    "a repeat answers the same",
  );
  answers(await open("reader", report.id), 404, "not_found");
  await setRoles(people.reader, ["Viewer"]);
  assert.equal((await opened("reader", report.id)).access, "viewer");
  answers(await restore("reader", report.id), 404, "not_found");
});

it("won't restore over a name in use", async () => {
  const report = await make("owner");
  ok(await trash("owner", report.id));
  const holder = await make("owner");
  const rename = (name: string, revision: number) =>
    call("owner", "PUT", `reports/${holder.id}`, {
      name,
      revision,
      definition: holder.definition,
    });
  ok(await rename(report.name, 1));
  answers(await restore("owner", report.id), 409, "name_taken");
  ok(await rename(holder.name, 2));
  ok(await restore("owner", report.id));
});

it("brings back open drafts without a false conflict, and ends old results", async () => {
  const report = await make("owner");
  await share("owner", report.id, people.reader, "viewer");
  const draft = parseSavedReportDraft(
    ok(
      await call("owner", "PUT", `report-drafts/${randomUUID()}`, {
        report_id: report.id,
        base: 1,
        revision: 0,
        name: report.name,
        definition: linkingTo(randomUUID()),
      }),
    ),
  );
  const run = randomUUID();
  const started = await call("reader", "POST", "report-runs", {
    id: run,
    source: { kind: "report", report_id: report.id, view_id: null },
  });
  assert.equal(started.status, 202);
  const read = async () =>
    parseReportRun(ok(await call("reader", "GET", `report-runs/${run}`)));
  for (let tries = 0; (await read()).state === "running"; tries += 1) {
    assert.ok(tries < 200, "the run never finished");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal((await read()).state, "ready");

  ok(await trash("owner", report.id));
  answers(await call("reader", "GET", `report-runs/${run}`), 404, "not_found");
  const stored = await h.pool.query(
    "SELECT state, content FROM report_run WHERE id = $1",
    [run],
  );
  assert.deepEqual(stored.rows, [{ state: "expired", content: null }]);
  const drafts = async () =>
    parseSavedReportDrafts(ok(await call("owner", "GET", "report-drafts")))
      .filter((each) => each.report_id === report.id)
      .map(({ id }) => id);
  assert.deepEqual(await drafts(), []);
  const publish = () =>
    call("owner", "POST", `report-drafts/${draft.id}/publish`, { revision: 1 });
  answers(await publish(), 404, "not_found");

  ok(await restore("owner", report.id));
  assert.equal((await read()).state, "expired");
  assert.deepEqual(await drafts(), [draft.id]);
  const published = parseSavedReport(ok(await publish()));
  assert.deepEqual(published.definition, draft.definition);
});

async function untilReady(read: () => Promise<{ state: string }>) {
  for (let tries = 0; tries < 200; tries += 1) {
    const { state } = await read();
    if (state === "ready") return;
    assert.ok(state === "running" || state === "preparing", state);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("it never finished");
}

it("closes every saved link while in the trash, and keeps a block after restoring", async () => {
  const report = await make("owner");
  await share("owner", report.id, people.reader, "editor");
  const chart = report.definition.charts[0]?.id ?? "";
  const runId = randomUUID();
  const run = `report-runs/${runId}`;
  const started = await call("reader", "POST", "report-runs", {
    id: runId,
    source: { kind: "report", report_id: report.id, view_id: null },
  });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  await untilReady(async () =>
    parseReportRun(ok(await call("reader", "GET", run))),
  );
  const file = randomUUID();
  const exporting = await call("reader", "POST", `${run}/exports`, {
    id: file,
    format: "summary_csv",
    handoff: "download",
    charts: [chart],
  });
  assert.equal(exporting.status, 202, JSON.stringify(exporting.body));
  const exported = `${run}/exports/${file}`;
  await untilReady(async () =>
    parseReportExport(ok(await call("reader", "GET", exported))),
  );
  const snapshot = `report-snapshots/${randomUUID()}`;
  const kept = parseReportSnapshot(
    ok(
      await call("reader", "PUT", snapshot, {
        name: "Before deletion",
        run_id: runId,
      }),
    ),
  );

  const closed = async () => {
    for (const link of [
      `reports/${report.id}`,
      `reports/${report.id}/views`,
      `reports/${report.id}/versions`,
      `reports/${report.id}/versions/1`,
      `reports/${report.id}/snapshots`,
      run,
      `${run}/evidence?chart=${chart}`,
      exported,
      `${exported}/file`,
      snapshot,
      `${snapshot}/evidence?chart=${chart}`,
      `${snapshot}/readers`,
    ])
      answers(await call("reader", "GET", link), 404, "not_found");
    answers(
      await call("reader", "POST", `reports/${report.id}/versions/1/restore`, {
        draft_id: randomUUID(),
        base: 1,
        revision: 0,
      }),
      404,
      "not_found",
    );
    for (const source of [
      { kind: "report", report_id: report.id, view_id: null },
      { kind: "version", report_id: report.id, revision: 1 },
    ])
      answers(
        await call("reader", "POST", "report-runs", {
          id: randomUUID(),
          source,
        }),
        404,
        "not_found",
      );
  };

  ok(await trash("owner", report.id));
  await closed();
  for (const rest of ["sharing", "grants", "versions"])
    answers(
      await call("owner", "GET", `reports/${report.id}/${rest}`),
      404,
      "not_found",
    );

  const back = parseSavedReport(ok(await restore("owner", report.id)));
  assert.equal((await opened("reader", report.id)).access, "editor");
  const ended = parseReportRun(ok(await call("reader", "GET", run)));
  assert.deepEqual([ended.state, ended.results], ["expired", null]);
  answers(
    await call("reader", "GET", `${exported}/file`),
    409,
    "run_not_ready",
  );
  assert.deepEqual(
    parseReportSnapshot(ok(await call("reader", "GET", snapshot))),
    kept,
  );

  ok(
    await call("owner", "PUT", `reports/${report.id}/blocks/${people.reader}`),
  );
  await closed();
  ok(await trash("owner", report.id, [], back.revision));
  ok(await restore("owner", report.id));
  await closed();
});

it("never transfers or names a trashed report, and leaves trash with the owner of the moment", async () => {
  const report = await make("owner");
  const transfer = () =>
    call("admin", "PUT", `report-transfers/${report.id}`, {
      person_id: people.reader,
    });
  const waits = async () =>
    parseReportsAwaitingOwner(
      ok(await call("admin", "GET", "report-transfers")),
    ).some(({ report_id }) => report_id === report.id);

  ok(await trash("owner", report.id));
  await setRoles(people.owner, ["Requester"]);
  answers(await transfer(), 404, "not_found");
  assert.equal(await waits(), false);
  answers(await restore("owner", report.id), 404, "not_found");
  answers(await restore("admin", report.id), 404, "not_found");
  const { entries } = parseReportActivity(
    ok(await call("admin", "GET", `report-activity?report=${report.id}`)),
  );
  assert.deepEqual(
    entries.map((entry) => [entry.event, entry.report.name]),
    [
      ["removed", null],
      ["created", null],
    ],
  );

  await setRoles(people.owner, ["Viewer"]);
  const back = parseSavedReport(ok(await restore("owner", report.id)));
  await setRoles(people.owner, ["Requester"]);
  assert.equal(await waits(), true);
  assert.equal(
    parseReportTransfer(ok(await transfer())).owner.person_id,
    people.reader,
  );
  await setRoles(people.owner, ["Viewer"]);

  answers(await trash("owner", report.id, [], back.revision), 404, "not_found");
  ok(await trash("reader", report.id, [], back.revision));
  assert.ok(!(await trashOf("owner")).includes(report.id));
  assert.ok((await trashOf("reader")).includes(report.id));
  answers(await restore("owner", report.id), 404, "not_found");
  assert.equal(
    parseSavedReport(ok(await restore("reader", report.id))).access,
    "owner",
  );
});

it("refuses a deletion and a restore that waited for the owner's access to end", async () => {
  const leaver = await h.person("Sample Leaver");
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: north,
      person_id: leaver,
      roles: ["Viewer"],
    }),
  );
  const [kept, gone] = [randomUUID(), randomUUID()];
  for (const id of [kept, gone])
    await withActor(h.appPool, leaver, (tx) =>
      createRecord(tx, "report", {
        id,
        site_id: north,
        person_id: leaver,
        name: `Report ${id}`,
        definition: JSON.stringify(plain()),
      }),
    );
  const service = createReportTrash({ pool: h.appPool });
  const asked = { revision: 1, choices: [] };
  assert.ok(!("error" in (await service.trash(leaver, north, gone, asked))));

  const { pending } = await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "person", leaver, {
      access_ended_at: new Date(),
      access_ended_by: h.admin,
    });
    const pending = [
      service.trash(leaver, north, kept, asked),
      service.restore(leaver, north, gone),
    ];
    const first = await Promise.race([
      ...pending.map((each) => each.then(() => "answered")),
      new Promise((resolve) => setTimeout(() => resolve("waiting"), 300)),
    ]);
    assert.equal(first, "waiting");
    return { pending };
  });
  for (const answer of await Promise.all(pending))
    assert.deepEqual(answer, { error: "not_found" });
  const { rows } = await h.pool.query<{ id: string; trashed: boolean }>(
    `SELECT id, deleted_at IS NOT NULL AS trashed FROM report
     WHERE person_id = $1`,
    [leaver],
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.filter(({ trashed }) => trashed).map(({ id }) => id),
    [gone],
  );
});

it("asks other kinds of dependents too, in the same deletion", async () => {
  const report = await make("owner");
  const pin = randomUUID();
  const settled: ReportDependentChoice[] = [];
  let refuse = true;
  const pins: ReportDependentSource = {
    kind: "pin",
    find: async (_db, { report: { id } }) =>
      id === report.id
        ? [{ id: pin, name: "Sample pin", actions: ["leave", "remove"] }]
        : [],
    settle: async (_tx, _at, choices) => {
      if (refuse) return { error: "access_refused" };
      settled.push(...choices);
      return null;
    },
  };
  const service = createReportTrash({ pool: h.appPool, sources: [pins] });
  assert.deepEqual(await service.preview(people.owner, north, report.id), {
    revision: 1,
    dependents: [
      {
        kind: "pin",
        id: pin,
        name: "Sample pin",
        actions: ["leave", "remove"],
      },
    ],
  });
  const remove = { kind: "pin", id: pin, action: "remove" } as const;
  const go = (choices: ReportDependentChoice[]) =>
    service.trash(people.owner, north, report.id, { revision: 1, choices });
  assert.deepEqual(await go([]), { error: "changed" });
  assert.deepEqual(await go([remove]), { error: "access_refused" });
  ok(await open("owner", report.id));
  refuse = false;
  assert.ok("expires_at" in (await go([remove])));
  assert.deepEqual(settled, [remove]);
  answers(await open("owner", report.id), 404, "not_found");
});
