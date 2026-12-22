import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  can,
  groupReportChart,
  newReportChart,
  parseReportActivity,
  parseReportExport,
  parseReportLibrary,
  parseReportRights,
  parseReportRun,
  parseReportSharing,
  parseReportsAwaitingOwner,
  parseReportTransfer,
  parseReportVersions,
  parseSavedReport,
  parseSavedReportDraft,
  parseSavedReportDrafts,
  type ReportDefinition,
  type ReportRunSource,
  type Role,
  roles,
} from "@hum/session";
import {
  noonZone,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const zone = noonZone();
let h: SyncHarness;
let north = "";
let south = "";
let admin = "";
let editor = "";
let viewer = "";
let heir = "";
let manager = "";
let outsider = "";
const tokens = new Map<string, string>();
let people = 0;

async function member(name: string, held: readonly Role[], site = north) {
  const person = await h.person(name);
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: person,
      roles: held,
    }),
  );
  tokens.set(person, (await h.signIn(person)).token);
  return person;
}
const newOwner = () => member(`Sample Owner ${++people}`, ["Planner"]);

before(async () => {
  h = await startSyncHarness();
  north = (await h.createSite("Example Bottling 1", [], ["Viewer"], zone)).id;
  south = (await h.createSite("Example Bottling 2", [])).id;
  admin = await member("Sample Admin", ["Admin"]);
  editor = await member("Sample Editor", ["Planner"]);
  viewer = await member("Sample Viewer", ["Viewer"]);
  heir = await member("Sample Heir", ["Supervisor"]);
  manager = await member("Sample Manager", ["Manager"]);
  outsider = await member("Sample Outsider", ["Viewer"], south);
  tokens.set(h.admin, (await h.signIn(h.admin)).token);
});
after(() => h?.close());

async function request(
  who: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(tokens.get(who) ?? ""),
      "content-type": "application/json",
    },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const call = (who: string, method: string, rest: string, body?: unknown) =>
  request(who, method, `/api/sites/${north}/${rest}`, body);

type Answer = Awaited<ReturnType<typeof call>>;
function ok(res: Answer) {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}
const answers = (res: Answer, status: number, error: string) =>
  assert.deepEqual([res.status, res.body], [status, { error }]);

async function newReport(owner: string, name = `Report ${randomUUID()}`) {
  const id = randomUUID();
  const definition: ReportDefinition = {
    charts: [newReportChart(randomUUID(), "backlog_count")],
  };
  ok(
    await call(owner, "PUT", `reports/${id}`, {
      name,
      revision: 0,
      definition,
    }),
  );
  return { id, name, definition };
}
type Report = Awaited<ReturnType<typeof newReport>>;

const grant = async (
  owner: string,
  id: string,
  person: string,
  access: "viewer" | "editor",
) => ok(await call(owner, "PUT", `reports/${id}/grants/${person}`, { access }));
const shareSite = async (
  owner: string,
  id: string,
  access: "viewer" | "editor",
) =>
  ok(
    await call(owner, "PUT", `reports/${id}/audiences`, {
      audience: { kind: "site" },
      access,
    }),
  );
const block = async (owner: string, id: string, person: string) =>
  ok(await call(owner, "PUT", `reports/${id}/blocks/${person}`));

async function accessOf(who: string, id: string) {
  const res = await call(who, "GET", `reports/${id}`);
  if (res.status === 404) return null;
  return parseSavedReport(ok(res)).access;
}
const saveDraft = (who: string, report: Report, base = 1) =>
  call(who, "PUT", `report-drafts/${randomUUID()}`, {
    report_id: report.id,
    base,
    revision: 0,
    name: report.name,
    definition: {
      charts: report.definition.charts.map((c) =>
        groupReportChart(c, "priority"),
      ),
    },
  });
const publish = (who: string, draft: string) =>
  call(who, "POST", `report-drafts/${draft}/publish`, { revision: 1 });
const endAccess = (person: string) =>
  request(h.admin, "POST", `/api/people/${person}/end-access`);
const leave = async (person: string) => ok(await endAccess(person));
const transfer = (who: string, id: string, person: string) =>
  call(who, "PUT", `report-transfers/${id}`, { person_id: person });
const awaiting = async (who = admin) =>
  parseReportsAwaitingOwner(ok(await call(who, "GET", "report-transfers")));

async function setRoles(person: string, held: readonly Role[]) {
  const found = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [north, person],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", found.rows[0]?.id ?? "", { roles: held }),
  );
}

it("leaves readers reading and editors read-only once the owner's access ends", async () => {
  const owner = await newOwner();
  const report = await newReport(owner);
  await shareSite(owner, report.id, "viewer");
  await grant(owner, report.id, editor, "editor");
  await grant(owner, report.id, manager, "editor");
  await block(owner, report.id, manager);
  const draft = parseSavedReportDraft(ok(await saveDraft(editor, report)));

  await leave(owner);
  assert.equal(await accessOf(viewer, report.id), "viewer");
  assert.equal(await accessOf(editor, report.id), "viewer");
  assert.equal(await accessOf(manager, report.id), null);
  for (const res of [
    await publish(editor, draft.id),
    await saveDraft(editor, report),
    await call(editor, "GET", `reports/${report.id}/versions`),
    await call(editor, "GET", `reports/${report.id}/sharing`),
    await call(editor, "PUT", `reports/${report.id}/grants/${viewer}`, {
      access: "editor",
    }),
  ])
    answers(res, 403, "access_refused");
  assert.equal(
    parseSavedReport(ok(await call(viewer, "GET", `reports/${report.id}`)))
      .revision,
    1,
  );
});

it("does the same when the owner only leaves the report's site, until they return", async () => {
  const owner = await newOwner();
  const report = await newReport(owner);
  await grant(owner, report.id, editor, "editor");
  for (const held of [[], ["Requester"]] as const) {
    await setRoles(owner, held);
    assert.equal(await accessOf(editor, report.id), "viewer");
    assert.ok((await awaiting()).some((r) => r.report_id === report.id));
  }
  await setRoles(owner, ["Viewer"]);
  assert.equal(await accessOf(editor, report.id), "editor");
  assert.equal(await accessOf(owner, report.id), "owner");
  assert.ok(!(await awaiting()).some((r) => r.report_id === report.id));
});

it("transfers a report to one new owner, over their grants, and lets editors work again", async () => {
  const owner = await newOwner();
  const report = await newReport(owner);
  await shareSite(owner, report.id, "viewer");
  await grant(owner, report.id, heir, "viewer");
  await grant(owner, report.id, editor, "editor");
  await block(owner, report.id, manager);
  const draft = parseSavedReportDraft(ok(await saveDraft(editor, report)));
  await leave(owner);
  assert.deepEqual(
    (await awaiting()).filter((r) => r.report_id === report.id),
    [
      {
        report_id: report.id,
        name: report.name,
        owner: { person_id: owner, name: `Sample Owner ${people}` },
      },
    ],
  );
  assert.equal(await accessOf(admin, report.id), "viewer");

  const settled = {
    report_id: report.id,
    owner: { person_id: heir, name: "Sample Heir" },
  };
  for (const res of [
    await transfer(admin, report.id, heir),
    await transfer(admin, report.id, heir),
  ])
    assert.deepEqual(parseReportTransfer(ok(res)), settled);

  assert.equal(await accessOf(heir, report.id), "owner");
  assert.equal(await accessOf(editor, report.id), "editor");
  assert.equal(await accessOf(viewer, report.id), "viewer");
  assert.equal(await accessOf(manager, report.id), null);
  const sharing = parseReportSharing(
    ok(await call(heir, "GET", `reports/${report.id}/sharing`)),
  );
  assert.deepEqual(
    sharing.blocks.map((b) => b.person_id),
    [manager],
  );
  assert.ok(!sharing.readers.some((r) => r.person_id === heir));
  const library = parseReportLibrary(
    ok(await call(viewer, "GET", "report-library")),
  );
  assert.deepEqual(
    library.reports.find((r) => r.report_id === report.id)?.owner,
    settled.owner,
  );

  assert.partialDeepStrictEqual(
    parseSavedReport(ok(await publish(editor, draft.id))),
    { revision: 2, access: "editor" },
  );
  answers(await transfer(admin, report.id, viewer), 409, "owner_active");
});

it("keeps versions, views and templates across a transfer", async () => {
  const owner = await newOwner();
  const report = await newReport(owner);
  const [chart] = report.definition.charts;
  assert.ok(chart);
  const { id, measure, filters, dates, sort, columns } = chart;
  await grant(owner, report.id, editor, "viewer");
  const view = randomUUID();
  ok(
    await call(editor, "PUT", `reports/${report.id}/views/${view}`, {
      name: "My view",
      revision: 0,
      definition: { charts: [{ id, measure, filters, dates, sort, columns }] },
    }),
  );
  ok(
    await call(owner, "PUT", `report-templates/${randomUUID()}`, {
      name: "Reusable",
      revision: 0,
      definition: { ...report.definition, choose: [] },
    }),
  );
  const kept = async () => {
    const { rows } = await h.pool.query(
      `SELECT 'view' AS kind, id, version, deleted_at FROM report_view
       WHERE report_id = $1
       UNION ALL
       SELECT 'template', id, version, deleted_at FROM report_template
       WHERE person_id = $2 ORDER BY kind`,
      [report.id, owner],
    );
    return rows;
  };
  const before = await kept();
  assert.equal(before.length, 2);

  await leave(owner);
  ok(await transfer(admin, report.id, heir));
  assert.deepEqual(await kept(), before);
  assert.deepEqual(
    parseSavedReport(ok(await call(heir, "GET", `reports/${report.id}`))),
    { ...report, revision: 1, access: "owner" },
  );
  const versions = async () =>
    parseReportVersions(
      ok(await call(heir, "GET", `reports/${report.id}/versions`)),
    ).versions.map((v) => [v.revision, v.by]);
  const first = [1, `Sample Owner ${people}`];
  assert.deepEqual(await versions(), [first]);

  const draft = parseSavedReportDraft(ok(await saveDraft(heir, report)));
  ok(await publish(heir, draft.id));
  assert.deepEqual(await versions(), [[2, "Sample Heir"], first]);
  ok(
    await call(heir, "POST", `reports/${report.id}/versions/1/restore`, {
      draft_id: randomUUID(),
      base: 2,
      revision: 0,
    }),
  );
});

const startRun = (who: string, source: ReportRunSource, id = randomUUID()) =>
  call(who, "POST", "report-runs", { id, source });
const runOf = async (who: string, id: string) =>
  parseReportRun(ok(await call(who, "GET", `report-runs/${id}`)));
async function finishedRun(who: string, source: ReportRunSource) {
  const id = randomUUID();
  const started = await startRun(who, source, id);
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 200; tries += 1) {
    const run = await runOf(who, id);
    if (run.state === "ready") return id;
    assert.equal(run.state, "running");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}

/** Makes a CSV of the run's only chart and answers with its path. */
async function exportedFile(who: string, run: string, { definition }: Report) {
  const id = randomUUID();
  const started = await call(who, "POST", `report-runs/${run}/exports`, {
    id,
    format: "summary_csv",
    handoff: "download",
    charts: definition.charts.map((chart) => chart.id),
  });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const path = `report-runs/${run}/exports/${id}`;
  for (let tries = 0; tries < 200; tries += 1) {
    const { state } = parseReportExport(ok(await call(who, "GET", path)));
    if (state === "ready") return path;
    assert.equal(state, "preparing");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the export never finished");
}

const comebacks: [
  how: string,
  share: (owner: string, id: string) => Promise<unknown>,
  lose: (owner: string) => Promise<unknown>,
  regain: (owner: string, id: string) => Promise<unknown>,
][] = [
  [
    "the owner returns to the site",
    (owner, id) => shareSite(owner, id, "editor"),
    (owner) => setRoles(owner, []),
    (owner) => setRoles(owner, ["Planner"]),
  ],
  [
    "the report is transferred",
    (owner, id) => grant(owner, id, editor, "editor"),
    leave,
    async (_, id) => ok(await transfer(admin, id, heir)),
  ],
];
for (const [how, share, lose, regain] of comebacks)
  it(`ends an editor's previews, not their live results, for good when the owner leaves, even once ${how}`, async () => {
    const owner = await newOwner();
    const report = await newReport(owner);
    await share(owner, report.id);
    const draft = parseSavedReportDraft(ok(await saveDraft(editor, report)));
    const past: ReportRunSource = {
      kind: "version",
      report_id: report.id,
      revision: 1,
    };
    const live = await finishedRun(editor, {
      kind: "report",
      report_id: report.id,
      view_id: null,
    });
    const previews = [
      await finishedRun(editor, { kind: "draft", draft_id: draft.id }),
      await finishedRun(editor, past),
    ];
    const liveFile = await exportedFile(editor, live, report);
    const files: string[] = [];
    for (const id of previews)
      files.push(await exportedFile(editor, id, report));

    await lose(owner);
    for (const id of previews)
      answers(await call(editor, "GET", `report-runs/${id}`), 404, "not_found");
    for (const path of files)
      for (const to of [path, `${path}/file`])
        answers(await call(editor, "GET", to), 404, "not_found");
    const kept = parseReportExport(ok(await call(editor, "GET", liveFile)));
    assert.equal(kept.state, "ready");
    answers(await startRun(editor, past), 403, "access_refused");
    assert.equal((await runOf(editor, live)).state, "ready");

    await regain(owner, report.id);
    assert.equal(await accessOf(editor, report.id), "editor");
    for (const id of previews) {
      const { state, results } = await runOf(editor, id);
      assert.deepEqual([state, results], ["expired", null]);
    }
    for (const path of files) {
      const ended = parseReportExport(ok(await call(editor, "GET", path)));
      assert.equal(ended.state, "expired");
      answers(await call(editor, "GET", `${path}/file`), 409, "run_not_ready");
    }
    assert.equal((await runOf(editor, live)).state, "ready");
    await finishedRun(editor, past);
  });

it("ends a preview that was starting as the owner left once the report is transferred", async () => {
  const owner = await newOwner();
  const report = await newReport(owner);
  await grant(owner, report.id, editor, "editor");
  await leave(owner);
  const { id } = await withActor(h.appPool, editor, (tx) =>
    createRecord(tx, "report_run", {
      site_id: north,
      person_id: editor,
      report_id: report.id,
      editors_only: true,
      name: report.name,
      definition: JSON.stringify(report.definition),
      charts_total: 1,
    }),
  );
  ok(await transfer(admin, report.id, heir));
  const { state, results } = await runOf(editor, id);
  assert.deepEqual([state, results], ["failed", null]);
});

it("gives the new owner the past versions and the group rights, and the old owner neither", async () => {
  const owner = await newOwner();
  const report = await newReport(owner);
  await shareSite(owner, report.id, "viewer");
  await grant(owner, report.id, editor, "editor");
  await block(owner, report.id, manager);
  await setRoles(owner, []);
  ok(await transfer(admin, report.id, heir));

  const preview = await runOf(
    heir,
    await finishedRun(heir, {
      kind: "version",
      report_id: report.id,
      revision: 1,
    }),
  );
  assert.deepEqual(
    [preview.name, preview.results?.[0]?.chart],
    [report.name, report.definition.charts[0]],
  );

  const folder = randomUUID();
  ok(
    await call(heir, "PUT", `report-folders/${folder}`, {
      name: `Folder ${folder}`,
      revision: 0,
    }),
  );
  const rightsOf = async (person: string) => {
    const people = parseReportRights(
      ok(
        await call(
          heir,
          "GET",
          `report-folders/${folder}/reports/${report.id}/rights`,
        ),
      ),
    );
    assert.ok(people);
    const found = people.find((each) => each.person_id === person);
    return found && [found.access, found.group_access, found.blocked];
  };
  assert.deepEqual(await rightsOf(editor), ["editor", "viewer", false]);
  assert.deepEqual(await rightsOf(manager), [null, "viewer", true]);
  assert.equal(await rightsOf(heir), undefined);
  assert.equal(await rightsOf(owner), undefined);

  await setRoles(owner, ["Planner"]);
  assert.equal(await accessOf(owner, report.id), "viewer");
  answers(
    await call(owner, "GET", `reports/${report.id}/sharing`),
    403,
    "access_refused",
  );
  await shareSite(heir, report.id, "editor");
  assert.equal(await accessOf(owner, report.id), "editor");
  assert.equal(await accessOf(manager, report.id), null);
});

it("transfers only for an admin, from an owner who left, to someone who may hold it", async () => {
  const owner = await newOwner();
  const report = await newReport(owner);
  await block(owner, report.id, manager);
  answers(await transfer(admin, report.id, heir), 409, "owner_active");
  await leave(owner);

  for (const who of [editor, manager]) {
    answers(await transfer(who, report.id, who), 403, "role_refused");
    answers(await call(who, "GET", "report-transfers"), 403, "role_refused");
    answers(await call(who, "GET", "report-activity"), 403, "role_refused");
  }
  answers(await transfer(outsider, report.id, outsider), 404, "not_found");
  answers(await transfer(admin, randomUUID(), heir), 404, "not_found");
  for (const person of [owner, outsider, randomUUID()])
    answers(await transfer(admin, report.id, person), 409, "person_not_here");
  answers(await transfer(admin, report.id, manager), 409, "person_blocked");
  const malformed = await call(admin, "PUT", `report-transfers/${report.id}`, {
    person_id: "someone",
  });
  assert.deepEqual(
    [malformed.status, malformed.body],
    [400, { error: "bad_request", field: "id" }],
  );

  const other = await newReport(heir, report.name);
  answers(await transfer(admin, report.id, heir), 409, "name_taken");
  assert.ok((await awaiting()).some((r) => r.report_id === report.id));
  assert.equal(await accessOf(heir, report.id), null);
  assert.equal(await accessOf(heir, other.id), "owner");
});

it("gives a report one owner when two admins transfer it together", async () => {
  const owner = await newOwner();
  const report = await newReport(owner);
  await leave(owner);
  const both = await Promise.all([
    transfer(admin, report.id, heir),
    transfer(h.admin, report.id, viewer),
  ]);
  assert.deepEqual(both.map((res) => res.status).sort(), [200, 409]);
  const owners = await Promise.all(
    [heir, viewer].map((who) => accessOf(who, report.id)),
  );
  assert.deepEqual(owners.sort(), ["owner", null].sort());
});

it("refuses a publication that waited for the owner's access to end", async () => {
  const owner = await newOwner();
  const report = await newReport(owner);
  await grant(owner, report.id, editor, "editor");
  const draft = parseSavedReportDraft(ok(await saveDraft(editor, report)));
  const pending = await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "person", owner, {
      access_ended_at: new Date(),
      access_ended_by: h.admin,
    });
    const publishing = publish(editor, draft.id);
    const first = await Promise.race([
      publishing.then(() => "answered"),
      new Promise((resolve) => setTimeout(() => resolve("waiting"), 300)),
    ]);
    assert.equal(first, "waiting");
    return { publishing };
  });
  answers(await pending.publishing, 403, "access_refused");
  assert.deepEqual(
    parseSavedReportDrafts(
      ok(await call(editor, "GET", "report-drafts")),
    ).filter((d) => d.report_id === report.id),
    [],
  );
});

it("finds report activity by report, actor, event and date", async () => {
  const owner = await newOwner();
  const by = { person_id: owner, name: `Sample Owner ${people}` };
  const report = await newReport(owner);
  await shareSite(owner, report.id, "viewer");
  await grant(owner, report.id, editor, "editor");
  await grant(owner, report.id, editor, "viewer");
  ok(await call(owner, "DELETE", `reports/${report.id}/grants/${editor}`));
  await block(owner, report.id, manager);
  ok(await call(owner, "DELETE", `reports/${report.id}/blocks/${manager}`));
  await leave(owner);
  ok(await transfer(admin, report.id, heir));

  const search = async (query: Record<string, string>) =>
    parseReportActivity(
      ok(
        await call(
          admin,
          "GET",
          `report-activity?${new URLSearchParams(query)}`,
        ),
      ),
    );
  const { entries, next } = await search({ report: report.id });
  assert.equal(next, null);
  const theEditor = {
    kind: "person",
    person_id: editor,
    name: "Sample Editor",
  };
  const theManager = {
    kind: "person",
    person_id: manager,
    name: "Sample Manager",
  };
  assert.deepEqual(
    entries.map(({ id: _, at: __, report: about, ...rest }) => {
      assert.deepEqual(about, { report_id: report.id, name: report.name });
      return rest;
    }),
    [
      {
        by: { person_id: admin, name: "Sample Admin" },
        event: "transferred",
        from: by,
        to: { person_id: heir, name: "Sample Heir" },
      },
      { by, event: "unblocked", who: theManager },
      { by, event: "blocked", who: theManager },
      {
        by,
        event: "access_removed",
        who: theEditor,
        was: "viewer",
        now: null,
      },
      {
        by,
        event: "access_changed",
        who: theEditor,
        was: "editor",
        now: "viewer",
      },
      { by, event: "access_given", who: theEditor, was: null, now: "editor" },
      {
        by,
        event: "access_given",
        who: { kind: "site" },
        was: null,
        now: "viewer",
      },
      { by, event: "created" },
    ],
  );

  const events = async (query: Record<string, string>) =>
    (await search({ report: report.id, ...query })).entries.map((e) => e.event);
  assert.deepEqual(await events({ actor: admin }), ["transferred"]);
  assert.deepEqual(await events({ event: "blocked,transferred" }), [
    "transferred",
    "blocked",
  ]);
  const day = (offset: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(
      Date.now() + offset * 24 * 60 * 60 * 1000,
    );
  assert.equal((await events({ from: day(0), to: day(0) })).length, 8);
  assert.deepEqual(await events({ from: day(1) }), []);
  assert.deepEqual(await events({ to: day(-1) }), []);
  const cursor = entries[5]?.id ?? "";
  assert.deepEqual(await events({ cursor }), ["access_given", "created"]);

  const wrong = await call(admin, "GET", "report-activity?event=opened");
  assert.deepEqual(
    [wrong.status, wrong.body],
    [400, { error: "bad_request", field: "event" }],
  );
});

it("pages through activity, names no private report and never crosses sites", async () => {
  const owner = await newOwner();
  const report = await newReport(owner);
  await withActor(h.appPool, owner, async (tx) => {
    for (let n = 0; n < 51; n += 1)
      await updateRecord(tx, "report", report.id, {
        name: `${n} ${report.id}`,
      });
  });
  const page = async (query: string) =>
    parseReportActivity(
      ok(
        await call(admin, "GET", `report-activity?report=${report.id}${query}`),
      ),
    );
  const first = await page("");
  assert.equal(first.entries.length, 50);
  assert.ok(first.entries.every((e) => e.report.name === null));
  const rest = await page(`&cursor=${first.next}`);
  assert.deepEqual(
    rest.entries.map((e) => e.event),
    ["changed", "created"],
  );
  assert.equal(rest.next, null);

  const elsewhere = await request(
    h.admin,
    "GET",
    `/api/sites/${south}/report-activity?report=${report.id}`,
  );
  assert.deepEqual(ok(elsewhere), { entries: [], next: null });
  answers(
    await request(
      h.admin,
      "PUT",
      `/api/sites/${south}/report-transfers/${report.id}`,
      { person_id: outsider },
    ),
    404,
    "not_found",
  );
});

it("has the database hold a transfer to the same rules", async () => {
  const owner = await newOwner();
  const report = await newReport(owner);
  await grant(owner, report.id, editor, "editor");
  await block(owner, report.id, manager);
  const change = (actor: string, fields: Record<string, unknown>) =>
    withActor(h.appPool, actor, (tx) =>
      updateRecord(tx, "report", report.id, fields),
    );
  const refused = /report_scope_kept/;
  await assert.rejects(change(owner, { person_id: heir }), refused);
  await assert.rejects(change(admin, { person_id: heir }), refused);
  await leave(owner);
  await assert.rejects(change(owner, { name: "After leaving" }), /not_owner/);
  await assert.rejects(change(editor, { person_id: editor }), refused);
  for (const person_id of [manager, outsider])
    await assert.rejects(change(admin, { person_id }), refused);
  await assert.rejects(
    change(admin, { person_id: heir, name: "Also renamed" }),
    refused,
  );
  assert.equal((await change(admin, { person_id: heir })).version, 1);
});

it("agrees with the role table on who reads a site", async () => {
  const person = await member("Sample Roles", ["Viewer"]);
  for (const role of roles) {
    await setRoles(person, [role]);
    const { rows } = await h.pool.query<{ reads: boolean }>(
      "SELECT hum_person_reads_site($1, $2) AS reads",
      [person, north],
    );
    assert.equal(rows[0]?.reads, can(role, "readSiteRecords"), role);
  }
});
