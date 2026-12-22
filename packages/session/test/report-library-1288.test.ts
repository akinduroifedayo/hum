import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  findReports,
  parseReportFolderPeople,
  parseReportLibrary,
  parseReportLibraryChange,
  parseReportRights,
  parseSaveReportFolder,
  type ReportLibraryItem,
  ReportProblem,
  type ReportRightsPerson,
  recentReports,
  reportRightsChange,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const me = { person_id: id(90), name: "Sample Owner" };
const colleague = { person_id: id(91), name: "Zoë Example" };
const item = (
  n: number,
  name: string,
  over: Partial<ReportLibraryItem> = {},
): ReportLibraryItem => ({
  report_id: id(n),
  name,
  access: "owner",
  owner: me,
  favorite: false,
  tags: [],
  opened_at: null,
  folder_ids: [],
  ...over,
});

const backlog = item(1, "Backlog by line", {
  tags: ["Line 3"],
  favorite: true,
  opened_at: "2026-12-20T08:00:00.000Z",
});
const compliance = item(2, "PM compliance", {
  access: "viewer",
  owner: colleague,
  folder_ids: [id(50)],
  opened_at: "2026-12-21T08:00:00.000Z",
});
const hours = item(3, "Café hours");
const library = [backlog, compliance, hours];

const refuses = (run: () => unknown, field: string) =>
  assert.throws(
    run,
    (err) => err instanceof ReportProblem && err.field === field,
  );

describe("finding reports in a library", () => {
  const found = (filter: Parameters<typeof findReports>[1]) =>
    findReports(library, filter).map(({ report_id }) => report_id);

  it("searches names, tags and owners, accents and case aside", () => {
    assert.deepEqual(found({ text: " BACKLOG " }), [id(1)]);
    assert.deepEqual(found({ text: "line 3" }), [id(1)]);
    assert.deepEqual(found({ text: "zoe" }), [id(2)]);
    assert.deepEqual(found({ text: "cafe" }), [id(3)]);
    assert.deepEqual(found({ text: "nothing like it" }), []);
    assert.deepEqual(found({ text: "" }), [id(1), id(2), id(3)]);
  });

  it("combines personal or shared, favorite, tag and folder", () => {
    assert.deepEqual(found({ library: "personal" }), [id(1), id(3)]);
    assert.deepEqual(found({ library: "shared" }), [id(2)]);
    assert.deepEqual(found({ favorite: true }), [id(1)]);
    assert.deepEqual(found({ tag: "LINE 3" }), [id(1)]);
    assert.deepEqual(found({ tag: "Line" }), []);
    assert.deepEqual(found({ folder_id: id(50) }), [id(2)]);
    assert.deepEqual(found({ folder_id: null }), [id(1), id(3)]);
    assert.deepEqual(found({ library: "shared", favorite: true }), []);
  });

  it("lists the reports opened last first, and never an unopened one", () => {
    assert.deepEqual(recentReports(library, 5), [compliance, backlog]);
    assert.deepEqual(recentReports(library, 1), [compliance]);
  });
});

describe("previewing who gains or loses rights", () => {
  const person = (
    n: number,
    access: ReportRightsPerson["access"],
    over: Partial<ReportRightsPerson> = {},
  ): ReportRightsPerson => ({
    person_id: id(n),
    name: `Person ${n}`,
    access,
    group_access: null,
    blocked: false,
    in_folder: true,
    ...over,
  });
  const people = [
    person(10, null),
    person(11, "viewer"),
    person(12, "editor"),
    person(13, "viewer"),
  ];

  it("changes nobody by default", () => {
    assert.deepEqual(reportRightsChange(people), { gains: [], loses: [] });
  });

  it("shows only the people whose rights the owner chose to change", () => {
    const { gains, loses } = reportRightsChange(people, [
      { person_id: id(10), access: "viewer" },
      { person_id: id(11), access: "editor" },
      { person_id: id(12), access: "viewer" },
      { person_id: id(13), access: "viewer" },
    ]);
    const change = (n: number, from: string | null, to: string | null) => ({
      person_id: id(n),
      name: `Person ${n}`,
      from,
      to,
    });
    assert.deepEqual(gains, [
      change(10, null, "viewer"),
      change(11, "viewer", "editor"),
    ]);
    assert.deepEqual(loses, [change(12, "editor", "viewer")]);
    assert.deepEqual(
      reportRightsChange(people, [{ person_id: id(12), access: null }]).loses,
      [change(12, "editor", null)],
    );
  });

  it("counts what a person's groups still give them", () => {
    const viewing = person(20, "editor", { group_access: "viewer" });
    const editing = person(21, "editor", { group_access: "editor" });
    const choices = [
      { person_id: id(20), access: null },
      { person_id: id(21), access: "viewer" as const },
    ];
    assert.deepEqual(reportRightsChange([viewing, editing], choices), {
      gains: [],
      loses: [
        {
          person_id: id(20),
          name: "Person 20",
          from: "editor",
          to: "viewer",
        },
      ],
    });
  });

  it("promises nothing to a blocked person", () => {
    const blocked = person(22, null, { group_access: "viewer", blocked: true });
    for (const access of ["editor", null] as const)
      assert.deepEqual(
        reportRightsChange([blocked], [{ person_id: id(22), access }]),
        { gains: [], loses: [] },
      );
  });
});

describe("reading library requests and answers", () => {
  it("keeps only the parts of a change that were sent", () => {
    assert.deepEqual(parseReportLibraryChange({ favorite: true }), {
      favorite: true,
    });
    assert.deepEqual(
      parseReportLibraryChange({
        tags: [" Line 3 ", "Weekly"],
        folder_id: null,
        opened: true,
      }),
      { tags: ["Line 3", "Weekly"], folder_id: null, opened: true },
    );
  });

  it("refuses a change it can't keep whole", () => {
    refuses(() => parseReportLibraryChange({}), "definition");
    refuses(() => parseReportLibraryChange(null), "definition");
    refuses(
      () => parseReportLibraryChange({ favorite: true, access: "editor" }),
      "definition",
    );
    refuses(() => parseReportLibraryChange({ favorite: "yes" }), "favorite");
    refuses(() => parseReportLibraryChange({ opened: false }), "opened");
    refuses(() => parseReportLibraryChange({ folder_id: "x" }), "folder");
    for (const tags of [
      "Line 3",
      [""],
      ["Line 3", "line 3"],
      ["x".repeat(41)],
      Array.from({ length: 21 }, (_, n) => `Tag ${n}`),
    ])
      refuses(() => parseReportLibraryChange({ tags }), "tags");
  });

  it("names a folder like a report", () => {
    assert.deepEqual(parseSaveReportFolder({ name: " Weekly ", revision: 0 }), {
      name: "Weekly",
      revision: 0,
    });
    refuses(() => parseSaveReportFolder({ name: " ", revision: 0 }), "name");
    refuses(
      () => parseSaveReportFolder({ name: "x".repeat(81), revision: 0 }),
      "name",
    );
    refuses(
      () => parseSaveReportFolder({ name: "Weekly", revision: -1 }),
      "revision",
    );
    refuses(
      () => parseSaveReportFolder({ name: "Weekly", revision: 0, people: [] }),
      "definition",
    );
  });

  it("reads a library, a folder's people and a rights preview", () => {
    const folder = {
      id: id(50),
      revision: 1,
      name: "Weekly",
      access: "viewer",
      owner: colleague,
      shared: true,
    };
    const answer = { reports: library, folders: [folder] };
    assert.deepEqual(parseReportLibrary(answer), answer);
    assert.deepEqual(parseReportFolderPeople({ people: [colleague] }), [
      colleague,
    ]);
    const reader = {
      ...colleague,
      access: null,
      group_access: "viewer",
      blocked: true,
      in_folder: true,
    };
    assert.deepEqual(parseReportRights({ people: [reader] }), [reader]);
    assert.equal(parseReportRights({ people: null }), null);
    const editor = { ...reader, access: "editor", group_access: null };
    assert.deepEqual(parseReportRights({ people: [editor] }), [editor]);
    for (const wrong of [
      { access: "admin" },
      { group_access: "owner" },
      { blocked: undefined },
    ])
      refuses(
        () => parseReportRights({ people: [{ ...reader, ...wrong }] }),
        "access",
      );
  });
});
