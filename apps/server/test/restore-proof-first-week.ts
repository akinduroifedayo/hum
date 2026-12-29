import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  firstWeekProgress,
  newReportChart,
  parseFirstWeek,
} from "@hum/session";
import type pg from "pg";
import { createApp } from "../src/app.ts";
import { callHeaders, type SyncHarness, services } from "./sync-harness.ts";

export function firstWeekCalls(app: SyncHarness["app"], token: string) {
  return async (method: string, path: string, body?: object, status = 200) => {
    const res = await app.request(`http://hum.test/api${path}`, {
      method,
      headers: callHeaders({ authorization: `Bearer ${token}` }),
      ...(body && { body: JSON.stringify(body) }),
    });
    const result: unknown = await res.json();
    assert.equal(res.status, status, JSON.stringify(result));
    return result;
  };
}

// A saved report gives the completed step a real record to point to.
export async function seedFirstWeek(app: SyncHarness["app"], token: string) {
  const call = firstWeekCalls(app, token);
  const read = async () => parseFirstWeek(await call("GET", "/first-week"));
  const { install, site_id } = await read();
  const report = randomUUID();
  await call("PUT", `/sites/${site_id}/reports/${report}`, {
    name: "Mill backlog",
    revision: 0,
    definition: { charts: [newReportChart(randomUUID(), "backlog_count")] },
  });
  await call("POST", "/first-week/report-opened", {
    install,
    site_id,
    report_id: report,
  });
  await call("PUT", "/first-week/steps/data", { install, skipped: true });
  await call("PUT", "/first-week/visibility", { install, hidden: true });
  const list = await read();
  const progress = firstWeekProgress(list.steps);
  assert.equal(list.hidden, true);
  assert.equal(progress.steps[5]?.state, "done");
  assert.equal(progress.steps[0]?.state, "skipped");
  assert.equal(progress.next, "labels");
  return { list, report };
}

// Keep every column for the scoped proof,
// including timestamp precision, and resolve the references on both installs.
export async function firstWeekRecord(pool: pg.Pool) {
  const { rows } = await pool.query<{
    id: string;
    fields: Record<string, unknown>;
    owner: string;
    site: string;
    report: string;
  }>(`SELECT l.id, to_jsonb(l) AS fields, p.id AS owner, s.id AS site, r.id AS report
      FROM first_week_list l
      LEFT JOIN person p ON p.id = l.person_id AND p.organisation_id = l.organisation_id
      LEFT JOIN site s ON s.id = l.site_id AND s.organisation_id = l.organisation_id
      LEFT JOIN report r ON r.id = (l.done #>> '{report,record_id}')::uuid AND r.site_id = s.id`);
  assert.equal(rows.length, 1, "expected one first_week_list");
  const row = rows[0];
  assert.ok(row);
  return row;
}

export async function checkFirstWeek(
  pool: pg.Pool,
  admin: string,
  other: string,
  password: string,
  source: Awaited<ReturnType<typeof seedFirstWeek>>,
) {
  const api = services(pool);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: api,
  });
  const signed = await api.auth.signIn({
    email: "ada@example.test",
    password,
    client: "phone",
    device_id: randomUUID(),
  });
  assert.ok(signed.ok);
  const call = firstWeekCalls(app, signed.token);
  const list = parseFirstWeek(await call("GET", "/first-week"));
  assert.notEqual(list.install, source.list.install);
  assert.deepEqual(list, { ...source.list, install: list.install });
  assert.equal(firstWeekProgress(list.steps).next, "labels");

  const reset = await api.people.issueLink(admin, other);
  assert.ok("link" in reset);
  const second = await api.people.useLink(
    reset.link.token,
    password,
    "phone",
    randomUUID(),
  );
  assert.ok(second.ok);
  assert.equal(second.view.person.id, other);
  const denied = firstWeekCalls(app, second.token);
  assert.deepEqual(await denied("GET", "/first-week", undefined, 404), {
    error: "not_found",
  });
}
