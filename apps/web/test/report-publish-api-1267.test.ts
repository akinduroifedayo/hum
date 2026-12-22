import assert from "node:assert/strict";
import { it } from "node:test";
import { newReportChart } from "@hum/session";
import { createReportBuilderApi } from "../src/report-builder-api.ts";

const id = "20000000-0000-4000-8000-000000000001";
const report = "20000000-0000-4000-8000-000000000002";
const person = "20000000-0000-4000-8000-000000000003";
const content = {
  name: "Backlog",
  definition: { charts: [newReportChart(id, "backlog_count")] },
};
const asked = { ...content, report_id: report, base: 1, revision: 0 };
const draft = { ...asked, id, revision: 1 };
const published = { ...content, id: report, revision: 2, access: "editor" };
const grant = { person_id: person, name: "Sample Reader", access: "viewer" };

function api(status: number, body: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const reports = createReportBuilderApi(async (path, init) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(body === null ? null : JSON.stringify(body), {
      status,
    });
  });
  return { reports, calls };
}

it("saves, recovers, publishes and discards a draft", async () => {
  const saving = api(200, draft);
  assert.deepEqual(await saving.reports.saveDraft("s 1", id, asked), {
    ok: true,
    value: draft,
  });
  const listing = api(200, { drafts: [draft] });
  assert.deepEqual(await listing.reports.drafts("s 1"), {
    ok: true,
    value: [draft],
  });
  const publishing = api(200, published);
  assert.deepEqual(await publishing.reports.publish("s 1", id, 1), {
    ok: true,
    value: published,
  });
  const discarding = api(204, null);
  assert.deepEqual(await discarding.reports.discardDraft("s 1", id, 1), {
    ok: true,
    value: undefined,
  });
  const one = `/api/sites/s%201/report-drafts/${id}`;
  assert.deepEqual(
    [
      ...saving.calls,
      ...listing.calls,
      ...publishing.calls,
      ...discarding.calls,
    ],
    [
      ["PUT", one, asked],
      ["GET", "/api/sites/s%201/report-drafts", null],
      ["POST", `${one}/publish`, { revision: 1 }],
      ["DELETE", `${one}?revision=1`, {}],
    ],
  );
});

it("says when a newer draft kept a discard from landing", async () => {
  const { reports } = api(409, { error: "changed" });
  assert.deepEqual(await reports.discardDraft("s1", id, 1), {
    ok: false,
    error: { error: "changed" },
  });
});

it("lists, gives and takes back one person's access", async () => {
  const { reports, calls } = api(200, { grants: [grant] });
  const listed = { ok: true, value: [grant] };
  assert.deepEqual(await reports.grants("s1", report), listed);
  assert.deepEqual(await reports.grant("s1", report, person, "viewer"), listed);
  assert.deepEqual(await reports.revoke("s1", report, person), listed);
  const all = `/api/sites/s1/reports/${report}/grants`;
  assert.deepEqual(calls, [
    ["GET", all, null],
    ["PUT", `${all}/${person}`, { access: "viewer" }],
    ["DELETE", `${all}/${person}`, {}],
  ]);
});

it("passes on why a publish was refused", async () => {
  for (const [status, error] of [
    [403, "access_refused"],
    [404, "not_found"],
    [409, "changed"],
  ] as const)
    assert.deepEqual(
      await api(status, { error }).reports.publish("s1", id, 1),
      {
        ok: false,
        error: { error },
      },
    );
});
