import assert from "node:assert/strict";
import { it } from "node:test";
import { newReportChart, reportLink } from "@hum/session";
import { emailLink } from "../src/links.ts";
import { createReportBuilderApi } from "../src/report-builder-api.ts";
import { reportLanding } from "../src/report-link.ts";

const REPORT = "a0000000-0000-4000-8000-000000000001";
const SITE = "b0000000-0000-4000-8000-000000000002";
const link = { kind: "report", id: REPORT, siteId: SITE } as const;

function land(status: number, body: unknown, sites = [{ id: SITE }]) {
  const asked: string[] = [];
  const { open } = createReportBuilderApi(async (path) => {
    asked.push(String(path));
    return new Response(JSON.stringify(body), { status });
  });
  return reportLanding(link, sites, open).then((landing) => ({
    landing,
    asked,
  }));
}

const saved = (measure: "backlog_count" | "pm_compliance") => ({
  id: REPORT,
  name: "Sample weekly report",
  revision: 1,
  access: "viewer",
  definition: { charts: [newReportChart(REPORT, measure)] },
});

it("reads the link a scheduled report's email carries", () => {
  const { search } = new URL(
    reportLink("https://hum.example.test", SITE, REPORT),
  );
  assert.deepEqual(emailLink(search), link);
  assert.deepEqual(
    emailLink(`?report=${REPORT.toUpperCase()}&site=${SITE.toUpperCase()}`),
    link,
  );
});

it("refuses a report link without two whole ids", () => {
  for (const search of [
    `?report=${REPORT}`,
    `?site=${SITE}`,
    `?report=${REPORT}&site=`,
    `?report=${REPORT}&site=../api`,
    `?report=../people&site=${SITE}`,
    `?report=${REPORT}x&site=${SITE}`,
  ])
    assert.equal(emailLink(search), null, search);
});

it("asks Hum again, then lands on the site's nearest standard report", async () => {
  for (const [measure, view] of [
    ["backlog_count", "backlog"],
    ["pm_compliance", "pm-compliance"],
  ] as const) {
    const { landing, asked } = await land(200, saved(measure));
    assert.deepEqual(asked, [`/api/sites/${SITE}/reports/${REPORT}`]);
    assert.partialDeepStrictEqual(landing, {
      kind: "reports",
      siteId: SITE,
      view,
    });
    assert.match(landing.message, /Sample weekly report/);
  }
});

it("opens nothing, and says the same, for a missing report or an unknown site", async () => {
  const missing = await land(404, { error: "not_found" });
  const elsewhere = await land(200, saved("backlog_count"), []);
  assert.equal(missing.landing.kind, "stay");
  assert.deepEqual(elsewhere.landing, missing.landing);
  assert.deepEqual(elsewhere.asked, []);
});

it("doesn't call a report gone when Hum couldn't check it", async () => {
  const gone = await land(404, { error: "not_found" });
  const failed = await land(500, {});
  assert.equal(failed.landing.kind, "stay");
  assert.notEqual(failed.landing.message, gone.landing.message);
});
