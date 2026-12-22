import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import {
  findReports,
  newReportChart,
  parseReportFolder,
  parseReportFolderPeople,
  parseReportGrants,
  parseReportLibrary,
  parseReportLibraryItem,
  parseReportRights,
  type ReportAudience,
  reportRightsChange,
} from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let h: SyncHarness;
let north = "";
let south = "";
const people = { owner: "", reader: "", other: "", outsider: "" };
const tokens = { owner: "", reader: "", other: "", outsider: "", admin: "" };

before(async () => {
  h = await startSyncHarness();
  people.owner = await h.person("Sample Owner");
  people.reader = await h.person("Sample Reader");
  people.other = await h.person("Sample Other");
  people.outsider = await h.person("Sample Outsider");
  const { owner, reader, other, outsider } = people;
  north = (await h.createSite("Example Bottling 1", [owner, reader, other])).id;
  south = (await h.createSite("Example Bottling 2", [owner, outsider])).id;
  for (const who of ["owner", "reader", "other", "outsider"] as const)
    tokens[who] = (await h.signIn(people[who])).token;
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
  return { status: res.status, text, body: text ? JSON.parse(text) : null };
}
type Answer = Awaited<ReturnType<typeof call>>;

const answers = (res: Answer, status: number, error: string) =>
  assert.deepEqual([res.status, res.body], [status, { error }]);
function ok(res: Answer): unknown {
  assert.equal(res.status, 200, res.text);
  return res.body;
}

async function newReport(who: Who = "owner") {
  const id = randomUUID();
  const name = `Report ${id}`;
  ok(
    await call(who, "PUT", `reports/${id}`, {
      name,
      revision: 0,
      definition: { charts: [newReportChart(randomUUID(), "backlog_count")] },
    }),
  );
  return { id, name };
}
async function newFolder(who: Who = "owner") {
  const id = randomUUID();
  const made = await call(who, "PUT", `report-folders/${id}`, {
    name: `Folder ${id}`,
    revision: 0,
  });
  return parseReportFolder(ok(made));
}

const grant = (report: string, person: string, access = "viewer") =>
  call("owner", "PUT", `reports/${report}/grants/${person}`, { access });
const revoke = (report: string, person: string) =>
  call("owner", "DELETE", `reports/${report}/grants/${person}`);
const setAudience = (
  report: string,
  audience: ReportAudience,
  access: "viewer" | "editor" | null,
) => call("owner", "PUT", `reports/${report}/audiences`, { audience, access });
const setBlock = (report: string, person: string, blocked: boolean) =>
  call(
    "owner",
    blocked ? "PUT" : "DELETE",
    `reports/${report}/blocks/${person}`,
  );
const wholeSite: ReportAudience = { kind: "site" };
const shareFolder = (folder: string, person: string, who: Who = "owner") =>
  call(who, "PUT", `report-folders/${folder}/people/${person}`);
const change = (who: Who, report: string, body: object) =>
  call(who, "PATCH", `report-library/${report}`, body);
const rights = (who: Who, folder: string, report: string) =>
  call(who, "GET", `report-folders/${folder}/reports/${report}/rights`);
const libraryOf = async (who: Who) =>
  parseReportLibrary(ok(await call(who, "GET", "report-library")));
const itemOf = async (who: Who, report: string) =>
  (await libraryOf(who)).reports.find((r) => r.report_id === report);

it("finds own and shared reports, each person organizing them alone", async () => {
  const mine = await newReport();
  const shared = await newReport("reader");
  ok(
    await call("reader", "PUT", `reports/${shared.id}/grants/${people.owner}`, {
      access: "editor",
    }),
  );
  const folder = await newFolder();
  const asked = Date.now();
  const kept = parseReportLibraryItem(
    ok(
      await change("owner", shared.id, {
        favorite: true,
        tags: ["Line 3"],
        folder_id: folder.id,
        opened: true,
      }),
    ),
  );
  assert.ok(kept.opened_at && Date.parse(kept.opened_at) >= asked - 1000);
  assert.deepEqual(kept, {
    report_id: shared.id,
    name: shared.name,
    access: "editor",
    owner: { person_id: people.reader, name: "Sample Reader" },
    favorite: true,
    tags: ["Line 3"],
    opened_at: kept.opened_at,
    folder_ids: [folder.id],
  });

  const { reports, folders } = await libraryOf("owner");
  assert.ok(folders.some(({ id }) => id === folder.id));
  const found = (filter: Parameters<typeof findReports>[1]) =>
    findReports(reports, filter).map((r) => r.report_id);
  assert.ok(found({ library: "personal" }).includes(mine.id));
  assert.ok(!found({ library: "personal" }).includes(shared.id));
  assert.deepEqual(found({ library: "shared", text: "line 3" }), [shared.id]);

  assert.deepEqual(await itemOf("reader", shared.id), {
    ...kept,
    access: "owner",
    favorite: false,
    tags: [],
    opened_at: null,
    folder_ids: [],
  });
  assert.ok(
    !(await libraryOf("reader")).folders.some(({ id }) => id === folder.id),
  );
});

it("changes only what was sent, and repeats safely", async () => {
  const { id } = await newReport();
  await change("owner", id, { tags: ["Weekly"] });
  await change("owner", id, { favorite: true });
  const again = await change("owner", id, { favorite: true });
  assert.partialDeepStrictEqual(parseReportLibraryItem(ok(again)), {
    favorite: true,
    tags: ["Weekly"],
    opened_at: null,
  });
  const cleared = parseReportLibraryItem(
    ok(await change("owner", id, { tags: [] })),
  );
  assert.deepEqual([cleared.favorite, cleared.tags], [true, []]);
  const refused = await change("owner", id, { favorite: "yes" });
  assert.deepEqual(
    [refused.status, refused.body],
    [400, { error: "bad_request", field: "favorite" }],
  );
});

it("keeps both first changes when two devices make them together", async () => {
  const { id } = await newReport();
  const both = await Promise.all([
    change("owner", id, { favorite: true }),
    change("owner", id, { tags: ["Weekly"] }),
  ]);
  for (const res of both) ok(res);
  assert.partialDeepStrictEqual(await itemOf("owner", id), {
    favorite: true,
    tags: ["Weekly"],
  });
});

it("never shows a private report in another person's library or links", async () => {
  const report = await newReport();
  const unknown = randomUUID();
  const theirs = await newFolder("reader");
  for (const who of ["reader", "admin"] as const) {
    const library = await call(who, "GET", "report-library");
    assert.equal(library.status, 200);
    assert.ok(!library.text.includes(report.name));
    assert.ok(!library.text.includes(report.id));
    for (const id of [report.id, unknown]) {
      answers(await call(who, "GET", `reports/${id}`), 404, "not_found");
      answers(await change(who, id, { favorite: true }), 404, "not_found");
    }
  }
  for (const id of [report.id, unknown])
    answers(await rights("reader", theirs.id, id), 404, "not_found");

  ok(await grant(report.id, people.reader));
  assert.equal((await itemOf("reader", report.id))?.access, "viewer");
  assert.equal(await itemOf("admin", report.id), undefined);
});

it("shares a folder without giving access to a report in it", async () => {
  const report = await newReport();
  const open = await newReport();
  const folder = await newFolder();
  ok(await grant(open.id, people.reader));
  for (const { id } of [report, open])
    ok(await change("owner", id, { folder_id: folder.id }));
  assert.deepEqual(
    parseReportFolderPeople(ok(await shareFolder(folder.id, people.reader))),
    [{ person_id: people.reader, name: "Sample Reader" }],
  );

  const seen = await call("reader", "GET", "report-library");
  assert.ok(!seen.text.includes(report.name));
  assert.ok(!seen.text.includes(report.id));
  const library = parseReportLibrary(seen.body);
  const theirs = library.folders.find(({ id }) => id === folder.id);
  assert.deepEqual(theirs, { ...folder, access: "viewer", shared: true });
  assert.deepEqual(
    findReports(library.reports, { folder_id: folder.id }).map(
      (r) => r.report_id,
    ),
    [open.id],
  );
  answers(
    await call("reader", "GET", `reports/${report.id}`),
    404,
    "not_found",
  );
  assert.deepEqual(
    parseReportGrants(
      ok(await call("owner", "GET", `reports/${report.id}/grants`)),
    ),
    [],
  );
});

it("previews rights with no change, then grants one person separately", async () => {
  const report = await newReport();
  const folder = await newFolder();
  ok(await grant(report.id, people.other, "editor"));
  ok(await shareFolder(folder.id, people.reader));
  const reader = { person_id: people.reader, name: "Sample Reader" };
  const other = { person_id: people.other, name: "Sample Other" };

  const preview = async () => {
    const read = parseReportRights(
      ok(await rights("owner", folder.id, report.id)),
    );
    assert.ok(read);
    return read;
  };
  const now = await preview();
  assert.deepEqual(now, [
    {
      ...other,
      access: "editor",
      group_access: null,
      blocked: false,
      in_folder: false,
    },
    {
      ...reader,
      access: null,
      group_access: null,
      blocked: false,
      in_folder: true,
    },
  ]);
  assert.deepEqual(reportRightsChange(now), { gains: [], loses: [] });
  const choices = [{ person_id: people.reader, access: "viewer" as const }];
  assert.deepEqual(reportRightsChange(now, choices), {
    gains: [{ ...reader, from: null, to: "viewer" }],
    loses: [],
  });

  ok(await change("owner", report.id, { folder_id: folder.id }));
  assert.deepEqual(await preview(), now);
  assert.equal(await itemOf("reader", report.id), undefined);

  ok(await grant(report.id, people.reader));
  assert.partialDeepStrictEqual(await itemOf("reader", report.id), {
    access: "viewer",
    folder_ids: [folder.id],
  });
  ok(await change("owner", report.id, { folder_id: null }));
  const moved = await itemOf("reader", report.id);
  assert.deepEqual([moved?.access, moved?.folder_ids], ["viewer", []]);
});

it("tells only a report's owner who can open it", async () => {
  const report = await newReport();
  ok(await grant(report.id, people.reader, "editor"));
  const folder = await newFolder("reader");
  ok(await shareFolder(folder.id, people.other, "reader"));
  assert.equal(
    parseReportRights(ok(await rights("reader", folder.id, report.id))),
    null,
  );
  ok(await change("reader", report.id, { folder_id: folder.id }));
  const seen = await call("other", "GET", "report-library");
  assert.ok(!seen.text.includes(report.name));
});

it("lets only a folder's owner arrange, rename and share it", async () => {
  const report = await newReport();
  const folder = await newFolder();
  ok(await grant(report.id, people.reader));
  const attempts = async () => [
    await change("reader", report.id, { folder_id: folder.id }),
    await call("reader", "PUT", `report-folders/${folder.id}`, {
      name: "Taken over",
      revision: 1,
    }),
    await call("reader", "DELETE", `report-folders/${folder.id}`),
    await call("reader", "GET", `report-folders/${folder.id}/people`),
    await shareFolder(folder.id, people.other, "reader"),
    await rights("reader", folder.id, report.id),
  ];
  for (const res of await attempts()) answers(res, 404, "not_found");
  ok(await shareFolder(folder.id, people.reader));
  for (const res of await attempts()) answers(res, 403, "access_refused");
});

it("answers for a hidden folder as for one that never existed", async () => {
  const report = await newReport("reader");
  const hidden = await newFolder();
  const attempts = async (id: string) => [
    await call("reader", "PUT", `report-folders/${id}`, {
      name: "Renamed",
      revision: 1,
    }),
    await call("reader", "DELETE", `report-folders/${id}`),
    await call("reader", "GET", `report-folders/${id}/people`),
    await shareFolder(id, people.other, "reader"),
    await call(
      "reader",
      "DELETE",
      `report-folders/${id}/people/${people.other}`,
    ),
    await rights("reader", id, report.id),
    await change("reader", report.id, { folder_id: id }),
  ];
  for (const id of [hidden.id, randomUUID()])
    for (const res of await attempts(id)) answers(res, 404, "not_found");
  assert.deepEqual((await itemOf("reader", report.id))?.folder_ids, []);
});

it("never says that a new folder's id is someone else's", async () => {
  const hidden = await newFolder();
  const removed = await newFolder();
  const gone = await call("owner", "DELETE", `report-folders/${removed.id}`);
  assert.equal(gone.status, 204);
  const make = (who: Who, id: string, site: string) =>
    call(
      who,
      "PUT",
      `report-folders/${id}`,
      { name: `Copy ${id}`, revision: 0 },
      site,
    );
  for (const { id } of [hidden, removed]) {
    answers(await make("reader", id, north), 404, "not_found");
    answers(await make("outsider", id, south), 404, "not_found");
  }
  const kept = (await libraryOf("owner")).folders;
  assert.deepEqual(
    kept.find(({ id }) => id === hidden.id),
    hidden,
  );
  assert.ok(!kept.some(({ id }) => id === removed.id));
});

it("makes a folder once when two devices save it together", async () => {
  const id = randomUUID();
  const save = () =>
    call("owner", "PUT", `report-folders/${id}`, {
      name: `Folder ${id}`,
      revision: 0,
    });
  const [one, two] = await Promise.all([save(), save()]);
  const made = parseReportFolder(ok(one));
  assert.deepEqual([made.id, made.revision], [id, 1]);
  assert.deepEqual(parseReportFolder(ok(two)), made);
});

it("shares a folder only with a named person who can read the site", async () => {
  const folder = await newFolder();
  for (const person of [people.outsider, people.owner, randomUUID()])
    answers(await shareFolder(folder.id, person), 409, "person_not_here");
  ok(await shareFolder(folder.id, people.reader));
  ok(await shareFolder(folder.id, people.reader));
  const unshare = () =>
    call(
      "owner",
      "DELETE",
      `report-folders/${folder.id}/people/${people.reader}`,
    );
  for (const res of [await unshare(), await unshare()])
    assert.deepEqual(parseReportFolderPeople(ok(res)), []);
  assert.ok(!JSON.stringify(await libraryOf("reader")).includes(folder.name));
});

it("hides a revoked report at once and recovers its place when shared again", async () => {
  const report = await newReport();
  const folder = await newFolder("reader");
  ok(await grant(report.id, people.reader));
  ok(await grant(report.id, people.other));
  ok(await shareFolder(folder.id, people.other, "reader"));
  const place = { tags: ["Weekly"], favorite: true, folder_id: folder.id };
  ok(await change("reader", report.id, place));
  const otherSees = async () => (await itemOf("other", report.id))?.folder_ids;
  assert.deepEqual(await otherSees(), [folder.id]);

  ok(await revoke(report.id, people.reader));
  const hidden = await call("reader", "GET", "report-library");
  assert.ok(!hidden.text.includes(report.name));
  assert.ok(!hidden.text.includes(report.id));
  answers(
    await change("reader", report.id, { opened: true }),
    404,
    "not_found",
  );
  answers(await rights("reader", folder.id, report.id), 404, "not_found");
  assert.deepEqual(await otherSees(), []);

  ok(await grant(report.id, people.reader));
  assert.partialDeepStrictEqual(await itemOf("reader", report.id), {
    favorite: true,
    tags: ["Weekly"],
    folder_ids: [folder.id],
  });
});

it("follows overlapping grants as they are given and taken away", async () => {
  const report = await newReport();
  const folder = await newFolder();
  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [north, people.reader],
  );
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", member.rows[0]?.id ?? "", {
      roles: ["Technician"],
    }),
  );
  const crew = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_crew", {
      site_id: north,
      name: `Crew ${report.id}`,
      member_ids: JSON.stringify([people.reader]),
    }),
  );
  const byCrew: ReportAudience = { kind: "crew", crew_id: crew.id };
  ok(await change("owner", report.id, { folder_id: folder.id }));
  ok(await shareFolder(folder.id, people.reader));
  assert.equal(await itemOf("reader", report.id), undefined);

  ok(await setAudience(report.id, byCrew, "viewer"));
  assert.partialDeepStrictEqual(await itemOf("reader", report.id), {
    access: "viewer",
    folder_ids: [folder.id],
  });
  assert.equal(await itemOf("other", report.id), undefined);
  ok(await grant(report.id, people.reader, "editor"));
  ok(await change("reader", report.id, { favorite: true }));
  assert.equal((await itemOf("reader", report.id))?.access, "editor");

  ok(await revoke(report.id, people.reader));
  assert.partialDeepStrictEqual(await itemOf("reader", report.id), {
    access: "viewer",
    favorite: true,
  });

  ok(await setAudience(report.id, byCrew, null));
  const hidden = await call("reader", "GET", "report-library");
  assert.ok(!hidden.text.includes(report.name));
  assert.ok(!hidden.text.includes(report.id));
  assert.ok(hidden.text.includes(folder.id));
  answers(
    await change("reader", report.id, { favorite: false }),
    404,
    "not_found",
  );
});

it("hides a report from a blocked person, whatever grants and folders reach them", async () => {
  const report = await newReport();
  const shared = await newFolder();
  const theirs = await newFolder("reader");
  ok(await change("owner", report.id, { folder_id: shared.id }));
  ok(await shareFolder(shared.id, people.reader));
  ok(await shareFolder(theirs.id, people.other, "reader"));
  ok(await setAudience(report.id, wholeSite, "viewer"));
  ok(await grant(report.id, people.reader, "editor"));
  ok(await change("reader", report.id, { folder_id: theirs.id }));
  assert.deepEqual((await itemOf("other", report.id))?.folder_ids, [theirs.id]);

  ok(await setBlock(report.id, people.reader, true));
  const hidden = await call("reader", "GET", "report-library");
  assert.ok(!hidden.text.includes(report.name));
  assert.ok(!hidden.text.includes(report.id));
  for (const id of [report.id, randomUUID()]) {
    answers(await change("reader", id, { opened: true }), 404, "not_found");
    answers(await rights("reader", theirs.id, id), 404, "not_found");
  }
  assert.partialDeepStrictEqual(await itemOf("other", report.id), {
    access: "viewer",
    folder_ids: [],
  });

  ok(await setBlock(report.id, people.reader, false));
  const back = await itemOf("reader", report.id);
  assert.equal(back?.access, "editor");
  assert.deepEqual(new Set(back?.folder_ids), new Set([shared.id, theirs.id]));
});

it("previews rights over every grant and block, never listing the owner", async () => {
  const report = await newReport();
  const folder = await newFolder();
  ok(await setAudience(report.id, wholeSite, "viewer"));
  ok(await grant(report.id, people.other, "editor"));
  ok(await setBlock(report.id, people.reader, true));
  ok(await shareFolder(folder.id, people.reader));
  const read = parseReportRights(
    ok(await rights("owner", folder.id, report.id)),
  );
  assert.ok(read);
  const other = { person_id: people.other, name: "Sample Other" };
  assert.deepEqual(read, [
    {
      ...other,
      access: "editor",
      group_access: "viewer",
      blocked: false,
      in_folder: false,
    },
    {
      person_id: people.reader,
      name: "Sample Reader",
      access: null,
      group_access: "viewer",
      blocked: true,
      in_folder: true,
    },
  ]);
  assert.deepEqual(
    reportRightsChange(read, [
      { person_id: people.other, access: null },
      { person_id: people.reader, access: "editor" },
    ]),
    { gains: [], loses: [{ ...other, from: "editor", to: "viewer" }] },
  );

  ok(await revoke(report.id, people.other));
  ok(await grant(report.id, people.reader, "editor"));
  assert.equal((await itemOf("other", report.id))?.access, "viewer");
  assert.equal(await itemOf("reader", report.id), undefined);
});

it("renames a folder by revision, and removing it keeps its reports", async () => {
  const report = await newReport();
  const folder = await newFolder();
  const save = (name: string, revision: number, id: string = folder.id) =>
    call("owner", "PUT", `report-folders/${id}`, { name, revision });
  assert.equal(parseReportFolder(ok(await save(folder.name, 0))).revision, 1);
  const name = `Weekly ${folder.id}`;
  assert.equal(parseReportFolder(ok(await save(name, 1))).revision, 2);
  answers(await save("Late", 1), 409, "changed");
  answers(await save(name.toUpperCase(), 0, randomUUID()), 409, "name_taken");
  answers(await save("Never made", 1, randomUUID()), 404, "not_found");

  ok(await change("owner", report.id, { folder_id: folder.id }));
  const remove = () => call("owner", "DELETE", `report-folders/${folder.id}`);
  assert.equal((await remove()).status, 204);
  assert.equal((await remove()).status, 204);
  assert.deepEqual((await itemOf("owner", report.id))?.folder_ids, []);
  answers(
    await change("owner", report.id, { folder_id: folder.id }),
    404,
    "not_found",
  );
  answers(await rights("owner", folder.id, report.id), 404, "not_found");
});

it("keeps a library to its site and to people who can read it now", async () => {
  const report = await newReport();
  const folder = await newFolder();
  const far = await call("owner", "GET", "report-library", undefined, south);
  assert.ok(!far.text.includes(report.name));
  assert.ok(!far.text.includes(folder.name));
  answers(
    await call(
      "owner",
      "PATCH",
      `report-library/${report.id}`,
      { favorite: true },
      south,
    ),
    404,
    "not_found",
  );

  ok(await shareFolder(folder.id, people.other));
  ok(await grant(report.id, people.other));
  const member = await h.pool.query<{ id: string }>(
    "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
    [north, people.other],
  );
  const setRoles = (roles: string[]) =>
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.rows[0]?.id ?? "", { roles }),
    );
  await setRoles(["Requester"]);
  answers(await call("other", "GET", "report-library"), 404, "not_found");
  assert.deepEqual(
    parseReportRights(ok(await rights("owner", folder.id, report.id))),
    [],
  );
  await setRoles(["Viewer"]);
});

it("drops a person who left the site from the rights preview, grants and all", async () => {
  const report = await newReport();
  const folder = await newFolder();
  const member = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: north,
      person_id: people.outsider,
      roles: ["Viewer"],
    }),
  );
  ok(await grant(report.id, people.outsider, "editor"));
  ok(await shareFolder(folder.id, people.outsider));
  const listed = async () => {
    const read = parseReportRights(
      ok(await rights("owner", folder.id, report.id)),
    );
    return read?.map(({ person_id, access }) => [person_id, access]);
  };
  assert.deepEqual(await listed(), [[people.outsider, "editor"]]);
  ok(await call("outsider", "GET", `reports/${report.id}`));

  await withActor(h.pool, h.admin, (tx) =>
    removeRecord(tx, "site_member", member.id, { roles: [] }),
  );
  assert.deepEqual(await listed(), []);
  answers(
    await call("outsider", "GET", `reports/${report.id}`),
    404,
    "not_found",
  );
  ok(await call("outsider", "GET", "report-library", undefined, south));
});

it("audits organizing but not opening, outside the site's audit list", async () => {
  const report = await newReport();
  ok(await change("owner", report.id, { tags: ["Private tag"] }));
  ok(await change("owner", report.id, { opened: true }));
  const entries = await h.pool.query<{ action: string }>(
    `SELECT action FROM audit_entry
     WHERE table_name = 'report_library_entry'
       AND after_value ->> 'report_id' = $1`,
    [report.id],
  );
  assert.deepEqual(entries.rows, [{ action: "create" }]);
  const trail = await call("admin", "GET", "audit");
  assert.equal(trail.status, 200);
  assert.doesNotMatch(trail.text, /Private tag|report_library|report_folder/);
});

it("has the database hold a library to its person and a folder to its owner", async () => {
  const report = await newReport();
  const folder = await newFolder();
  const theirs = await newFolder("reader");
  const add = (actor: string, table: string, fields: object) =>
    withActor(h.appPool, actor, (tx) =>
      createRecord(tx, table, { site_id: north, ...fields }),
    );
  const entry = { report_id: report.id, person_id: people.owner };
  const share = { folder_id: folder.id, person_id: people.reader };
  await assert.rejects(
    add(people.reader, "report_library_entry", entry),
    /report_not_owner/,
  );
  await assert.rejects(
    add(people.owner, "report_library_entry", {
      ...entry,
      folder_id: theirs.id,
    }),
    /report_library_entry_folder/,
  );
  await assert.rejects(
    add(people.reader, "report_folder_share", share),
    /report_not_owner/,
  );
  await assert.rejects(
    add(people.owner, "report_folder_share", {
      ...share,
      person_id: people.owner,
    }),
    /report_owner_granted/,
  );
  await assert.rejects(
    add(people.owner, "report_folder_share", { ...share, site_id: south }),
    /report_folder_share_folder/,
  );
});
