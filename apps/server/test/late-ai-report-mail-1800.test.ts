import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import {
  isReportBacklogChart,
  newReportChart,
  reportBacklogResult,
  reportLink,
} from "@hum/session";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { mayEmail } from "../src/notification-mail.ts";
import { createReportBuilderService } from "../src/report-builder.ts";
import { createReportSchedules } from "../src/report-schedules.ts";
import { createReportSummariser } from "../src/report-summary.ts";
import { gatedAi, setAi } from "./late-ai-race.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// A scheduled report's email goes out whatever happens to its AI summary
// (#1800): an answer that comes back after AI went off is left out of it.

const PUBLIC_URL = "https://hum.example.test";
const secretKey = Buffer.alloc(32, 12);
/** 07:00 on a Monday in Berlin, half an hour before the daily run. */
const MONDAY = Date.parse("2027-01-04T06:00:00Z");
const AFTER_RUN = MONDAY + 31 * 60_000;
const SUMMARY = "Nothing is late.";

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h?.close());

it("sends the email with the summary, and without it once AI has been off", async () => {
  const owner = await h.person("Sample Owner");
  const reader = await h.person("Sample Reader");
  /** The text of the one email a daily report sends, AI changing at `moment`. */
  async function emailed(
    moment?: "afterHeaders" | "afterAnswer",
    back = false,
  ) {
    const site = (await h.createSite("Sample Plant", [owner, reader])).id;
    const set = (change: Parameters<typeof setAi>[3]) =>
      setAi(h.appPool, h.admin, site, change);
    await set({ mode: "on" });
    const saved = await createMailSetup({
      pool: h.appPool,
      secretKey,
      sendTest: async () => null,
    }).save(h.admin, site, {
      host: "smtp.example.test",
      port: 587,
      security: "starttls",
      from_name: "Sample Maintenance",
      from_address: "maintenance@example.test",
    });
    assert.ok("status" in saved);
    const builder = createReportBuilderService({ pool: h.appPool });
    const report = randomUUID();
    await builder.save(owner, site, report, {
      name: `Backlog ${report}`,
      revision: 0,
      definition: { charts: [newReportChart(randomUUID(), "backlog_count")] },
    });
    await builder.grant(owner, site, report, reader, "viewer");

    const ai = gatedAi(h.appPool);
    ai.reply = () => ({ answer: SUMMARY });
    let clock = MONDAY;
    const schedules = createReportSchedules({
      pool: h.appPool,
      live: async (_person, _site, { charts }) =>
        charts.map((chart) => {
          assert.ok(isReportBacklogChart(chart));
          return reportBacklogResult(chart, {
            state: "available",
            site_id: site,
            as_of: new Date(clock).toISOString(),
            definition: "Backlog",
            orders: [],
            limits: { count: null, hours: null },
          });
        }),
      mail: { secretKey, publicUrl: PUBLIC_URL },
      summarise: createReportSummariser(ai.gateway),
      now: () => clock,
    });
    const made = await schedules.save(owner, site, report, randomUUID(), {
      cadence: { kind: "daily" },
      time: "07:30",
      recipient_ids: [reader],
      ai_summary: true,
      revision: 0,
    });
    assert.ok(!("error" in made), JSON.stringify(made));
    const link = reportLink(PUBLIC_URL, site, report);
    const texts: string[] = [];
    const dispatcher = createMailDispatcher({
      pool: h.appPool,
      secretKey,
      maySend: mayEmail,
      compose: (due) => schedules.compose(due),
      send: async ({ text }) => {
        if (text.includes(link)) texts.push(text);
        return null;
      },
    });
    if (moment)
      ai.at(moment, async () => {
        await set({ mode: "off" });
        if (back) await set({ mode: "on" });
      });
    clock = AFTER_RUN;
    await schedules.sweep();
    for (let pass = 0; pass < 3; pass += 1) await dispatcher.dispatch();
    assert.equal(ai.sent.length, 1);
    assert.equal(texts.length, 1, "the email goes out either way");
    return texts[0] ?? "";
  }
  assert.match(await emailed(), new RegExp(SUMMARY));
  for (const moment of ["afterHeaders", "afterAnswer"] as const)
    for (const back of [false, true])
      assert.doesNotMatch(
        await emailed(moment, back),
        new RegExp(`${SUMMARY}|AI summary`),
      );
});
