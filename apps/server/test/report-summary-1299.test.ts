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
  {
    ai = config,
    signal = AbortSignal.timeout(20_000),
    name = "Sample report",
  } = {},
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
    summary: summarise({ siteId, name, results }, signal),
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
    Response.json({ answer: "One job.", also: "more" }),
    Response.json({ text: "One job." }),
    Response.json({ answer: "One job." }, { status: 500 }),
    new Response("not JSON"),
  ])
    assert.equal(await ask(() => response).summary, null);
});

it("leaves out an answer that could carry a link, whatever its form", async () => {
  // Any number here is one the sources hold, so only the form can refuse it.
  for (const text of [
    "https://elsewhere.example.test",
    "HTTPS://elsewhere",
    "https:elsewhere",
    "mailto:someone@example.test",
    "mailto:someone",
    "someone@example.test",
    "tel:41",
    "tel:+41",
    "sms:41",
    "h3:41",
    "web-3:41",
    "javascript:alert(1)",
    "data:text/html,hello",
    "made-up+scheme:open",
    "x:y",
    "//elsewhere.example.test/a",
    "//elsewhere",
    "/reports/a",
    "\\\\elsewhere\\share",
    "www.example.test",
    "elsewhere.example.test",
    "example.test/a",
    "[the report](elsewhere)",
    "[the report][a]",
    "![chart](a)",
    "<a href=elsewhere>the report</a>",
    "<mailto:someone>",
    "https%3A%2F%2Felsewhere",
    "elsewhere%2Eexample",
    "https&colon;elsewhere",
    "https&#x3a;elsewhere",
    "https\\u003aelsewhere",
    "https：／／elsewhere",
    "elsewhere．example",
    "elsewhere。example",
    "elsewhere․example",
    "elsewhere\u200b.example",
    "else\u202ewhere",
  ])
    for (const answer of [
      text,
      `See ${text} for the job.`,
      `One job (${text}).`,
    ])
      assert.equal(
        await ask(() => Response.json({ answer })).summary,
        null,
        answer,
      );
});

it("leaves out a network address even when a source holds it", async () => {
  const name = "Panel 10.0.0.1";
  const answer = "The panel is 10.0.0.1 today.";
  const { summary } = ask(() => Response.json({ answer }), { name });
  assert.equal(await summary, null);
});

it("leaves out digits it can't compare with the sources", async () => {
  const answer = "There are ١٢ jobs open.";
  assert.equal(await ask(() => Response.json({ answer })).summary, null);
});

it("keeps ordinary prose, in any language Hum writes", async () => {
  for (const answer of [
    "“Sample seal check” (WO-41) is open: 1.5 hours, priority 3.",
    "WO-41’s estimate — 1.5 hours — isn't late; check it today!",
    "Nothing else is open and/or late…\nPriority 3 - one job.",
    "« Contrôle » : 1,5 % n’est pas prévu.",
    "¿Está lista? ¡Sí! Queda 1 trabajo.",
    "„Prüfung“ läuft noch: 1 Auftrag, Priorität 3.",
  ])
    assert.equal(
      await ask(() => Response.json({ answer }), { name: "Sample 1,5" })
        .summary,
      answer,
    );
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
