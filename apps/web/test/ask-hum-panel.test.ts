import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  type AskAnswer,
  type AskOutcome,
  type AskRequest,
  type AskScope,
  askConversation,
  askCopy,
  askScopeText,
  askSelectionQuestions,
  type BacklogOrder,
  openingBacklogView,
  parseAskRequest,
  readAskQuestion,
  type Session,
  sampleSession,
} from "@hum/session";
import ts from "typescript";
import { type AskLeaving, askLeave } from "../src/ask/ask-leave.ts";
import {
  type Asked,
  type AskNow,
  type AskStart,
  aboutNow,
  askContext,
  askedRefusal,
  askedStillStands,
  askGate,
  askPlace,
  askReader,
  askStarters,
  backlogAskDates,
  backlogChangeScope,
  dropDraft,
  dropSavedDraft,
  fitRect,
  homeChangeScope,
  movePlace,
  openAsk,
  openingPlace,
  otherSide,
  PANEL,
  pressAsk,
  putAway,
  resizePlace,
  sameScope,
  sheetRelease,
  standingReview,
  toggleExpanded,
  wholeSiteScope,
} from "../src/ask/ask-model.ts";
import { asksNobody } from "./approval-asker.ts";
import { compareWeight, cssRules, weight } from "./css-rules.ts";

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
const { AskHumPanel, AskHumTrigger } = await import("../src/ask/AskHum.tsx");
const { BacklogReport } = await import("../src/reports/BacklogReport.tsx");
const { StatusBar } = await import("../src/shell/StatusBar.tsx");
const { WorkOrderDialogs } = await import(
  "../src/work-orders/WorkOrderDialogs.tsx"
);
const read = (path: string) => readFileSync(new URL(path, src), "utf8");

const ASSET = "00000000-0000-4000-8000-0000000000a1";
const JOB = "00000000-0000-4000-8000-0000000000c1";
const LINE_3 = "00000000-0000-4000-8000-0000000000b3";
const line3: AskScope = {
  source: "backlog",
  filters: { ...openingBacklogView.filters, location: LINE_3 },
  from: null,
};
const jobScope: AskScope = { source: "work_order", id: JOB };
const assetScope: AskScope = { source: "asset", id: ASSET };

const order = (id: string): BacklogOrder => ({
  id,
  code: `WO-${id}`,
  title: `Job ${id}`,
  status: "approved",
  priority: 1,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 1.5,
  planned_headcount: 2,
  labour_hours_override: null,
  asset: { id: ASSET, code: "AST-0001", name: "Filler F-1" },
  locations: [{ id: LINE_3, code: null, name: "Line 3" }],
  assigned: [],
});
const jobs = (...ids: string[]): AskAnswer => ({
  kind: "jobs",
  levels: null,
  orders: ids.map(order),
  before: null,
});
const followUp = {
  source: { id: JOB, code: "WO-0001", title: "Replace seal" },
  title: "Check the seal again",
  asset_id: ASSET,
  location_id: null,
};

function setup(name = "Line 3") {
  const sent: AskRequest[] = [];
  const answers: AskAnswer[] = [];
  let next: AskOutcome | null = null;
  const settle = () => new Promise<void>((done) => setImmediate(done));
  const talk = askConversation({
    ask: async (_site, request) => {
      sent.push(structuredClone(request));
      return (
        next ?? {
          state: "ready",
          access: "stamp",
          names: [name],
          as_of: "2026-12-22T15:00:00.000Z",
          answers: request.questions.map(
            (_, i) => answers[i] ?? { kind: "unsupported" },
          ),
        }
      );
    },
    onSignedOut: () => {},
  });
  talk.setReader({ key: "reader", siteId: "site" });
  const open = async (scope: AskScope, ...replies: AskAnswer[]) => {
    talk.start(scope);
    await settle();
    for (const reply of replies) {
      answers.push(reply);
      talk.ask("show jobs");
      await settle();
    }
  };
  const draw = (
    over: Record<string, unknown> = {},
    context = line3,
    props: Record<string, unknown> = {},
  ) => {
    const ask = {
      talk,
      state: talk.read(),
      enabled: true,
      online: true,
      context,
      thread: 1,
      triggerRef: { current: null },
      start: () => {},
      open: () => {},
      press: () => {},
      putAway: () => {},
      ...over,
    };
    return {
      trigger: renderToStaticMarkup(createElement(AskHumTrigger, { ask })),
      panel: renderToStaticMarkup(
        createElement(AskHumPanel, {
          ask,
          siteName: "Example Bottling",
          timeZone: "America/Chicago",
          sheet: false,
          mayDraft: true,
          onOpenOrder: () => {},
          ...props,
        }),
      ),
    };
  };
  return {
    talk,
    sent,
    settle,
    open,
    draw,
    refuse: (outcome: AskOutcome | null) => {
      next = outcome;
    },
  };
}

describe("what an Ask Hum conversation is about", () => {
  it("starts over for another account, site or set of roles", () => {
    const key = (session: Session, person = "p1") =>
      askReader(session, person).key;
    const base = key(sampleSession);
    assert.equal(key({ ...sampleSession }), base);
    assert.notEqual(key(sampleSession, "p2"), base);
    assert.notEqual(key({ ...sampleSession, currentSiteCode: "T01" }), base);
    assert.notEqual(
      key({ ...sampleSession, rolesAt: { D02: ["Planner"] } }),
      base,
    );
    assert.notEqual(key({ ...sampleSession, companyRole: "Admin" }), base);
  });

  it("tells scopes apart by source, record, filters and date", () => {
    assert.ok(sameScope(line3, structuredClone(line3)));
    assert.ok(sameScope(jobScope, { ...jobScope }));
    for (const [a, b] of [
      [line3, wholeSiteScope("backlog")],
      [line3, { ...line3, from: "2026-12-15T15:00:00.000Z" }],
      [line3, { ...line3, to: "2026-12-22T15:00:00.000Z" }],
      [wholeSiteScope("home"), wholeSiteScope("reports")],
      [assetScope, { source: "work_order", id: ASSET }],
      [assetScope, line3],
      [line3, assetScope],
    ] as const)
      assert.equal(sameScope(a, b), false);
  });

  it("only suggests questions Hum can answer there", () => {
    for (const scope of [
      line3,
      wholeSiteScope("home"),
      wholeSiteScope("first_week"),
      assetScope,
      jobScope,
    ])
      for (const { text, fill } of askStarters(scope, true))
        assert.ok(
          readAskQuestion(
            fill === undefined ? text : `${fill}Check the seal`,
            scope,
          ),
          `${scope.source}: ${text}`,
        );
  });

  it("is about the first week when its list opened it (#1500)", () => {
    const scope = wholeSiteScope("first_week");
    assert.equal(askScopeText(scope, []), "Your first week");
    const request = { scope, access: null, questions: [] };
    assert.deepEqual(parseAskRequest(structuredClone(request)), request);
    assert.equal(sameScope(scope, wholeSiteScope("home")), false);
  });

  it("offers the two first-week questions only at the PM step (#1500)", () => {
    const week = wholeSiteScope("first_week");
    const prompts = [
      "Which PMs should I switch on first?",
      "Which critical assets have no PM?",
    ];
    assert.deepEqual(
      askStarters(week, false, undefined, "pms").map(({ text }) => text),
      prompts,
    );
    assert.deepEqual(askStarters(week, false, prompts[0], "pms"), [
      { text: prompts[1] },
    ]);
    for (const text of prompts) {
      assert.ok(readAskQuestion(text, week));
      assert.equal(readAskQuestion(text, wholeSiteScope("home")), null);
      assert.ok(
        !askStarters(week, false, undefined, "labels").some(
          (s) => s.text === text,
        ),
      );
    }
    assert.deepEqual(
      askStarters(wholeSiteScope("home"), false, undefined, "pms"),
      askStarters(wholeSiteScope("home"), false),
    );
  });

  it("offers a follow-up only on a job, to someone who may draft one", () => {
    const fills = (scope: AskScope, may: boolean) =>
      askStarters(scope, may).filter(({ fill }) => fill !== undefined).length;
    assert.equal(fills(jobScope, true), 1);
    assert.equal(fills(jobScope, false), 0);
    assert.equal(fills(assetScope, true), 0);
  });

  it("offers to inspect a Backlog selection, and to clear one with filters on (#1828)", () => {
    const { inspect, clear } = askSelectionQuestions;
    const offered = (scope: AskScope) =>
      askStarters(scope, true)
        .map(({ text }) => text)
        .filter((text) => text === inspect || text === clear);
    assert.deepEqual(offered(line3), [inspect, clear]);
    assert.deepEqual(offered(wholeSiteScope("backlog")), [inspect]);
    for (const scope of [
      wholeSiteScope("home"),
      wholeSiteScope("first_week"),
      assetScope,
      jobScope,
    ])
      assert.deepEqual(offered(scope), []);
  });

  it("starts over from the page's filters once the conversation cleared its own (#1828)", async () => {
    const { talk, sent, settle } = setup();
    const start: AskStart = { origin: null, scope: line3 };
    let about: AskStart | null = null;
    const press = async () => {
      openAsk(talk, about, start, (next) => {
        about = next;
        talk.start(next.scope);
      });
      await settle();
    };
    await press();
    assert.ok(talk.ask(askSelectionQuestions.clear));
    await settle();
    assert.deepEqual(aboutNow(talk, about), {
      origin: null,
      scope: wholeSiteScope("backlog"),
    });
    await press();
    assert.deepEqual(sent.at(-1)?.scope, line3);
    assert.deepEqual(sent.at(-1)?.questions, []);
  });

  it("doesn't suggest the question just asked", () => {
    const [first] = askStarters(line3, false);
    assert.ok(first);
    const left = askStarters(line3, false, first.text);
    assert.ok(left.length > 0);
    assert.ok(left.every(({ text }) => text !== first.text));
  });
});

describe("the header button and putting Ask Hum away", () => {
  it("opens, closes an empty conversation and keeps one with answers", async () => {
    const { talk, settle, open } = setup();
    pressAsk(talk, () => talk.start(line3));
    await settle();
    assert.partialDeepStrictEqual(talk.read(), { kind: "ready", view: "open" });
    pressAsk(talk, () => assert.fail("started again"));
    assert.deepEqual(talk.read(), { kind: "closed", ended: null });

    await open(line3, jobs("1"));
    putAway(talk);
    await settle();
    assert.partialDeepStrictEqual(talk.read(), {
      kind: "ready",
      view: "minimized",
    });
  });

  it("restores the original scope, whatever page it is pressed on", async () => {
    const { talk, sent, settle, open } = setup();
    await open(line3, jobs("1"));
    putAway(talk);
    await settle();
    pressAsk(talk, () => talk.start(jobScope));
    await settle();
    assert.deepEqual(sent.at(-1)?.scope, line3);
    assert.partialDeepStrictEqual(talk.read(), { kind: "ready", view: "open" });
  });

  it("takes out a saved draft by what it says, not where it was", async () => {
    const { talk, open } = setup("WO-0001");
    await open(jobScope, jobs("1"), { kind: "draft", draft: followUp });
    assert.equal(dropDraft(talk, { ...followUp, title: "Another" }), false);
    assert.equal(dropDraft(talk, followUp), true);
    assert.doesNotMatch(JSON.stringify(talk.read()), /Check the seal/);
  });
});

describe("moving and resizing the window", () => {
  const room = { width: 1200, height: 800 };

  it("never leaves its room, and shrinks with it", () => {
    const far = movePlace(openingPlace, -5000, -5000, room).rect;
    assert.equal(far.x + far.width, room.width);
    assert.equal(far.y + far.height, room.height);
    const back = movePlace({ rect: far, before: null }, 9000, 9000, room).rect;
    assert.deepEqual([back.x, back.y], [0, 0]);
    assert.deepEqual(fitRect(far, { width: 300, height: 200 }), {
      x: 0,
      y: 0,
      width: 300,
      height: 200,
    });
  });

  it("resizes from the upper left with the lower right held still", () => {
    const moved = movePlace(openingPlace, -100, -50, room);
    const grown = resizePlace(moved, -80, -20, room).rect;
    assert.deepEqual([grown.x, grown.y], [100, 50]);
    assert.equal(grown.width, PANEL.width + 80);
    assert.equal(grown.height, PANEL.height + 20);
    const most = resizePlace(moved, -9000, -9000, room).rect;
    assert.equal(most.x + most.width, room.width);
    assert.equal(most.y + most.height, room.height);
    const least = resizePlace(moved, 9000, 9000, room).rect;
    assert.deepEqual(
      [least.width, least.height],
      [PANEL.minWidth, PANEL.minHeight],
    );
  });

  it("expands and goes back to the size and place it had", () => {
    const moved = movePlace(openingPlace, -100, -50, room);
    const wide = toggleExpanded(moved, room);
    assert.equal(wide.rect.width, PANEL.wide);
    assert.equal(wide.rect.height, room.height);
    assert.deepEqual(toggleExpanded(wide, room), moved);
  });

  it("switches sides and back", () => {
    const left = otherSide(openingPlace, room);
    assert.equal(left.rect.x, room.width - PANEL.width);
    assert.equal(otherSide(left, room).rect.x, 0);
  });

  it("settles a dragged sheet by distance or flick", () => {
    const drag = (dy: number, ms: number, full: boolean) =>
      sheetRelease({ dy, ms, height: 500, full });
    assert.equal(drag(-80, 1000, false), "full");
    assert.equal(drag(-20, 1000, false), "partial");
    assert.equal(drag(-20, 20, false), "full");
    assert.equal(drag(20, 1000, true), "full");
    assert.equal(drag(100, 1000, true), "partial");
    assert.equal(drag(100, 50, true), "partial");
    assert.equal(drag(100, 50, false), "away");
    assert.equal(drag(300, 1000, true), "away");
  });
});

describe("what the panel draws", () => {
  it("names the site and scope, and links an answer to its jobs", async () => {
    const { open, draw } = setup();
    await open(line3, jobs("1", "2", "3", "4", "5"));
    const { trigger, panel } = draw();
    assert.match(trigger, /aria-expanded="true"/);
    assert.match(panel, /Example Bottling · Line 3 · Backlog/);
    assert.match(panel, /<button[^>]*>.*Job 1.*WO-1/);
    assert.doesNotMatch(panel, /Job 5/);
    assert.match(panel, /Show all 5/);
    assert.doesNotMatch(panel, /Ask about this/);
  });

  it("keeps the original scope on another page and offers to switch", async () => {
    const { open, draw } = setup();
    await open(line3, jobs("1"));
    const { panel } = draw({}, jobScope);
    assert.match(panel, /About Line 3 · Backlog/);
    assert.match(panel, /Ask about this job/);
  });

  it("tells a chart from its own page, even with the page's filters", async () => {
    const { open, draw } = setup("Weekly report · Open jobs");
    const reports = wholeSiteScope("reports");
    await open(reports, jobs("1"));
    assert.doesNotMatch(draw({}, reports).panel, /Ask about this page/);
    const { panel } = draw({ aboutChart: true }, reports);
    assert.match(panel, /About Weekly report · Open jobs · Reports/);
    assert.match(panel, /Ask about this page/);
  });

  it("minimizes to a restore button named after the original scope", async () => {
    const { talk, settle, open, draw } = setup();
    await open(line3, jobs("1"));
    assert.equal(await talk.followCitation("1"), true);
    await settle();
    const { trigger, panel } = draw({}, jobScope);
    assert.match(trigger, /aria-expanded="false"/);
    assert.match(panel, /Ask Hum: Line 3 · Backlog/);
    assert.doesNotMatch(panel, /Job 1|WO-1|textarea/);
  });

  it("draws nothing protected while access is checked or can't be", async () => {
    const { talk, settle, open, draw, refuse } = setup();
    await open(line3, jobs("1"));
    refuse({ state: "unverified" });
    talk.recheck();
    assert.doesNotMatch(draw().panel, /Line 3|Job 1|WO-1/);
    await settle();
    const { panel } = draw();
    assert.doesNotMatch(panel, /Line 3|Job 1|WO-1/);
    assert.match(panel, /Try again/);
    assert.doesNotMatch(draw({ online: false }).panel, /Try again/);
  });

  for (const state of ["changed", "ai_off", "no_access"] as const)
    it(`says why it cleared a conversation: ${state}`, async () => {
      const { talk, settle, open, draw, refuse } = setup();
      await open(line3, jobs("1"));
      refuse({ state });
      talk.recheck();
      await settle();
      const { panel } = draw();
      assert.match(panel, /role="alert"/);
      assert.doesNotMatch(panel, /Line 3|Job 1|WO-1|textarea/);
      assert.equal(/New conversation/.test(panel), state !== "ai_off");
    });

  it("offers Review only when the shell can open the form", async () => {
    const { open, draw } = setup("WO-0001");
    await open(jobScope, { kind: "draft", draft: followUp });
    const { panel } = draw({}, jobScope);
    assert.match(panel, /Check the seal again/);
    assert.match(panel, /Reject draft/);
    assert.doesNotMatch(panel, /Review draft/);
    const may = draw({}, jobScope, { onReviewDraft: () => {} });
    assert.match(may.panel, /Review draft/);
  });

  it("draws nothing for someone who can't read the site's work", () => {
    const { trigger, panel } = setup().draw({ enabled: false });
    assert.equal(trigger, "");
    assert.equal(panel, "");
  });
});

describe("the panel’s one filled button and its field", () => {
  const css = read("ask/ask.css").replace(/\/\*[\s\S]*?\*\//g, "");
  /** What every rule outside a media query says for exactly this selector. */
  const rule = (selector: string) => {
    const found = css
      .replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, "")
      .split("}")
      .map((part) => part.split("{"))
      .filter((part) => part.length === 2 && part[0]?.trim() === selector)
      .map((part) => part[1]);
    assert.ok(found.length > 0, selector);
    return found.join("");
  };
  const buttons = (html: string) =>
    (html.match(/<button[^>]*>.*?<\/button>/g) ?? []).map((tag) => ({
      className: /class="([^"]*)"/.exec(tag)?.[1] ?? "",
      label: tag.replace(/<[^>]*>/g, ""),
      tag,
    }));

  it("outlines Review draft, leaves Reject draft as text and fills only Send", async () => {
    const { open, draw } = setup("WO-0001");
    await open(
      jobScope,
      { kind: "draft", draft: followUp },
      { kind: "draft", draft: { ...followUp, title: "Another" } },
    );
    const drawn = buttons(
      draw({}, jobScope, { onReviewDraft: () => {} }).panel,
    );
    const look = (label: string) =>
      drawn.filter((b) => b.label === label).map((b) => b.className);
    assert.deepEqual(
      look("Review draft"),
      Array(2).fill("hum-btn hum-btn--secondary"),
    );
    assert.deepEqual(look("Reject draft"), Array(2).fill("ask-text"));
    const filled = drawn.filter(({ className }) => {
      const names = className.split(" ");
      return names.includes("hum-btn") && !names.includes("hum-btn--secondary");
    });
    assert.deepEqual(filled, []);
    assert.match(
      rule(".ask-text"),
      /border: 0;[\s\S]*background: transparent;/,
    );
    assert.equal(css.match(/background: var\(--btn-primary-bg\)/g)?.length, 1);
    assert.match(rule(".ask-send"), /background: var\(--btn-primary-bg\)/);
  });

  it("shows a Send that can’t send as a quiet button, not a faded blue", () => {
    assert.match(
      rule(".ask-send:disabled"),
      /background: var\(--bg-elevated\);\s+color: var\(--text-secondary\);/,
    );
    assert.doesNotMatch(css, /opacity: var\(--opacity-disabled\)/);
  });

  it("puts the focus ring around the whole question box, and only there", () => {
    assert.match(
      rule(".ask-composer:has(textarea:focus-visible)"),
      /outline: var\(--focus-width\) solid var\(--focus-ring\);/,
    );
    assert.match(
      rule(".shell .ask-composer textarea:focus-visible"),
      /outline: 0;/,
    );
  });

  it("suggests rows before the first question and outlined buttons after", async () => {
    const { open, draw } = setup();
    await open(line3);
    const before = draw().panel;
    assert.match(before, /<ul class="ask-starters"/);
    assert.doesNotMatch(before, /ask-chips|hum-btn/);
    await open(line3, jobs("1"));
    const { panel } = draw();
    const list = /<ul class="ask-chips".*?<\/ul>/.exec(panel)?.[0] ?? "";
    const chips = buttons(list);
    assert.ok(chips.length > 0);
    for (const { className } of chips)
      assert.equal(className, "hum-btn hum-btn--secondary");
    assert.doesNotMatch(rule(".ask-chips .hum-btn"), /radius/);
    assert.ok(
      buttons(draw({ online: false }).panel)
        .filter(({ className }) => className.includes("hum-btn"))
        .every(({ tag }) => / disabled=""/.test(tag)),
    );
  });

  it("shows four jobs with the priority in words, then the rest in place", async () => {
    const { open, draw } = setup();
    await open(line3, jobs("1", "2", "3", "4", "5", "6", "7", "8", "9"));
    const { panel } = draw();
    assert.equal(panel.match(/class="ask-record"/g)?.length, 4);
    assert.equal(panel.match(/<span>Priority 1<\/span>/g)?.length, 4);
    assert.match(
      panel,
      /<button[^>]*class="ask-text ask-more" aria-expanded="false">Show all 9</,
    );
  });

  it("leaves room for a focus ring, the typed line and a low window’s answer", () => {
    assert.match(rule(".ask-body"), /scroll-padding: var\(--space-sm\);/);
    const box = rule(".ask-composer textarea");
    assert.match(box, /margin: -5px 0 -5px -5px;/);
    assert.match(box, /scroll-padding-block: 11px;/);
    // A low window takes the room from the space round the controls: on the
    // sheet each of them stays 44px.
    const low = css.split("@media (max-height: 600px) {").slice(1);
    assert.equal(low.length, 1);
    const [room = ""] = (low[0] ?? "").split("\n}");
    assert.match(room, /\.is-sheet \.ask-form \{\s+padding-block:/);
    assert.doesNotMatch(room, /height:|width:/);
  });

  it("marks a note about a job or draft that is gone with the warning icon, not a fill", () => {
    assert.match(
      read("ask/AskHum.tsx"),
      /className="ask-notice" role="alert">\s+<Icon id="warning" size=\{16\} \/>\s+<span>\{notice\}<\/span>/,
    );
    assert.match(
      rule(".ask-panel .ask-notice"),
      /color: var\(--signal-amber-text\);/,
    );
    assert.doesNotMatch(css, /signal-amber-bg/);
  });

  it("outlines the window and the minimized bar, and lines the sheet’s top edge", () => {
    for (const box of [".ask-panel", ".ask-pill"])
      assert.match(rule(box), /border: 1px solid var\(--border-hairline\);/);
    assert.match(rule(".ask-panel.is-sheet"), /border-width: 1px 0 0;/);
  });

  it("gives every control on the sheet 44px", () => {
    assert.match(
      rule(
        ".is-sheet :is(.ask-starters button, .ask-text, .ask-scope button, .hum-btn)",
      ),
      /min-height: 44px;/,
    );
    for (const one of [".is-sheet .ask-icon", ".is-sheet .ask-send"])
      assert.match(rule(one), /width: 44px;\s+height: 44px;/);
    assert.match(
      rule(".is-sheet .ask-composer textarea"),
      /min-height: 54px;[\s\S]*font-size: 16px;/,
    );
  });

  it("wraps a long asset name in a job’s row, even one without a space", () => {
    assert.match(rule(".ask-record-meta"), /overflow-wrap: anywhere;/);
  });

  it("keeps a job’s row 56px or taller under a finger too", () => {
    const row = ".ask-panel .ask-records li > button";
    assert.match(rule(row), /min-height: 56px;/);
    const touch = cssRules(read("workflows.css"))
      .filter(
        ({ within, declarations }) =>
          within.includes("@media (pointer: coarse)") &&
          declarations.some(([name]) => name === "min-height"),
      )
      .flatMap(({ selectors }) => selectors)
      .filter((selector) => /^:root :is\( ?button,/.test(selector));
    assert.equal(touch.length, 1);
    for (const selector of touch)
      assert.ok(compareWeight(weight(row), weight(selector)) > 0);
  });

  it("starts the grip after the resize corner under a finger", () => {
    const touch = (selector: string) =>
      Object.fromEntries(
        cssRules(css)
          .filter(
            (one) =>
              one.within.includes("@media (pointer: coarse)") &&
              one.selectors.includes(selector),
          )
          .flatMap(({ declarations }) => declarations),
      );
    const corner = touch(".ask-resize");
    assert.equal(corner.width, "44px");
    assert.equal(
      touch(".ask-panel:not(.is-sheet) .ask-head")["padding-inline-start"],
      corner.width,
    );
  });
});

describe("what the page on screen asks about", () => {
  const at = (page: string, over: object = {}) =>
    askContext({
      page,
      board: "work_orders",
      orderId: null,
      assetId: null,
      backlog: null,
      ...over,
    });

  it("leaves the last open job behind on the week and Requests boards", () => {
    for (const board of ["week", "requests"])
      assert.deepEqual(
        at("work-orders", { board, orderId: JOB }),
        wholeSiteScope("home"),
      );
  });

  const DATES = {
    from: "2026-12-15T15:00:00.000Z",
    to: "2026-12-22T15:00:00.000Z",
  };

  it("asks about the Backlog as filtered, on the dates its change shows", () => {
    const { filters } = openingBacklogView;
    assert.deepEqual(backlogChangeScope(DATES, filters), {
      ...wholeSiteScope("backlog"),
      ...DATES,
    });
    const narrowed = { ...filters, asset: ASSET, priority: "1" };
    assert.deepEqual(backlogChangeScope(DATES, narrowed), {
      source: "backlog",
      filters: narrowed,
      ...DATES,
    });
  });

  it("asks about the change Home shows on its dates, else Home as it stands", () => {
    const { filters } = openingBacklogView;
    assert.deepEqual(homeChangeScope({ filters, ...DATES }), {
      source: "home",
      filters,
      ...DATES,
    });
    assert.deepEqual(homeChangeScope(null), at("home"));
  });

  it("takes the open record, and only on its own page", () => {
    const open = { orderId: JOB, assetId: ASSET };
    assert.deepEqual(at("work-orders", open), jobScope);
    assert.deepEqual(at("assets", open), assetScope);
    for (const page of ["parts", "request", "purchases"])
      assert.deepEqual(at(page, open), wholeSiteScope("home"));
    assert.deepEqual(at("work-orders"), wholeSiteScope("home"));
  });

  it("takes the Backlog's filters and comparison date on Reports only", () => {
    const from = "2026-12-15T15:00:00.000Z";
    const backlog = { filters: line3.filters, from };
    assert.deepEqual(at("reports", { backlog }), { ...line3, from });
    assert.deepEqual(at("reports"), wholeSiteScope("reports"));
    assert.deepEqual(at("assets", { backlog }), wholeSiteScope("home"));
  });

  it("keeps the report's filters on the dates Home opened it with", () => {
    const opened = {
      ...DATES,
      site_id: "site",
      filters: openingBacklogView.filters,
      view: "jobs",
    };
    assert.deepEqual(
      at("reports", {
        backlog: {
          filters: line3.filters,
          ...backlogAskDates({ range: opened, answer: null }),
        },
      }),
      { ...line3, ...DATES },
    );
    assert.deepEqual(backlogAskDates({ range: null, answer: null }), {
      from: null,
    });
  });
});

describe("showing only what was checked for this moment", () => {
  const place = (over: Partial<Parameters<typeof askPlace>[0]> = {}) =>
    askPlace({
      page: "work-orders",
      board: "work_orders",
      reportView: "backlog",
      orderId: JOB,
      assetId: null,
      ...over,
    });
  const here = { session: sampleSession, place: place(), online: true };
  const PROTECTED = /Line 3|Job 1|WO-1/;

  async function verified(minimized = false) {
    const made = setup();
    const gate = askGate(made.talk);
    gate.arrive(here);
    await made.open(line3, jobs("1"));
    if (minimized) {
      made.talk.minimize();
      await made.settle();
    }
    const panel = (now: typeof here) =>
      made.draw({ state: gate.read(now), online: now.online }).panel;
    assert.match(panel(here), PROTECTED);
    return { ...made, gate, panel };
  }

  for (const minimized of [false, true])
    it(`hides ${minimized ? "the restore label" : "the answer"} at once when the connection drops, until it is checked again`, async () => {
      const { gate, panel, sent, settle } = await verified(minimized);
      const offline = { ...here, online: false };
      const calls = sent.length;
      assert.doesNotMatch(panel(offline), PROTECTED);
      gate.arrive(offline);
      await settle();
      assert.doesNotMatch(panel(offline), PROTECTED);
      assert.equal(sent.length, calls);

      assert.doesNotMatch(panel(here), PROTECTED);
      gate.arrive(here);
      assert.equal(sent.length, calls + 1);
      assert.doesNotMatch(panel(here), PROTECTED);
      await settle();
      assert.match(panel(here), PROTECTED);
    });

  it("keeps an answer that lands after the connection dropped hidden", async () => {
    const { gate, panel, talk, settle } = await verified();
    talk.ask("show jobs");
    const offline = { ...here, online: false };
    gate.arrive(offline);
    await settle();
    assert.equal(talk.read().kind, "ready");
    assert.doesNotMatch(panel(offline), PROTECTED);
  });

  it("clears instead of revealing when access went while offline", async () => {
    const { gate, panel, settle, refuse } = await verified();
    gate.arrive({ ...here, online: false });
    refuse({ state: "no_access" });
    gate.arrive(here);
    await settle();
    assert.doesNotMatch(panel(here), PROTECTED);
    assert.deepEqual(gate.read(here), { kind: "closed", ended: "no_access" });
  });

  for (const [what, over] of [
    ["page", { page: "parts" }],
    ["board", { board: "week" }],
    ["work order", { orderId: ASSET }],
  ] as const)
    it(`checks again when the ${what} changes`, async () => {
      const { gate, panel, sent, settle } = await verified();
      const next = { ...here, place: place(over) };
      const calls = sent.length;
      assert.doesNotMatch(panel(next), PROTECTED);
      gate.arrive(next);
      gate.arrive({ ...next });
      assert.equal(sent.length, calls + 1);
      await settle();
      assert.match(panel(next), PROTECTED);
    });

  it("checks again for a refreshed session", async () => {
    const { gate, panel, sent } = await verified();
    const next = { ...here, session: { ...sampleSession } };
    const calls = sent.length;
    assert.doesNotMatch(panel(next), PROTECTED);
    gate.arrive(next);
    assert.equal(sent.length, calls + 1);
  });

  it("tells reports and assets apart, and ignores what isn't on screen", () => {
    const report = (reportView: string) =>
      place({ page: "reports", reportView });
    assert.notEqual(report("backlog"), report("pm-compliance"));
    const asset = (assetId: string | null) =>
      place({ page: "assets", assetId });
    assert.notEqual(asset(ASSET), asset(null));
    assert.equal(
      place({ page: "parts", orderId: JOB }),
      place({ page: "parts", orderId: null }),
    );
    assert.equal(
      place({ board: "week", orderId: JOB }),
      place({ board: "week", orderId: null }),
    );
  });
});

describe("one panel behind every shortcut", () => {
  const page = (scope: AskScope): AskStart => ({ origin: null, scope });

  it("brings back a thread about the same thing, even while it can't be shown", async () => {
    const { talk, sent, settle, open, refuse } = setup();
    await open(line3, jobs("1"));
    refuse({ state: "unverified" });
    talk.minimize();
    await settle();
    refuse(null);
    openAsk(talk, page(line3), page(structuredClone(line3)), () =>
      assert.fail("started again"),
    );
    await settle();
    assert.partialDeepStrictEqual(talk.read(), { kind: "ready", view: "open" });
    assert.deepEqual(sent.at(-1)?.questions, ["show jobs"]);
  });

  it("starts over for another scope, or after the last one ended", async () => {
    const { talk, open } = setup();
    const started: AskStart[] = [];
    const start = (next: AskStart) => started.push(next);
    await open(line3, jobs("1"));
    openAsk(talk, page(line3), page(jobScope), start);
    talk.end();
    openAsk(talk, page(line3), page(line3), start);
    assert.deepEqual(started, [page(jobScope), page(line3)]);
  });

  it("starts the Backlog change over once a filter changes, with no earlier answer", async () => {
    const { talk, sent, settle, open } = setup();
    const dates = {
      from: "2026-12-15T15:00:00.000Z",
      to: "2026-12-22T15:00:00.000Z",
    };
    const { filters } = openingBacklogView;
    const whole = backlogChangeScope(dates, filters);
    const narrowed = backlogChangeScope(dates, {
      ...filters,
      asset: ASSET,
      priority: "1",
    });
    await open(whole, jobs("1"));
    openAsk(talk, page(whole), page(narrowed), ({ scope }) =>
      talk.start(scope),
    );
    await settle();
    assert.deepEqual(sent.at(-1), {
      scope: narrowed,
      access: null,
      questions: [],
    });
    assert.partialDeepStrictEqual(talk.read(), {
      kind: "ready",
      scope: narrowed,
      turns: [],
    });
    openAsk(talk, page(narrowed), page(structuredClone(narrowed)), () =>
      assert.fail("started again"),
    );
  });
});

describe("a draft in the create form", () => {
  const draft: AskAnswer = { kind: "draft", draft: followUp };
  const held = (sent: AskRequest[]) => sent.at(-1)?.questions.length;

  it("leaves the thread once saved", async () => {
    const { talk, sent, settle, open } = setup("WO-0001");
    await open(jobScope, draft);
    dropSavedDraft(talk, followUp);
    talk.recheck();
    await settle();
    assert.equal(held(sent), 0);
  });

  it("leaves after a check that was running when it was saved", async () => {
    const { talk, sent, settle, open } = setup("WO-0001");
    await open(jobScope, draft);
    talk.recheck();
    dropSavedDraft(talk, followUp);
    await settle();
    talk.recheck();
    await settle();
    assert.equal(held(sent), 0);
  });

  it("leaves when a minimized thread is restored", async () => {
    const { talk, sent, settle, open } = setup("WO-0001");
    await open(jobScope, draft);
    talk.minimize();
    await settle();
    dropSavedDraft(talk, followUp);
    talk.restore();
    await settle();
    talk.recheck();
    await settle();
    assert.equal(held(sent), 0);
  });

  it("doesn't touch the next conversation when its own has ended", async () => {
    const { talk, sent, settle, open } = setup("WO-0001");
    await open(jobScope, draft);
    talk.minimize();
    await settle();
    dropSavedDraft(talk, followUp);
    talk.end();
    talk.start(jobScope);
    await settle();
    talk.ask("draft a follow-up: Check the seal again");
    await settle();
    talk.recheck();
    await settle();
    assert.equal(held(sent), 1);
  });

  it("closes for another reader or role, and when access is lost", async () => {
    const { talk, settle, open, refuse } = setup("WO-0001");
    await open(jobScope, draft);
    const review = { talk, draft: followUp, saved: () => {} };
    assert.equal(standingReview(review, talk, true), review);
    assert.equal(standingReview(review, talk, false), null);
    assert.equal(standingReview(review, setup().talk, true), null);
    for (const state of ["changed", "no_access"] as const) {
      refuse(null);
      await open(jobScope);
      assert.equal(standingReview(review, talk, true), review);
      refuse({ state });
      talk.recheck();
      await settle();
      assert.equal(standingReview(review, talk, true), null, state);
    }
  });

  it("keeps what the person typed when only AI went off", async () => {
    const { talk, settle, open, refuse } = setup("WO-0001");
    await open(jobScope, draft);
    const review = { talk, draft: followUp, saved: () => {} };
    refuse({ state: "ai_off" });
    talk.recheck();
    await settle();
    assert.equal(standingReview(review, talk, true), review);
  });

  const form = (dialog: object) =>
    renderToStaticMarkup(
      createElement(WorkOrderDialogs, {
        dialog,
        detail: null,
        subTypes: [],
        assets: [
          {
            id: ASSET,
            name: "Filler F-1",
            code: "AST-0001",
            location_id: LINE_3,
            state: "running",
            criticality: null,
          },
        ],
        places: [{ id: LINE_3, name: "Line 3", code: null, path: "" }],
        setting: null,
        mayOverride: false,
        mayPlanLabour: false,
        asker: asksNobody,
        mayBuildChecklists: false,
        timeZone: "America/Chicago",
        plan: { shifts: [], crews: [], people: [] },
        works: {},
        online: true,
        notify: () => {},
        onClose: () => {},
        onNext: () => {},
        onRefused: () => {},
        onCreated: () => {},
      }),
    );

  it("fills the normal form and names the job it follows", () => {
    const html = form({ kind: "new", draft: followUp });
    assert.match(html, /New follow-up work order/);
    assert.match(html, /Follow-up of WO-0001 Replace seal/);
    assert.match(html, /value="Check the seal again"/);
    assert.match(html, /Filler F-1/);
    assert.match(html, /Raise follow-up work order/);
    assert.doesNotMatch(
      form({ kind: "new" }),
      /follow-up|Check the seal|WO-0001/i,
    );
  });

  it("links the saved job, then drops the draft", () => {
    assert.match(
      read("work-orders/WorkOrderDialogs.tsx"),
      /origin \? \{ follow_up_of: origin\.id \}/,
    );
    assert.match(
      read("work-orders/WorkOrdersPage.tsx"),
      /onCreated=\{\(id\) => \{\s*reviewing\?\.saved\(\);/,
    );
  });
});

describe("a Discard prompt between a citation and its job", () => {
  const here = {
    session: sampleSession,
    place: askPlace({
      page: "request",
      board: "work_orders",
      reportView: "overview",
      orderId: null,
      assetId: null,
    }),
    online: true,
  };
  const found = (...answers: AskAnswer[]): AskOutcome => ({
    state: "ready",
    access: "stamp",
    names: ["Line 3"],
    as_of: "2026-12-22T15:00:00.000Z",
    answers,
  });

  it("checks the kind and current coverage again before following first-week evidence", async () => {
    const { talk, open, draw, refuse } = setup();
    const record = {
      id: ASSET,
      code: "AST-7",
      name: "Chiller",
      critical: true,
    };
    await open(wholeSiteScope("first_week"), {
      kind: "no_pm",
      records: [record],
    });
    const { panel } = draw({}, line3, { nextStep: "pms" });
    assert.match(panel, /1 critical asset has no PM/);
    assert.match(panel, /Chiller/);
    assert.match(panel, /AST-7/);
    assert.doesNotMatch(panel, /Review draft/);
    assert.equal(await talk.followCitation(ASSET, "pms_off"), false);
    assert.equal(await talk.followCitation(ASSET, "no_pm"), true);
    const asked: Asked = {
      talk,
      orderId: null,
      review: null,
      source: { kind: "no_pm", id: ASSET },
    };
    const now = () => ({ talk, online: true, mayDraft: false });
    assert.equal(await askedStillStands(asked, now), true);
    refuse(found({ kind: "no_pm", records: [] }));
    assert.equal(await askedStillStands(asked, now), false);
  });

  async function prompted() {
    const made = setup();
    const { talk } = made;
    const gate = askGate(talk);
    gate.arrive(here);
    await made.open(line3, jobs("1"));
    assert.equal(await talk.followCitation("1"), true);
    const asked: Asked = { talk, orderId: "1", review: null };
    const now: AskNow = { talk, online: true, mayDraft: true };
    const connect = (online: boolean) => {
      now.online = online;
      gate.arrive({ ...here, online });
    };
    const discard = () => askedStillStands(asked, () => now);
    const refusal = () => askedRefusal(asked, now);
    return { ...made, gate, asked, now, connect, discard, refusal };
  }

  it("goes on once the server still cites the job, showing no answer", async () => {
    const { talk, sent, discard } = await prompted();
    const calls = sent.length;
    assert.equal(await discard(), true);
    assert.equal(sent.length, calls + 1);
    assert.deepEqual(sent.at(-1)?.questions, ["show jobs"]);
    assert.partialDeepStrictEqual(talk.read(), {
      kind: "ready",
      view: "minimized",
      turns: [],
    });
  });

  for (const state of ["changed", "ai_off", "no_access"] as const)
    it(`stops when the prompt outlived access: ${state}`, async () => {
      const { discard, refusal, refuse } = await prompted();
      refuse({ state });
      assert.equal(await discard(), false);
      assert.equal(refusal(), askCopy.ended[state]);
    });

  it("stops offline without asking, and goes on once access is confirmed again", async () => {
    const { sent, settle, connect, discard, refusal } = await prompted();
    connect(false);
    const calls = sent.length;
    assert.equal(await discard(), false);
    assert.equal(sent.length, calls);
    assert.equal(refusal(), askCopy.unverified);
    connect(true);
    await settle();
    assert.equal(await discard(), true);
  });

  for (const settled of [true, false])
    it(`stops after a reconnect finds access gone, ${settled ? "once" : "before"} that check lands`, async () => {
      const { settle, connect, discard, refusal, refuse } = await prompted();
      connect(false);
      refuse({ state: "no_access" });
      connect(true);
      if (settled) await settle();
      assert.equal(await discard(), false);
      assert.equal(refusal(), askCopy.ended.no_access);
    });

  it("stops when the connection drops or can't be used during the check", async () => {
    const dropped = await prompted();
    const waiting = dropped.discard();
    dropped.connect(false);
    assert.equal(await waiting, false);

    const failed = await prompted();
    failed.refuse({ state: "unverified" });
    assert.equal(await failed.discard(), false);
    assert.equal(failed.refusal(), askCopy.unverified);
  });

  it("stops when the connection drops and returns during the check", async () => {
    const { connect, discard } = await prompted();
    const waiting = discard();
    connect(false);
    connect(true);
    assert.equal(await waiting, false);
  });

  it("stops when the answer no longer lists the job", async () => {
    const { discard, refusal, refuse } = await prompted();
    refuse(found(jobs("2")));
    assert.equal(await discard(), false);
    assert.match(refusal() ?? "", /no longer in this answer/);
  });

  it("stops when the person moved to another page during the check", async () => {
    const { gate, discard } = await prompted();
    const waiting = discard();
    gate.arrive({ ...here, place: "elsewhere" });
    assert.equal(await waiting, false);
  });

  it("stops for another reader, and tells them nothing", async () => {
    const { talk, now, sent, discard, refusal } = await prompted();
    talk.setReader(null);
    now.talk = setup().talk;
    const calls = sent.length;
    assert.equal(await discard(), false);
    assert.equal(sent.length, calls);
    assert.equal(refusal(), null);
  });

  it("opens a draft only while it may still be made", async () => {
    const { talk, open, refuse } = setup("WO-0001");
    await open(jobScope, { kind: "draft", draft: followUp });
    const review = { talk, draft: followUp, saved: () => {} };
    const asked: Asked = { talk, orderId: JOB, review };
    const stands = (mayDraft: boolean) =>
      askedStillStands(asked, () => ({ talk, online: true, mayDraft }));
    assert.equal(await stands(true), true);
    assert.equal(await stands(false), false);
    refuse(found({ kind: "not_allowed" }));
    assert.equal(await stands(true), false);
  });
});

describe("the leave prompt while access is checked", () => {
  async function leaving() {
    const { talk, open } = setup();
    await open(line3, jobs("1"));
    const answers: ((stands: boolean) => void)[] = [];
    const held = {
      ...talk,
      confirm: () =>
        new Promise<boolean>((resolve) => {
          answers.push(resolve);
        }),
    };
    const asked: Asked = { talk: held, orderId: "1", review: null };
    const drawn: (AskLeaving | null)[] = [];
    const told: string[] = [];
    const runs = {
      now: { talk: held, online: true, mayDraft: true },
      show: ({ orderId }: Asked) => told.push(`show ${orderId}`),
      refuse: ({ orderId }: Asked) => told.push(`refuse ${orderId}`),
    };
    const prompt = askLeave((next) => drawn.push(next));
    const leave = (which = asked) => prompt.leave("Leave?", which, () => runs);
    return { answers, asked, drawn, told, prompt, leave };
  }

  it("stays up, checking, until the server answers", async () => {
    const { answers, asked, drawn, told, leave } = await leaving();
    const done = leave();
    assert.deepEqual(drawn, [{ intro: "Leave?", asked, checking: true }]);
    assert.deepEqual(told, []);
    answers[0]?.(true);
    await done;
    assert.equal(drawn.at(-1), null);
    assert.deepEqual(told, ["show 1"]);
  });

  it("asks and opens once for a double click", async () => {
    const { answers, told, leave } = await leaving();
    const both = [leave(), leave()];
    assert.equal(answers.length, 1);
    answers[0]?.(true);
    await Promise.all(both);
    assert.deepEqual(told, ["show 1"]);
  });

  it("keeps the page and says why when access is gone", async () => {
    const { answers, drawn, told, leave } = await leaving();
    const done = leave();
    answers[0]?.(false);
    await done;
    assert.equal(drawn.at(-1), null);
    assert.deepEqual(told, ["refuse 1"]);
  });

  it("does nothing more after Keep editing, whatever the server says", async () => {
    for (const stands of [true, false]) {
      const { answers, drawn, told, prompt, leave } = await leaving();
      const done = leave();
      prompt.cancel();
      assert.equal(drawn.at(-1), null);
      answers[0]?.(stands);
      await done;
      assert.deepEqual(told, []);
    }
  });

  it("doesn't let a cancelled check close or answer the next prompt", async () => {
    const { answers, asked, drawn, told, prompt, leave } = await leaving();
    const first = leave();
    prompt.cancel();
    const next = { ...asked, orderId: "2" };
    const second = leave(next);
    answers[0]?.(true);
    await first;
    assert.equal(drawn.at(-1)?.asked, next);
    assert.deepEqual(told, []);
    answers[1]?.(true);
    await second;
    assert.deepEqual(told, ["show 2"]);
  });
});

describe("the ways into Ask Hum", () => {
  const bar = (narrow: boolean, ask: unknown) =>
    renderToStaticMarkup(
      createElement(StatusBar, {
        sync: { kind: "synced" },
        online: true,
        siteName: "Example Bottling",
        siteId: "site",
        personName: "Dana Reyes",
        layout: narrow ? "compact" : "wide",
        narrow,
        ask,
      }),
    );

  it("puts one button in the wide bar and the narrow head", () => {
    const { talk } = setup();
    const ask = createElement(AskHumTrigger, {
      ask: {
        talk,
        state: talk.read(),
        enabled: true,
        triggerRef: { current: null },
      },
    });
    for (const narrow of [false, true]) {
      const html = bar(narrow, ask);
      assert.equal(html.match(/ask-trigger"/g)?.length, 1);
      assert.match(html, /Ask Hum/);
      assert.doesNotMatch(bar(narrow, null), /Ask Hum/);
    }
  });

  it("asks from the Backlog chart only when the shell allows it", () => {
    const chart = (onAsk?: () => void) =>
      renderToStaticMarkup(
        createElement(BacklogReport, {
          report: {
            may: true,
            online: true,
            loading: false,
            failed: null,
            retry: () => {},
            place: { current: null },
            view: { ...openingBacklogView, presentation: "bars" },
            show: () => {},
            backlog: {
              state: "available",
              site_id: "site",
              as_of: "2026-12-22T15:00:00.000Z",
              definition: "Definition words.",
              orders: [order("1")],
              limits: { count: null, hours: null },
            },
          },
          siteName: "Example Bottling",
          timeZone: "America/Chicago",
          narrow: false,
          views: null,
          onOpenOrder: () => {},
          onAsk,
        }),
      );
    assert.match(
      chart(() => {}),
      /Ask about this backlog/,
    );
    assert.doesNotMatch(chart(), /Ask about this backlog/);
  });

  const shell = read("shell/Shell.tsx");

  it("stays out of the preview and from people who can't read work", () => {
    assert.match(shell, /enabled: workOrders !== undefined && pms\.may\.read,/);
    for (const way of ["onAsk", "onAskAsset"])
      assert.match(shell, new RegExp(`${way}=\\{\\s*ask\\.enabled\\s*\\?`));
  });

  it("asks about unsaved edits before a citation or draft leaves a page", () => {
    const runs = shell.slice(
      shell.indexOf("const askRuns = {"),
      shell.indexOf("askRunsRef.current = askRuns;"),
    );
    assert.equal(runs.match(/openAsked\(\{/g)?.length, 3);
    assert.match(shell, /askRunsRef\.current\.openSource\(id, kind\)/);
    assert.match(shell, /askRunsRef\.current\.openOrder\(id\)/);
    assert.match(shell, /askRunsRef\.current\.reviewDraft\(/);
    const open = shell.slice(
      shell.indexOf("const openAsked = "),
      shell.indexOf("const askRuns = {"),
    );
    assert.match(
      open,
      /if \(!mayOpenAsked\(asked, askNow\)\) \{\s+refuseAsked\(asked\);\s+return;/,
    );
    assert.match(
      open,
      /let heldByPrompt = false;\s+guard\(\(\) =>\s+leavePage\(\(\) => askRunsRef\.current\.safely\(asked, heldByPrompt\)\),\s+\);\s+heldByPrompt = true;/,
    );
  });

  it("asks the server again after any prompt, before the page is left", () => {
    assert.match(
      shell,
      /else if \(held\)\s+void resumeAsked\(\s+isLeaveGuarded\(page\)\s+\? leaveIntro\(page, site\.name\)\s+: requestLinksCopy\.leaveBody,\s+asked,\s+\);/,
    );
    assert.match(
      shell,
      /askPrompt\.leave\(intro, asked, \(\) => askRunsRef\.current\)/,
    );
  });

  it("asks before a close-out or problem report being typed is replaced", () => {
    assert.match(
      shell,
      /const draft = stays \? null : unsavedDraft\(\);\s+if \(draft\)\s+setAskLeaving\(\{ intro: draftLeaveIntro\(draft\), asked, checking: false \}\);/,
    );
    const at = shell.indexOf("intro={askLeaving.intro}");
    assert.ok(at >= 0);
    const dialog = shell.slice(at, shell.indexOf("/>", at));
    assert.match(
      dialog,
      /checking=\{\s*askLeaving\.checking \? t\("web\.ask\.checking"\) : undefined\s*\}/,
    );
    assert.match(dialog, /onStay=\{askPrompt\.cancel\}/);
    assert.match(
      dialog,
      /onLeave=\{\(\) =>\s+void resumeAsked\(askLeaving\.intro, askLeaving\.asked\)\s+\}/,
    );
  });

  it("checks again between the overview, a custom report and a snapshot", () => {
    assert.match(
      shell,
      /reportView: reportPage\s+\? JSON\.stringify\(\[\s+reportPage\.kind,/,
    );
  });

  it("knows the board on screen, and sends every Backlog shortcut to the panel", () => {
    assert.match(shell, /onBoard=\{setBoardShown\}/);
    assert.match(
      read("work-orders/WorkOrdersPage.tsx"),
      /useLayoutEffect\(\(\) => onBoard\?\.\(boardShown\), \[boardShown, onBoard\]\);/,
    );
    assert.match(
      shell,
      /ask\.open\(\s*backlogChangeScope\(\s*dates,\s*backlogForAsk\.filters,\s*backlogForAsk,?\s*\),?\s*\)/,
    );
    assert.match(
      shell,
      /askBacklogScope\(backlogForAsk, backlogAskDates\(backlogChange\)\)/,
    );
    assert.match(shell, /ask\.open\(ask\.context\)/);
    assert.equal(shell.match(/<AskHumPanel\b/g)?.length, 1);
  });

  it("gives Ask Hum to an open import, and otherwise keeps the first week's step and sources (#1498)", () => {
    assert.match(shell, /<AskHumTrigger ask=\{ask\} instead=\{importAsk\} \/>/);
    const panel = shell.match(
      /\{importAsk \? null : \(\s*<AskHumPanel\b([\s\S]*?)\/>\s*\)\}/,
    )?.[1];
    assert.ok(panel);
    assert.match(panel, /nextStep=\{\s*firstWeekState\.list/);
    assert.match(panel, /askRunsRef\.current\.openSource\(id, kind\)/);
  });

  it("closes the draft's form when the page changes", () => {
    const navigation = shell.match(
      /const setPage = useCallback\(\s*\(next: ShellPage\) => \{([^}]*)setPageState\(next\);/,
    );
    assert.ok(navigation?.[1]);
    assert.match(navigation[1], /setAskReview\(null\);/);
    assert.match(navigation[1], /askPrompt\.cancel\(\);/);
  });
});
