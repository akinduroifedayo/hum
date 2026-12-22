import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  type Backlog,
  type BacklogChangeAnswer,
  type BacklogFollowUpAnswer,
  type BacklogOrder,
  type BacklogView,
  clearBacklogFilters,
  compareBacklog,
  filterBacklog,
  openingBacklogView,
} from "@hum/session";
import ts from "typescript";
import { createBacklogApi } from "../src/backlog-api.ts";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`jsx/${specifier.slice("@hum/web-jsx/".length)}.ts`, src).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return {
        format: "module",
        source: "export default '';",
        shortCircuit: true,
      };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { BacklogChangePanel } = await import(
  "../src/reports/BacklogChangePanel.tsx"
);
const { BacklogReport } = await import("../src/reports/BacklogReport.tsx");

const asset = { id: "as-1", code: "AST-0001", name: "Filler F-1" };
const order = (id: number, line: string): BacklogOrder => ({
  id: `${id}`,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority: 3,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1.5,
  planned_headcount: 2,
  labour_hours_override: null,
  asset,
  locations: [{ id: line, code: null, name: line }],
  assigned: [],
});
const backlog = (as_of: string, line3: number, line4: number): Backlog => ({
  state: "available",
  site_id: "site-1",
  as_of,
  definition: "Definition words.",
  orders: [
    ...Array.from({ length: line3 }, (_, i) => order(i + 1, "Line 3")),
    ...Array.from({ length: line4 }, (_, i) => order(i + 101, "Line 4")),
  ],
  limits: { count: 20, hours: null },
});
const answer = (
  insight: Partial<BacklogChangeAnswer["insight"]> = {},
): BacklogChangeAnswer => ({
  before: backlog("2026-12-15T15:00:00.000Z", 5, 13),
  after: backlog("2026-12-22T15:00:00.000Z", 10, 14),
  insight: { ai: true, hidden: false, offered: true, ...insight },
});

const panel = (over: Record<string, unknown> = {}) =>
  createElement(BacklogChangePanel, {
    change: {
      online: true,
      answer: answer(),
      refused: false,
      loading: false,
      failed: false,
      retry: () => {},
      view: null,
      show: () => {},
      work: null,
      causes: null,
      dismiss: async () => true,
      setHidden: async () => true,
      findCauses: async () => {},
      followUp: null,
      askFollowUp: async () => {},
      ...over,
    },
    timeZone: "America/Chicago",
    onOpenOrder: () => {},
  });
const draw = (over: Record<string, unknown> = {}) =>
  renderToStaticMarkup(panel(over));

describe("the Backlog change beside filtered work orders", () => {
  const line3 = filterBacklog(openingBacklogView, "location", "Line 3");
  const report = (
    current: Backlog,
    over: Record<string, unknown> = {},
    view: BacklogView = line3,
  ) =>
    renderToStaticMarkup(
      createElement(BacklogReport, {
        report: {
          may: true,
          online: true,
          backlog: current,
          loading: false,
          failed: null,
          retry: () => {},
          view,
          show: () => {},
        },
        siteName: "Example Bottling",
        timeZone: "America/Chicago",
        narrow: false,
        views: null,
        change: panel(over),
        onOpenOrder: () => {},
      }),
    );

  it("keeps the whole-site change, under its own name, while the count follows the filter", () => {
    const html = report(answer().after);
    assert.match(html, /<span class="pmc-number"[^>]*>10<\/span>/);
    assert.match(
      html,
      /<h2[^>]*>Whole-site change over 7 days<\/h2>[\s\S]*Backlog went from 18 [\s\S]* to 24 /,
    );
    assert.match(html, /Targets apply to the whole site/);
  });

  it("keeps the count, filters and jobs with AI off or the change unread", () => {
    for (const over of [
      { answer: answer({ ai: false, offered: false }) },
      { answer: null, failed: true },
      { refused: true },
    ]) {
      const html = report(answer().after, over);
      assert.match(html, /<span class="pmc-number"[^>]*>10<\/span>/);
      assert.match(html, /Filter Backlog/);
      assert.match(html, /<button[^>]*pmc-group-row[\s\S]*?Job 10</);
    }
  });

  it("judges the whole site's limits beside the change, and no filtered part", () => {
    const { after } = answer();
    const whole = report(after, {}, openingBacklogView);
    assert.match(whole, /target at most 20<[\s\S]*Over target/);
    assert.match(whole, /Backlog went from 18 [\s\S]* to 24 /);
    const filtered = report(after);
    assert.doesNotMatch(filtered, /target at most|Over target/);
    assert.match(filtered, /Backlog went from 18 [\s\S]* to 24 /);
  });

  it("still shows what left when Backlog is now clear", () => {
    const clear = backlog("2026-12-22T15:00:00.000Z", 0, 0);
    const html = report(
      clear,
      { answer: { ...answer(), after: clear } },
      clearBacklogFilters(line3),
    );
    assert.match(html, /Backlog went from 18 [\s\S]* to 0 /);
    assert.match(html, /Backlog is clear/);
    assert.match(html, /On target/);
    assert.doesNotMatch(html, /Filter Backlog/);
  });

  it("shows what left beside a filter that now matches nothing, not an all-clear", () => {
    const clear = backlog("2026-12-22T15:00:00.000Z", 0, 0);
    const html = report(clear, { answer: { ...answer(), after: clear } });
    assert.match(html, /Backlog went from 18 [\s\S]* to 0 /);
    assert.match(html, /No work orders match these filters/);
    assert.equal(html.match(/Clear filters/g)?.length, 1);
    assert.doesNotMatch(html, /Backlog is clear|On target/);
  });
});

describe("the Backlog change", () => {
  it("states both dates, the counts and Line 3, and offers the next steps", () => {
    const html = draw();
    assert.match(
      html,
      /Backlog went from 18 on 15 Dec 2026, 09:00 to 24 on 22 Dec 2026, 09:00\./,
    );
    assert.match(html, /Line 3 went from 5 to 10\./);
    for (const label of [
      "View jobs",
      "Explain",
      "By priority",
      "Dismiss",
      "Hide Insights",
    ])
      assert.match(html, new RegExp(`>${label}<`));
  });

  it("drops only the observation once dismissed, hidden or with AI off", () => {
    for (const insight of [
      { offered: false },
      { offered: false, hidden: true },
      { offered: false, ai: false },
    ]) {
      const html = draw({ answer: answer(insight) });
      assert.doesNotMatch(html, /went from|>Dismiss</);
      assert.match(html, />View jobs</);
      assert.match(html, />Explain</);
    }
    assert.match(
      draw({ answer: answer({ offered: false, hidden: true }) }),
      />Show Insights</,
    );
    const off = draw({
      answer: answer({ offered: false, ai: false }),
      view: "explain",
    });
    assert.match(off, /Line 3 went from 5 to 10\./);
    assert.doesNotMatch(off, /Insights|possible causes/i);
  });

  it("opens the dated sets, and the jobs behind each priority", () => {
    const jobs = draw({ view: "jobs" });
    assert.match(jobs, /18 work orders on 15 Dec 2026, 09:00/);
    assert.match(jobs, /24 work orders on 22 Dec 2026, 09:00/);
    assert.match(jobs, /Job 10<[\s\S]*?Joined Backlog/);
    const priority = draw({ view: "priority", answer: answer({ ai: false }) });
    assert.match(priority, /P3 went from 18 to 24\./);
    assert.match(priority, /<button[^>]*pmc-group-row[\s\S]*?Job 1</);
  });

  it("labels a supported cause as unconfirmed and drops an unsupported one", () => {
    const asked = (order_ids: string[]) =>
      draw({
        view: "explain",
        causes: {
          state: "answered",
          causes: [{ kind: "shared_asset", order_ids }],
        },
      });
    const html = asked(["6", "7"]);
    assert.match(html, /What changed[\s\S]*Possible causes/);
    assert.match(html, /Not confirmed\.[\s\S]*They may share one problem/);
    assert.doesNotMatch(asked(["1", "2"]), /They may share/);
    assert.match(
      draw({ view: "explain", causes: { state: "unavailable" } }),
      /facts and jobs are still here[\s\S]*Find possible causes/,
    );
  });

  it("takes a typed question and links the jobs that match", () => {
    const { before, after } = answer();
    assert.equal(before.state, "available");
    if (before.state !== "available") return;
    const about = compareBacklog(before, after);
    const asked = (reply: BacklogFollowUpAnswer) =>
      draw({ view: "ask", followUp: { about, answer: reply } });

    const empty = draw({ view: "ask" });
    assert.match(empty, /<label[^>]*for="backlog-question">Your question</);
    assert.match(empty, /<input[^>]*id="backlog-question"/);
    assert.match(empty, /<button type="submit"[^>]*>Ask</);

    const found = asked({ state: "answered", levels: [3] });
    assert.match(
      found,
      /role="status">24 matching work orders on 22 Dec 2026, 09:00, compared with 15 Dec 2026, 09:00\./,
    );
    assert.match(found, /P3 went from 18 to 24\./);
    assert.match(found, /<button[^>]*pmc-group-row[\s\S]*?Job 1</);

    const none = asked({ state: "answered", levels: [1] });
    assert.match(none, /role="status">0 matching work orders/);
    assert.doesNotMatch(none, /pmc-group-row/);

    const unsupported = asked({ state: "unsupported" });
    assert.match(unsupported, /only answer about priority here/);
    assert.doesNotMatch(unsupported, /pmc-group-row/);
    for (const label of ["View jobs", "By priority", "Dismiss"])
      assert.match(unsupported, new RegExp(`>${label}<`));
  });

  it("offers Ask Hum with Insights hidden, and not with AI off", () => {
    const seen = (insight: Partial<BacklogChangeAnswer["insight"]>) =>
      draw({ view: "ask", answer: answer({ offered: false, ...insight }) });
    assert.match(seen({ hidden: true }), />Ask Hum<[\s\S]*backlog-question/);
    const off = seen({ ai: false });
    assert.doesNotMatch(off, /Ask Hum|backlog-question/);
    assert.match(off, />By priority</);
    assert.match(
      draw({ view: "ask", online: false }),
      /<button type="submit"[^>]*disabled=""/,
    );
  });

  it("dates a missing past instead of comparing with zero", () => {
    const past = backlog("2026-12-15T15:00:00.000Z", 0, 0);
    const { orders: _, limits: __, ...scope } = past;
    const html = draw({
      answer: {
        ...answer({ offered: false }),
        before: {
          ...scope,
          state: "unavailable",
          reason: "before_history",
          recorded_from: "2026-12-20T15:00:00.000Z",
        },
      },
    });
    assert.match(html, /records start on 20 Dec 2026/);
    assert.doesNotMatch(html, /went from|>Explain</);
  });

  it("shows nothing after a refusal, and Try again after a failed read", () => {
    assert.equal(draw({ refused: true }), "");
    assert.equal(draw({ answer: null, online: false }), "");
    const failed = draw({ answer: null, failed: true });
    assert.match(failed, /Couldn’t load the Backlog change/);
    assert.match(failed, /Try again/);
    assert.match(draw({ work: "failed" }), /That didn’t go through/);
  });

  it("keeps the evidence offline and locks what needs Hum", () => {
    const html = draw({ online: false, view: "explain" });
    assert.match(html, /Line 3 went from 5 to 10\./);
    assert.match(html, /<button[^>]*disabled=""[^>]*>Dismiss</);
    assert.match(html, /<button[^>]*disabled=""[^>]*>Find possible causes</);
  });
});

it("sends the dates a person saw and the question they typed", async () => {
  const sent: unknown[] = [];
  const api = createBacklogApi(async (path, init) => {
    sent.push([init?.method, path, JSON.parse(String(init?.body))]);
    return Response.json({ state: "ai_off" });
  });
  await api.dismiss("site-1", "2026-12-22T15:00:00.000Z");
  await api.setInsights("site-1", true);
  await api.causes("site-1", "a", "b");
  await api.followUp("site-1", "show P1");
  assert.deepEqual(sent, [
    [
      "PUT",
      "/api/sites/site-1/backlog/dismissal",
      { as_of: "2026-12-22T15:00:00.000Z" },
    ],
    ["PUT", "/api/sites/site-1/backlog/insights", { hidden: true }],
    ["POST", "/api/sites/site-1/backlog/causes", { from: "a", to: "b" }],
    ["POST", "/api/sites/site-1/backlog/follow-up", { question: "show P1" }],
  ]);
});
