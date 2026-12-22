import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import {
  newReportChart,
  parseSavedReport,
  parseSavedReportDraft,
} from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

let harness: SyncHarness;

before(async () => {
  harness = await startSyncHarness();
});
after(() => harness?.close());

it("refuses to confirm publication of an older revision of the same draft", async () => {
  const author = await harness.person("Sample Revision Author");
  const site = (await harness.createSite("Example Revision Site", [author])).id;
  const firstTab = (await harness.signIn(author)).token;
  const secondTab = (await harness.signIn(author)).token;
  const report = randomUUID();
  const draft = randomUUID();
  const definition = {
    charts: [newReportChart(randomUUID(), "backlog_count")],
  };
  async function send(
    token: string,
    method: string,
    path: string,
    body: object,
  ) {
    const response = await harness.app.request(`/api/sites/${site}/${path}`, {
      method,
      headers: { ...harness.bearer(token), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }

  const original = await send(firstTab, "PUT", `reports/${report}`, {
    name: "Stale publish example",
    revision: 0,
    definition,
  });
  assert.equal(original.status, 200);
  const base = parseSavedReport(original.body).revision;
  async function save(token: string, revision: number, name: string) {
    const response = await send(token, "PUT", `report-drafts/${draft}`, {
      report_id: report,
      base,
      revision,
      name,
      definition,
    });
    assert.equal(response.status, 200);
    return parseSavedReportDraft(response.body);
  }
  const publish = (token: string, revision: number) =>
    send(token, "POST", `report-drafts/${draft}/publish`, { revision });

  const older = await save(firstTab, 0, "First-tab draft");
  const newer = await save(secondTab, older.revision, "Second-tab draft");
  const published = await publish(secondTab, newer.revision);
  assert.equal(published.status, 200);
  assert.equal(parseSavedReport(published.body).name, newer.name);
  assert.deepEqual(await publish(secondTab, newer.revision), published);

  assert.deepEqual(await publish(firstTab, older.revision), {
    status: 409,
    body: { error: "changed" },
  });
});
