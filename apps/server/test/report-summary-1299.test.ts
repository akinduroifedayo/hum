import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { newReportChart, reportBacklogResult } from "@hum/session";
import { type AiConfig, createAiGateway, NO_AI } from "../src/ai.ts";
import { createReportSummariser } from "../src/report-summary.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const config: AiConfig = {
  ...NO_AI,
  install: "cloud",
  managed: {
    profile: {
      id: "sample-ai",
      label: "Sample AI",
      base_url: "https://ai.example.test",
      check_path: "/check",
      request_path: "/run",
    },
    secret: "sample-key",
  },
};

let h: SyncHarness;
let siteId = "";
before(async () => {
  h = await startSyncHarness();
  siteId = (await h.createSite("Sample Summary Plant", [])).id;
});
after(() => h?.close());

const chart = newReportChart(randomUUID(), "backlog_count");
assert.ok(chart.measure !== "pm_compliance");
const results = [
  reportBacklogResult(chart, {
    state: "available",
    site_id: randomUUID(),
    as_of: "2027-01-04T06:00:00.000Z",
    definition: "Backlog",
    orders: [
      {
        id: randomUUID(),
        code: "WO-41",
        title: "Sample seal check",
        status: "approved",
        priority: 3,
        scheduled_day: null,
        scheduled_shift_id: null,
        estimated_hours: 1.5,
        planned_headcount: 1,
        labour_hours_override: null,
        asset: null,
        locations: [],
        assigned: [{ id: randomUUID(), name: "Sample Technician" }],
      },
    ],
  }),
];

function ask(
  answer: (init?: RequestInit) => Response | Promise<Response>,
  { ai = config, signal = AbortSignal.timeout(20_000) } = {},
) {
  const bodies: string[] = [];
  const summarise = createReportSummariser(
    createAiGateway({
      pool: h.appPool,
      config: ai,
      fetch: async (_url, init) => {
        bodies.push(String(init?.body));
        return answer(init);
      },
    }),
  );
  return {
    bodies,
    summary: summarise({ siteId, name: "Sample report", results }, signal),
  };
}

it("asks through the site's AI with the report's records and no person's name", async () => {
  const answer = "One job is open: WO-41, estimated at 1.5 hours.";
  const { summary, bodies } = ask(() => Response.json({ answer }));
  assert.equal(await summary, answer);
  assert.equal(bodies.length, 1);
  const { feature, data } = JSON.parse(bodies[0] ?? "");
  assert.equal(feature, "ask_hum");
  assert.deepEqual(Object.keys(data).sort(), ["question", "sources"]);
  assert.match(data.sources.join("\n"), /Sample seal check/);
  assert.doesNotMatch(bodies[0] ?? "", /Sample Technician/);
});

it("sends nothing while the site's AI is off", async () => {
  const { summary, bodies } = ask(() => Response.json({ answer: "Fine." }), {
    ai: NO_AI,
  });
  assert.equal(await summary, null);
  assert.deepEqual(bodies, []);
});

it("leaves out an answer the sources don't support", async () => {
  for (const response of [
    Response.json({ answer: "There are 12 jobs open." }),
    Response.json({ answer: "See https://elsewhere.example.test." }),
    Response.json({ answer: "One job.", also: "more" }),
    Response.json({ text: "One job." }),
    Response.json({ answer: "One job." }, { status: 500 }),
    new Response("not JSON"),
  ])
    assert.equal(await ask(() => response).summary, null);
});

it("ends the request when its time is up", async () => {
  const stop = new AbortController();
  const { summary } = ask(
    (init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(init.signal?.reason),
        );
        stop.abort();
      }),
    { signal: stop.signal },
  );
  assert.equal(await summary, null);
});
