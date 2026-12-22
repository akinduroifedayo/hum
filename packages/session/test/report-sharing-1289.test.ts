import assert from "node:assert/strict";
import { it } from "node:test";
import {
  parseReportSharing,
  parseSaveReportAudience,
  ReportProblem,
} from "../src/index.ts";

const crew = "20000000-0000-4000-8000-00000000000a";
const person = "20000000-0000-4000-8000-00000000000b";

const refuses = (read: () => unknown, field: string) =>
  assert.throws(
    read,
    (err) => err instanceof ReportProblem && err.field === field,
  );

it("reads a grant to a crew, a role or the site, and its removal", () => {
  for (const audience of [
    { kind: "crew", crew_id: crew },
    { kind: "role", role: "Team lead" },
    { kind: "site" },
  ])
    for (const access of ["viewer", "editor", null])
      assert.deepEqual(parseSaveReportAudience({ audience, access }), {
        audience,
        access,
      });
  assert.deepEqual(
    parseSaveReportAudience({
      audience: { kind: "crew", crew_id: crew.toUpperCase() },
      access: "viewer",
    }).audience,
    { kind: "crew", crew_id: crew },
  );
});

it("refuses an audience it can't read whole", () => {
  for (const audience of [
    null,
    { kind: "person" },
    { kind: "crew" },
    { kind: "crew", crew_id: "Packaging" },
    { kind: "role", role: "Owner" },
    { kind: "site", crew_id: crew },
  ])
    refuses(
      () => parseSaveReportAudience({ audience, access: "viewer" }),
      "audience",
    );
  const audience = { kind: "site" };
  refuses(
    () => parseSaveReportAudience({ audience, access: "owner" }),
    "access",
  );
  refuses(() => parseSaveReportAudience({ audience }), "access");
});

it("reads who a report is shared with, and refuses a repeated entry", () => {
  const grant = {
    audience: { kind: "crew", crew_id: crew },
    name: "Packaging crew",
    access: "viewer",
  };
  const reader = {
    person_id: person,
    name: "Sample Reader",
    access: "editor",
    through: [
      { audience: { kind: "person" }, access: "editor" },
      { audience: grant.audience, access: "viewer" },
    ],
  };
  const block = { person_id: crew, name: "Sample Other" };
  const body = { audiences: [grant], blocks: [block], readers: [reader] };
  assert.deepEqual(parseReportSharing(body), body);
  refuses(
    () => parseReportSharing({ ...body, audiences: [grant, grant] }),
    "audience",
  );
  refuses(
    () => parseReportSharing({ ...body, blocks: [block, block] }),
    "access",
  );
  refuses(
    () => parseReportSharing({ ...body, readers: [reader, reader] }),
    "access",
  );
});
