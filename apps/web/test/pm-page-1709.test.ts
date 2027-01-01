import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  openingPmComplianceView,
  type PmComplianceFilters,
  type PmCoverageAnswer,
  pmDueFacts,
} from "@hum/session";
import {
  type Drawn,
  deep,
  elements,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import {
  coverageOf,
  cycle,
  dock,
  dueWork,
  line,
  machine,
  ten,
  uuid,
} from "./pm-page-fixture.ts";

const { createElement } = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createPmCoverageApi } = await import("../src/pm-coverage-api.ts");
const {
  openingPmPage,
  PM_PAGE_ROWS,
  pmFirstRows,
  pmGapIcons,
  pmMarkIcons,
  pmPageShowing,
} = await import("../src/pm-page-model.ts");
const { usePmCoverage } = await import("../src/reports/usePmCoverage.ts");
const { PmComplianceReport } = await import(
  "../src/reports/PmComplianceReport.tsx"
);
const { PmMachinesNow } = await import("../src/reports/PmMachinesNow.tsx");
const { PmDueWork } = await import("../src/reports/PmDueWork.tsx");
const { PmExceptionDialog } = await import(
  "../src/reports/PmExceptionDialog.tsx"
);

const nothing = () => {};
const at = "2026-12-12T10:00:00.000Z";
const noFilters = openingPmComplianceView.filters;
type PmPage = typeof openingPmPage;

/** The whole page, drawn from answers the hooks would hold. */
function draw({
  work = dueWork(ten()),
  coverage = coverageOf([machine(1), machine(2)]) as PmCoverageAnswer | null,
  page = {} as Partial<PmPage>,
  filters = {} as Partial<PmComplianceFilters>,
  online = true,
  narrow = false,
  failed = null as string | null,
} = {}) {
  const settings = {
    ...openingPmComplianceView,
    filters: { ...noFilters, ...filters },
  };
  return renderToStaticMarkup(
    createElement(PmComplianceReport, {
      pmc: {
        place: {
          current: { ask: "", tables: {}, top: null, sheet: null, row: null },
        },
        may: true,
        online,
        range: settings.range,
        settings,
        filtered: false,
        choices: { crew: [], asset: [], location: [], plan: [] },
        filterResets: 0,
        page: { ...openingPmPage, ...page },
        setPage: nothing,
        coverage: {
          online,
          view: online && !failed ? coverage : null,
          failed,
          busy: false,
          reload: nothing,
        },
        report: { site: "s1", ...settings, ...work, at },
        recovery: {},
        loading: false,
        failed: null,
        askFailed: null,
        refreshFailed: null,
        announced: "",
        sheet: null,
        retry: nothing,
      },
      timeZone: "UTC",
      narrow,
      views: null,
      recoveryPlan: () => null,
      onExport: nothing,
      notify: nothing,
      onOpenPm: nothing,
      onOpenOrder: nothing,
      onOpenAsset: nothing,
    }),
  );
}
const rowsIn = (html: string) => html.match(/data-row/g)?.length ?? 0;

describe("Show the N (#1709)", () => {
  const left: PmPage = {
    query: "pump",
    machines: { tab: "covered", all: false },
    due: { tab: "left_out", view: "week", oldestFirst: true, all: false },
    more: "crew",
    attention: true,
  };

  it("sets the tab, drops the search and shows every row", () => {
    assert.deepEqual(pmPageShowing(left, "gaps"), {
      ...left,
      query: "",
      machines: { tab: "gap", all: true },
    });
    assert.deepEqual(pmPageShowing(left, "missed"), {
      ...left,
      query: "",
      due: { tab: "missed", view: "date", oldestFirst: true, all: true },
    });
  });

  it("finds rows past the first page, as many as it says", () => {
    const many = coverageOf(
      Array.from({ length: PM_PAGE_ROWS + 15 }, (_, i) => machine(i)),
    );
    const late = Array.from({ length: PM_PAGE_ROWS + 5 }, (_, i) =>
      cycle(i, "2026-12-01", { outcome: "late", done_on: null }),
    );
    const work = dueWork(late);
    const first = draw({ coverage: many, work });
    assert.match(first, />Show the 40</);
    assert.match(first, />Show the 30 missed</);
    assert.equal(rowsIn(first), PM_PAGE_ROWS * 2);
    const gaps = draw({
      coverage: many,
      work,
      page: pmPageShowing(openingPmPage, "gaps"),
    });
    assert.equal(rowsIn(gaps), 40 + PM_PAGE_ROWS);
    const missed = draw({
      coverage: many,
      work,
      page: pmPageShowing(openingPmPage, "missed"),
    });
    assert.equal(rowsIn(missed), PM_PAGE_ROWS + 30);
  });

  it("lands focus on the first row and marks them for a moment", () => {
    const went: string[] = [];
    const panel = {
      scrollIntoView: ({ behavior }: { behavior: string }) =>
        went.push(behavior),
      querySelector: (of: string) => ({
        focus: () => went.push(of),
      }),
    };
    const props = {
      shown: coverageOf([machine(1)]),
      page: openingPmPage,
      setPage: nothing,
      turn: 0,
      narrow: false,
      onOpen: nothing,
      onExcept: nothing,
    };
    const drawn = mount(PmMachinesNow as Drawn["type"], props, () => panel);
    const marked = () =>
      elements(drawn.tree()).filter((e) => nameOf(e) === "MachineRow")[0]?.props
        .marked;
    assert.equal(marked(), false);
    assert.deepEqual(went, []);
    drawn.update({ ...props, turn: 1 });
    assert.equal(marked(), true);
    assert.deepEqual(went, ["instant", "[data-row] button"]);
    unmountAll();
  });

  it("starts long lists short and never cuts a shown-all one", () => {
    const rows = Array.from({ length: 60 }, (_, i) => i);
    assert.equal(pmFirstRows(rows, false).length, PM_PAGE_ROWS);
    assert.equal(pmFirstRows(rows, true).length, 60);
  });
});

describe("one scope, two facts (#1709)", () => {
  const coverage = coverageOf([
    machine(1),
    machine(2, { asset: { ...machine(2).asset, location: dock } }),
    machine(3, { criticality: "D" }),
  ]);

  it("narrows coverage by location, and not by crew or PM", () => {
    assert.match(draw({ coverage }), />3<\/strong>of 3 in service/);
    assert.match(
      draw({ coverage, filters: { location: dock.id } }),
      />1<\/strong>of 1 in service/,
    );
    assert.match(
      draw({ coverage, filters: { crew: uuid(1), plan: uuid(9) } }),
      />3<\/strong>of 3 in service/,
    );
  });

  it("keeps the search out of the figures and the tab counts", () => {
    const html = draw({ coverage, page: { query: "CV-2" } });
    assert.match(html, />3<\/strong>of 3 in service/);
    assert.match(html, />Show the 3</);
    assert.equal(rowsIn(html), 1);
  });

  it("draws D only where the plant has it", () => {
    assert.match(draw({ coverage }), />Criticality D</);
    assert.doesNotMatch(draw(), />Criticality D</);
    assert.match(draw(), />Not scored</);
  });
});

describe("the page's states (#1709)", () => {
  it("offline hides coverage and keeps due work with its time", () => {
    const html = draw({ online: false });
    assert.match(html, /Coverage is live, so it needs a connection/);
    assert.match(html, /90%/);
    assert.match(html, /loaded 12 Dec 2026, 10:00/);
    assert.doesNotMatch(
      html,
      /in service|Machines now|Document exception|Criticality A/,
    );
  });

  it("hides coverage after a failed read too", () => {
    const html = draw({ failed: "server_error" });
    assert.match(html, /load coverage/);
    assert.doesNotMatch(html, /in service|Machines now|Document exception/);
    assert.match(html, /90%/);
  });

  it("has no doughnut and no 0% with nothing due", () => {
    const html = draw({ work: dueWork([]) });
    assert.match(html, /No PM cycles fell due/);
    assert.doesNotMatch(html, /pmp-doughnut|>0%<|Show the \d+ missed/);
  });

  it("says when no target is set", () => {
    const html = draw({ work: dueWork(ten(), { target: null }) });
    assert.match(html, /No target set/);
    assert.doesNotMatch(html, /Below target|On target/);
  });

  it("says every machine is looked after when none is uncovered", () => {
    const html = draw({
      coverage: coverageOf([machine(1, { cover: "covered" })]),
    });
    assert.match(html, /Every machine has an active PM or a documented/);
    assert.doesNotMatch(html, /Show the \d+<|pmp-bars/);
  });

  it("puts the figures in words beside each picture", () => {
    const html = draw();
    assert.match(html, /9 of 10 due cycles done on time, 90%/);
    assert.match(html, /Criticality A: 0 with no active PM/);
  });

  it("lists by date on a narrow page, whatever view was left", () => {
    const week = { due: { ...openingPmPage.due, view: "week" as const } };
    assert.match(draw({ page: week }), /pmp-week-table/);
    const narrow = draw({ page: week, narrow: true });
    assert.doesNotMatch(narrow, /pmp-week-table|By week/);
    assert.match(narrow, /Late.*done 10 Dec/);
  });

  it("keeps everything under More on due work", () => {
    for (const words of [
      "How this is counted",
      "Cycles in range",
      "By crew",
      "By asset",
      "PMs switched off",
    ])
      assert.match(draw(), new RegExp(`>${words}</button>`));
  });
});

describe("marks (#1709)", () => {
  it("never share an icon between still open and done late", () => {
    assert.notEqual(pmMarkIcons.still_open, pmMarkIcons.late_done);
    assert.equal(new Set(Object.values(pmMarkIcons)).size, 8);
    assert.ok(Object.values(pmGapIcons).every(Boolean));
  });

  it("says the due date in red for each cycle nobody has done", () => {
    const { work } = dueWork([
      cycle(1, "2026-12-07", { outcome: "overdue", done_on: null }),
      cycle(2, "2026-12-08", {
        outcome: "late",
        still_open: true,
        done_on: null,
      }),
      cycle(3, "2026-12-09", { outcome: "late", done_on: "2026-12-12" }),
      cycle(4, "2026-12-10", { outcome: "skipped", done_on: null }),
    ]);
    for (const narrow of [false, true]) {
      const html = renderToStaticMarkup(
        createElement(PmDueWork, {
          work,
          facts: pmDueFacts(work),
          dates: "",
          page: openingPmPage,
          setPage: nothing,
          turn: 0,
          narrow,
          onOpen: nothing,
        }),
      );
      const late = [...html.matchAll(/class="pmp-late">(?:Due )?([^<]+)</g)];
      assert.deepEqual(late.map(([, due]) => due).sort(), ["7 Dec", "8 Dec"]);
    }
  });

  it("draws every mark of one week as its own button, named in full", () => {
    const { work } = dueWork(
      ["2026-12-07", "2026-12-08", "2026-12-09"].map((on, i) => ({
        ...cycle(1, on, {
          outcome: "late" as const,
          still_open: i === 1,
          done_on: i === 1 ? null : "2026-12-12",
        }),
        cycle: i + 1,
      })),
    );
    const html = renderToStaticMarkup(
      createElement(PmDueWork, {
        work,
        facts: pmDueFacts(work),
        dates: "",
        page: {
          ...openingPmPage,
          due: { ...openingPmPage.due, view: "week" },
        },
        setPage: nothing,
        turn: 0,
        narrow: false,
        onOpen: nothing,
      }),
    );
    const names = [...html.matchAll(/<button[^>]*pmp-mark[^>]*>/g)].map(
      ([tag]) => /aria-label="([^"]+)"/.exec(tag)?.[1],
    );
    assert.equal(names.length, 3);
    assert.match(names[1] ?? "", /still open, due 8 Dec/);
    assert.match(names[0] ?? "", /done 12 Dec, due 7 Dec/);
  });
});

describe("Document exception (#1709)", () => {
  const excepted = machine(2, {
    cover: "excepted",
    exception: {
      id: uuid(50),
      version: 4,
      reason: "Leased",
      by_name: "Sam Kim",
      at,
    },
  });
  const buttons = (may: boolean, tab: PmPage["machines"]["tab"]) =>
    deep(PmMachinesNow, {
      shown: coverageOf([machine(1), excepted], may),
      page: { ...openingPmPage, machines: { tab, all: true } },
      setPage: nothing,
      turn: 0,
      narrow: false,
      onOpen: nothing,
      onExcept: nothing,
    })
      .filter((e) => e.type === "button" && e.props.className === "pmp-act")
      .map((e) => e.props.children);

  it("is offered only to who the server says may", () => {
    assert.deepEqual(buttons(true, "gap"), ["Document exception"]);
    assert.deepEqual(buttons(true, "excepted"), ["Edit", "Withdraw"]);
    assert.deepEqual(buttons(false, "all"), []);
    unmountAll();
  });

  /** The form, with what each save answers in turn. */
  function form(answers: unknown[], target = machine(1)) {
    const sent: Props[] = [];
    const done: string[] = [];
    let closed = 0;
    const drawn = mount(PmExceptionDialog as Drawn["type"], {
      machine: target,
      withdrawing: false,
      as_of: coverageOf([]).as_of,
      coverage: {
        online: true,
        write: async (request: Props) => {
          sent.push(request);
          return answers.shift();
        },
      },
      onDone: (said: string) => done.push(said),
      onClose: () => closed++,
    });
    const find = (pick: (e: Drawn) => boolean) =>
      elements(drawn.tree()).find(pick);
    const press = async () => {
      const modal = find((e) => nameOf(e) === "Modal");
      modal?.props.onSubmit({
        preventDefault: nothing,
        currentTarget: { elements: [] },
        target: null,
      });
      await new Promise((go) => setTimeout(go));
      drawn.tree();
    };
    const field = () => find((e) => e.type === "textarea")?.props;
    return {
      sent,
      done,
      closed: () => closed,
      press,
      field,
      type: (value: string) => field()?.onChange({ target: { value } }),
      alert: () =>
        elements(find((e) => e.props.role === "alert"))
          .map((e) => e.props.children)
          .filter((c) => typeof c === "string")
          .join(" "),
    };
  }
  afterEach(unmountAll);

  it("keeps the words after a failure and retries with the same id", async () => {
    const dialog = form([
      { ok: false, error: { error: "unreachable" }, now: null },
      { ok: true },
    ]);
    dialog.type("Runs only in harvest season");
    await dialog.press();
    assert.ok(dialog.alert());
    assert.equal(dialog.field()?.value, "Runs only in harvest season");
    await dialog.press();
    assert.equal(dialog.sent.length, 2);
    assert.deepEqual(dialog.sent[0], dialog.sent[1]);
    assert.equal(dialog.done.length, 1);
  });

  it("asks for a reason before it sends anything", async () => {
    const dialog = form([]);
    await dialog.press();
    assert.equal(dialog.sent.length, 0);
  });

  it("names who changed it first, and then saves over their version", async () => {
    const theirs = machine(2, {
      ...excepted,
      exception: {
        ...(excepted.exception as NonNullable<typeof excepted.exception>),
        version: 5,
        reason: "Theirs",
        by_name: "Dana Cole",
      },
    });
    const dialog = form(
      [
        {
          ok: false,
          error: {
            error: "pm_exception_changed",
            by_name: "Dana Cole",
            at: "2026-12-12T15:30:00.000Z",
          },
          now: coverageOf([theirs]),
        },
        { ok: true },
      ],
      excepted,
    );
    dialog.type("Mine");
    await dialog.press();
    assert.equal(dialog.sent[0]?.body.version, 4);
    assert.match(dialog.alert(), /Dana Cole/);
    assert.equal(dialog.field()?.value, "Mine");
    await dialog.press();
    assert.equal(dialog.sent[1]?.body.version, 5);
  });
});

describe("reading coverage (#1709)", () => {
  const { fetch } = globalThis;
  let calls: { method: string; path: string; body: unknown }[] = [];
  let answer: () => Response = () => Response.json(coverageOf([machine(1)]));
  beforeEach(() => {
    calls = [];
    answer = () => Response.json(coverageOf([machine(1)]));
    globalThis.fetch = async (path, init) => {
      calls.push({
        method: init?.method ?? "GET",
        path: String(path),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return answer();
    };
  });
  afterEach(() => {
    unmountAll();
    globalThis.fetch = fetch;
  });

  async function hook() {
    let coverage = {} as ReturnType<typeof usePmCoverage>;
    let online = true;
    const onSignedOut = nothing;
    const drawn = mount(() => {
      coverage = usePmCoverage({
        may: true,
        siteId: "s1",
        active: true,
        online,
        onSignedOut,
      });
      return null;
    }, {});
    const settle = async () => {
      for (let turn = 0; turn < 6; turn++) {
        drawn.tree();
        await new Promise((go) => setTimeout(go));
      }
      drawn.tree();
    };
    await settle();
    return {
      now: () => coverage,
      settle,
      connect: async (to: boolean) => {
        online = to;
        drawn.update({});
        drawn.tree();
      },
    };
  }

  it("has no view offline, nor an old one while it reads again", async () => {
    const page = await hook();
    assert.equal(page.now().view?.counts.gaps, 1);
    await page.connect(false);
    assert.equal(page.now().view, null);
    answer = () => Response.json(coverageOf([machine(1), machine(2)]));
    await page.connect(true);
    assert.equal(page.now().view, null);
    await page.settle();
    assert.equal(page.now().view?.counts.gaps, 2);
  });

  it("drops its view when a refresh fails", async () => {
    const page = await hook();
    answer = () => Response.json({ error: "server_error" }, { status: 500 });
    page.now().reload();
    await page.settle();
    assert.equal(page.now().view, null);
    assert.ok(page.now().failed);
  });

  it("uses the view a write answers with, without reading again", async () => {
    const page = await hook();
    const before = calls.length;
    answer = () => Response.json(coverageOf([machine(2), machine(3)]));
    const body = { id: uuid(60), asset_id: uuid(101), reason: "Leased" };
    const result = await page
      .now()
      .write({ method: "POST", path: "", body } as never);
    await page.settle();
    assert.deepEqual(result, { ok: true });
    assert.equal(calls.length, before + 1);
    assert.deepEqual(calls.at(-1), {
      method: "POST",
      path: "/api/sites/s1/pm-coverage/exceptions",
      body,
    });
    assert.equal(page.now().view?.counts.gaps, 2);
  });

  it("reads again after a refusal that says the view is out of date", async () => {
    const page = await hook();
    let first = true;
    answer = () => {
      if (!first) return Response.json(coverageOf([machine(3)]));
      first = false;
      return Response.json({ error: "asset_covered" }, { status: 409 });
    };
    const result = await page.now().write({
      method: "POST",
      path: "",
      body: { id: uuid(60), asset_id: uuid(101), reason: "Leased" },
    } as never);
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.now?.machines.length, 1);
  });

  it("refuses an answer it can't read", async () => {
    answer = () => Response.json({ machines: "?" });
    const result = await createPmCoverageApi((path, init) =>
      globalThis.fetch(path, init),
    ).read("s1");
    assert.equal(result.ok, false);
  });
});

it("keeps the page's styles free of a colour of its own", () => {
  const css = readFileSync(
    new URL("../src/pm-page.css", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b(?=[;\s])|rgba?\(/i);
  assert.ok(line.id);
});
