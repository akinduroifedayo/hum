import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import {
  groupReportChart,
  newReportChart,
  parseReportRun,
  parseReportSharing,
  parseSavedReport,
  parseSavedReportDraft,
  parseSavedReportDrafts,
  parseSavedReports,
  type ReportAudience,
  type ReportDefinition,
  type Role,
} from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let north = "";
let crew = "";
let southCrew = "";
const people = {
  owner: "",
  tech: "",
  planner: "",
  requester: "",
  outsider: "",
};
const tokens = {
  owner: "",
  tech: "",
  planner: "",
  requester: "",
  outsider: "",
  admin: "",
};
const memberIds = { tech: "", planner: "" };

const asAdmin = <T>(use: (tx: ActorTx) => Promise<T>) =>
  withActor(h.pool, h.admin, use);

async function added(table: string, values: Record<string, unknown>) {
  const { id } = await asAdmin((tx) => createRecord(tx, table, values));
  return id;
}
const join = (site: string, person: string, roles: readonly Role[]) =>
  added("site_member", { site_id: site, person_id: person, roles });

before(async () => {
  h = await startSyncHarness();
  people.owner = await h.person("Sample Owner");
  people.tech = await h.person("Sample Tech");
  people.planner = await h.person("Sample Planner");
  people.requester = await h.person("Sample Requester");
  people.outsider = await h.person("Sample Outsider");
  north = (await h.createSite("Example Bottling 1", [people.owner])).id;
  const south = (await h.createSite("Example Bottling 2", [people.outsider]))
    .id;
  memberIds.tech = await join(north, people.tech, ["Technician"]);
  memberIds.planner = await join(north, people.planner, ["Planner"]);
  await join(north, people.requester, ["Requester"]);
  const addCrew = (site: string, members: string[]) =>
    added("site_crew", {
      site_id: site,
      name: "Packaging crew",
      member_ids: JSON.stringify(members),
    });
  crew = await addCrew(north, [people.tech]);
  southCrew = await addCrew(south, []);
  for (const who of [
    "owner",
    "tech",
    "planner",
    "requester",
    "outsider",
  ] as const)
    tokens[who] = (await h.signIn(people[who])).token;
  tokens.admin = (await h.signIn(h.admin)).token;
});
after(() => h?.close());

const setCrew = (fields: Record<string, unknown>) =>
  asAdmin((tx) => updateRecord(tx, "site_crew", crew, fields));
const setRoles = (member: string, roles: readonly Role[]) =>
  asAdmin((tx) => updateRecord(tx, "site_member", member, { roles }));

beforeEach(async () => {
  await setRoles(memberIds.tech, ["Technician"]);
  await setRoles(memberIds.planner, ["Planner"]);
  await setCrew({
    member_ids: JSON.stringify([people.tech]),
    archived_at: null,
  });
});

type Who = keyof typeof tokens;

async function call(who: Who, method: string, rest: string, body?: unknown) {
  const res = await h.app.request(`/api/sites/${north}/${rest}`, {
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

async function newReport() {
  const id = randomUUID();
  const name = `Report ${id}`;
  const definition: ReportDefinition = {
    charts: [newReportChart(randomUUID(), "backlog_count")],
  };
  const made = await call("owner", "PUT", `reports/${id}`, {
    name,
    revision: 0,
    definition,
  });
  assert.equal(made.status, 200);
  return { id, name, definition };
}
type Report = Awaited<ReturnType<typeof newReport>>;

const byCrew = (): ReportAudience => ({ kind: "crew", crew_id: crew });
const planners: ReportAudience = { kind: "role", role: "Planner" };
const wholeSite: ReportAudience = { kind: "site" };

type Access = "viewer" | "editor" | null;
const setAudience = (
  who: Who,
  id: string,
  audience: ReportAudience,
  access: Access,
) => call(who, "PUT", `reports/${id}/audiences`, { audience, access });
async function share(id: string, audience: ReportAudience, access: Access) {
  const res = await setAudience("owner", id, audience, access);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parseReportSharing(res.body);
}
async function grant(id: string, person: string, access: Access) {
  const path = `reports/${id}/grants/${person}`;
  const res = access
    ? await call("owner", "PUT", path, { access })
    : await call("owner", "DELETE", path);
  assert.equal(res.status, 200, JSON.stringify(res.body));
}
async function setBlock(id: string, person: string, blocked: boolean) {
  const res = await call(
    "owner",
    blocked ? "PUT" : "DELETE",
    `reports/${id}/blocks/${person}`,
  );
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parseReportSharing(res.body);
}
async function sharing(id: string) {
  const res = await call("owner", "GET", `reports/${id}/sharing`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return parseReportSharing(res.body);
}

/** What the person may do with the report now, read through its link and the list. */
async function accessOf(who: Who, id: string) {
  const opened = await call(who, "GET", `reports/${id}`);
  const listed = await call(who, "GET", "reports");
  const inList =
    listed.status === 200
      ? parseSavedReports(listed.body).find((r) => r.id === id)?.access
      : undefined;
  if (opened.status === 404) {
    assert.deepEqual(opened.body, { error: "not_found" });
    assert.equal(inList, undefined);
    return null;
  }
  const { access } = parseSavedReport(opened.body);
  assert.equal(inList, access);
  return access;
}

const draftOf = (who: Who, report: Report, id: string = randomUUID()) =>
  call(who, "PUT", `report-drafts/${id}`, {
    report_id: report.id,
    base: 1,
    revision: 0,
    name: report.name,
    definition: {
      charts: report.definition.charts.map((c) =>
        groupReportChart(c, "priority"),
      ),
    },
  });
const publish = (who: Who, draft: string) =>
  call(who, "POST", `report-drafts/${draft}/publish`, { revision: 1 });

async function finishedRun(who: Who, report: string) {
  const id = randomUUID();
  const started = await call(who, "POST", "report-runs", {
    id,
    source: { kind: "report", report_id: report, view_id: null },
  });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  for (let tries = 0; tries < 200; tries += 1) {
    const run = parseReportRun(
      (await call(who, "GET", `report-runs/${id}`)).body,
    );
    if (run.state === "ready") return id;
    assert.equal(run.state, "running");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the run never finished");
}

it("opens a report to a crew, a role or the site, and to nobody else", async () => {
  const cases: [ReportAudience, Partial<Record<Who, "viewer">>][] = [
    [byCrew(), { tech: "viewer" }],
    [planners, { planner: "viewer" }],
    [wholeSite, { tech: "viewer", planner: "viewer" }],
  ];
  for (const [audience, reached] of cases) {
    const { id } = await newReport();
    await share(id, audience, "viewer");
    for (const who of [
      "tech",
      "planner",
      "requester",
      "outsider",
      "admin",
    ] as const)
      assert.equal(
        await accessOf(who, id),
        reached[who] ?? null,
        `${audience.kind}: ${who}`,
      );
    await share(id, audience, null);
    for (const who of ["tech", "planner"] as const)
      assert.equal(await accessOf(who, id), null);
  }
});

it("tells the owner who can open the report now, and through what", async () => {
  const { id } = await newReport();
  assert.deepEqual(await sharing(id), {
    audiences: [],
    blocks: [],
    readers: [],
  });
  await grant(id, people.tech, "editor");
  await share(id, byCrew(), "viewer");
  await share(id, planners, "viewer");
  const shared = await share(id, wholeSite, "viewer");
  assert.deepEqual(shared, {
    audiences: [
      { audience: wholeSite, name: null, access: "viewer" },
      { audience: planners, name: null, access: "viewer" },
      { audience: byCrew(), name: "Packaging crew", access: "viewer" },
    ],
    blocks: [],
    readers: [
      {
        person_id: people.planner,
        name: "Sample Planner",
        access: "viewer",
        through: [
          { audience: planners, access: "viewer" },
          { audience: wholeSite, access: "viewer" },
        ],
      },
      {
        person_id: people.tech,
        name: "Sample Tech",
        access: "editor",
        through: [
          { audience: byCrew(), access: "viewer" },
          { audience: { kind: "person" }, access: "editor" },
          { audience: wholeSite, access: "viewer" },
        ],
      },
    ],
  });
  assert.deepEqual(await sharing(id), shared);

  const blocked = await setBlock(id, people.tech, true);
  assert.deepEqual(blocked.blocks, [
    { person_id: people.tech, name: "Sample Tech" },
  ]);
  assert.deepEqual(
    blocked.readers.map((r) => r.person_id),
    [people.planner],
  );
});

it("keeps crew viewing when direct editing is removed", async () => {
  const report = await newReport();
  await share(report.id, byCrew(), "viewer");
  await grant(report.id, people.tech, "editor");
  assert.equal(await accessOf("tech", report.id), "editor");
  const draft = parseSavedReportDraft((await draftOf("tech", report)).body);

  await grant(report.id, people.tech, null);
  assert.equal(await accessOf("tech", report.id), "viewer");
  answers(await publish("tech", draft.id), 403, "access_refused");
  answers(await draftOf("tech", report), 403, "access_refused");
  const drafts = await call("tech", "GET", "report-drafts");
  assert.ok(
    !parseSavedReportDrafts(drafts.body).some((d) => d.id === draft.id),
  );
  await finishedRun("tech", report.id);
});

it("lets an editor by crew publish content but not control access", async () => {
  const report = await newReport();
  await grant(report.id, people.tech, "viewer");
  await share(report.id, byCrew(), "editor");
  const draft = parseSavedReportDraft((await draftOf("tech", report)).body);
  assert.partialDeepStrictEqual(
    parseSavedReport((await publish("tech", draft.id)).body),
    { revision: 2, access: "editor" },
  );
  for (const res of [
    await call("tech", "GET", `reports/${report.id}/sharing`),
    await setAudience("tech", report.id, wholeSite, "viewer"),
    await call("tech", "PUT", `reports/${report.id}/blocks/${people.planner}`),
    await call(
      "tech",
      "DELETE",
      `reports/${report.id}/blocks/${people.planner}`,
    ),
  ])
    answers(res, 403, "access_refused");
});

it("lets a block win over every grant, and cuts off links and past results", async () => {
  const report = await newReport();
  await grant(report.id, people.tech, "editor");
  await share(report.id, byCrew(), "editor");
  await share(report.id, wholeSite, "viewer");
  const run = await finishedRun("tech", report.id);
  const draft = parseSavedReportDraft((await draftOf("tech", report)).body);

  await setBlock(report.id, people.tech, true);
  await setBlock(report.id, people.tech, true);
  await grant(report.id, people.tech, "viewer");
  assert.equal(await accessOf("tech", report.id), null);
  for (const res of [
    await call("tech", "GET", `report-runs/${run}`),
    await call("tech", "POST", "report-runs", {
      id: randomUUID(),
      source: { kind: "report", report_id: report.id, view_id: null },
    }),
    await call("tech", "GET", `reports/${report.id}/views`),
    await call("tech", "GET", `reports/${report.id}/sharing`),
    await publish("tech", draft.id),
  ])
    answers(res, 404, "not_found");
  assert.equal(await accessOf("planner", report.id), "viewer");

  await setBlock(report.id, people.tech, false);
  const open = await setBlock(report.id, people.tech, false);
  assert.deepEqual(open.blocks, []);
  assert.equal(await accessOf("tech", report.id), "editor");
});

it("follows crew, role and site membership as it is now", async () => {
  const { id } = await newReport();
  await share(id, byCrew(), "viewer");
  await share(id, planners, "viewer");
  const run = await finishedRun("tech", id);

  await setCrew({ member_ids: "[]" });
  assert.equal(await accessOf("tech", id), null);
  answers(await call("tech", "GET", `report-runs/${run}`), 404, "not_found");
  await setCrew({ member_ids: JSON.stringify([people.tech]) });
  assert.equal(await accessOf("tech", id), "viewer");
  await setCrew({ archived_at: new Date() });
  assert.equal(await accessOf("tech", id), null);

  await setRoles(memberIds.planner, ["Viewer"]);
  assert.equal(await accessOf("planner", id), null);

  await share(id, wholeSite, "viewer");
  assert.equal(await accessOf("planner", id), "viewer");
  await setRoles(memberIds.planner, ["Requester"]);
  assert.equal(await accessOf("planner", id), null);
  assert.deepEqual(
    (await sharing(id)).readers.map((r) => r.person_id),
    [people.tech],
  );
});

it("never reaches an outside agent through a role or the site", async () => {
  const { id } = await newReport();
  const site = await h.pool.query<{ organisation_id: string }>(
    "SELECT organisation_id FROM site WHERE id = $1",
    [north],
  );
  const organisation_id = site.rows[0]?.organisation_id;
  const agent = await added("person", { organisation_id, name: "Sample Bot" });
  await added("agent", { id: agent, organisation_id });
  await join(north, agent, ["Planner"]);
  await share(id, planners, "viewer");
  const { readers } = await share(id, wholeSite, "viewer");
  assert.ok(!readers.some((r) => r.person_id === agent));
  const { rows } = await h.pool.query(
    "SELECT hum_report_access($1, $2) AS access",
    [id, agent],
  );
  assert.deepEqual(rows, [{ access: null }]);
});

it("shares only with a live crew, role or person at the report's site", async () => {
  const { id } = await newReport();
  for (const audience of [
    { kind: "crew", crew_id: southCrew },
    { kind: "crew", crew_id: randomUUID() },
    { kind: "role", role: "Requester" },
  ] as const)
    answers(
      await setAudience("owner", id, audience, "viewer"),
      409,
      "audience_not_here",
    );
  await share(id, byCrew(), "viewer");
  await setCrew({ archived_at: new Date() });
  answers(
    await setAudience("owner", id, byCrew(), "editor"),
    409,
    "audience_not_here",
  );
  assert.deepEqual((await share(id, byCrew(), null)).audiences, []);

  for (const person of [people.owner, people.outsider, randomUUID()])
    answers(
      await call("owner", "PUT", `reports/${id}/blocks/${person}`),
      409,
      "person_not_here",
    );
  const malformed = await call("owner", "PUT", `reports/${id}/audiences`, {
    audience: { kind: "everyone" },
    access: "viewer",
  });
  assert.deepEqual(
    [malformed.status, malformed.body],
    [400, { error: "bad_request", field: "audience" }],
  );
});

it("answers for a hidden report as it does for one that never existed", async () => {
  const { id } = await newReport();
  for (const report of [id, randomUUID()])
    for (const res of [
      await call("planner", "GET", `reports/${report}`),
      await call("planner", "GET", `reports/${report}/sharing`),
      await setAudience("planner", report, wholeSite, "viewer"),
      await call("planner", "PUT", `reports/${report}/blocks/${people.tech}`),
    ])
      answers(res, 404, "not_found");
});

it("changes a report shared with a group only by publishing a draft", async () => {
  const report = await newReport();
  const direct = () =>
    call("owner", "PUT", `reports/${report.id}`, {
      name: `Again ${report.id}`,
      revision: 1,
      definition: report.definition,
    });
  await share(report.id, planners, "viewer");
  answers(await direct(), 409, "publish_draft");
  await share(report.id, planners, null);
  assert.equal((await direct()).status, 200);
});

it("records every change of access in the audit trail, and a repeat only once", async () => {
  const { id } = await newReport();
  await share(id, planners, "viewer");
  await share(id, planners, "viewer");
  await share(id, planners, "editor");
  await share(id, planners, null);
  await share(id, planners, null);
  await setBlock(id, people.tech, true);
  await setBlock(id, people.tech, false);
  const { rows } = await h.pool.query(
    `SELECT table_name, created_by AS actor, after_value ->> 'access' AS access,
       after_value ->> 'deleted_at' IS NOT NULL AS removed
     FROM audit_entry
     WHERE table_name IN ('report_audience', 'report_block')
       AND after_value ->> 'report_id' = $1
     ORDER BY id`,
    [id],
  );
  const actor = people.owner;
  const audience = { table_name: "report_audience", actor };
  const block = { table_name: "report_block", actor, access: null };
  assert.deepEqual(rows, [
    { ...audience, access: "viewer", removed: false },
    { ...audience, access: "editor", removed: false },
    { ...audience, access: "editor", removed: true },
    { ...block, removed: false },
    { ...block, removed: true },
  ]);
});

it("has the database hold sharing, blocks and editing to the same rules", async () => {
  const { id, definition } = await newReport();
  const add = (actor: string, table: string, over: object) =>
    withActor(h.appPool, actor, (tx) =>
      createRecord(tx, table, { site_id: north, report_id: id, ...over }),
    );
  const site = { audience: "site", access: "editor" };
  const edit = () =>
    withActor(h.appPool, people.tech, (tx) =>
      updateRecord(tx, "report", id, {
        definition: JSON.stringify({
          charts: definition.charts.map((c) => groupReportChart(c, "status")),
        }),
      }),
    );

  await assert.rejects(
    add(people.tech, "report_audience", site),
    /report_not_owner/,
  );
  await assert.rejects(
    add(people.tech, "report_block", { person_id: people.planner }),
    /report_not_owner/,
  );
  await assert.rejects(
    add(people.owner, "report_block", { person_id: people.owner }),
    /report_owner_blocked/,
  );
  await assert.rejects(
    add(people.owner, "report_audience", {
      audience: "crew",
      crew_id: southCrew,
      access: "viewer",
    }),
    /report_audience_crew/,
  );
  await assert.rejects(
    add(people.owner, "report_audience", { ...site, role: "Planner" }),
    /report_audience_names_one/,
  );

  await assert.rejects(edit(), /report_not_owner/);
  await add(people.owner, "report_audience", site);
  await edit();
  await add(people.owner, "report_block", { person_id: people.tech });
  await assert.rejects(edit(), /report_not_owner/);
});
