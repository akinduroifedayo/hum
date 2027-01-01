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
  live = null as ReturnType<typeof usePmCoverage> | null,
} = {}) {
  return renderToStaticMarkup(
    createElement(
      PmComplianceReport,
      reportProps({
        work,
        coverage,
        page,
        filters,
        online,
        narrow,
        failed,
        live,
      }),
    ),
  );
}
function reportProps({
  work,
  coverage,
  page,
  filters,
  online,
  narrow,
  failed,
  live,
}: {
  work: ReturnType<typeof dueWork>;
  coverage: PmCoverageAnswer | null;
  page: Partial<PmPage>;
  filters: Partial<PmComplianceFilters>;
  online: boolean;
  narrow: boolean;
  failed: string | null;
  live: ReturnType<typeof usePmCoverage> | null;
}) {
  const settings = {
    ...openingPmComplianceView,
    filters: { ...noFilters, ...filters },
  };
  return {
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
      coverage: live ?? {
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
  };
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
      querySelector: (of: string) =>
        of === '[role="tablist"]' ? null : { focus: () => went.push(of) },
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
      hadFocus: { current: false },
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
      onDone: (said: string | null) => done.push(said ?? "nothing"),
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
      refusal: () => find((e) => e.props.role === "alert")?.props,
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

  it("says a refusal in red with its icon, never in amber", async () => {
    for (const error of ["unreachable", "asset_covered", "role_refused"]) {
      const dialog = form([{ ok: false, error: { error }, now: null }]);
      dialog.type("Runs only in harvest season");
      await dialog.press();
      assert.ok(dialog.alert().length > 20, "the words say it");
      // The shared line under a field: redline words, and its own alert icon.
      assert.equal(dialog.refusal()?.className, "hum-field-error");
    }
  });

  it("asks for a reason before it sends anything", async () => {
    const dialog = form([]);
    await dialog.press();
    assert.equal(dialog.sent.length, 0);
  });

  it("quotes their reason without a second full stop", async () => {
    for (const [reason, quoted] of [
      ["Leased", "“Leased”. Save"],
      ["Leased from the dock.", "“Leased from the dock.” Save"],
    ] as const) {
      const exception = excepted.exception as NonNullable<
        typeof excepted.exception
      >;
      const dialog = form(
        [
          {
            ok: false,
            error: {
              error: "pm_exception_changed",
              by_name: "Dana Cole",
              at: "2026-12-12T15:30:00.000Z",
            },
            now: coverageOf([
              machine(2, {
                ...excepted,
                exception: { ...exception, version: 5, reason },
              }),
            ]),
          },
        ],
        excepted,
      );
      dialog.type("Mine");
      await dialog.press();
      assert.ok(dialog.alert().includes(quoted), dialog.alert());
    }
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
        personId: "p1",
        accessKey: "me",
        mayExcept: true,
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
    const saved = page.now().write({
      method: "POST",
      path: "",
      body: { id: uuid(60), asset_id: uuid(101), reason: "Leased" },
    } as never);
    await page.settle();
    const result = await saved;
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

describe("coverage that stopped being now (#1709)", () => {
  const { fetch } = globalThis;
  type Asked = { method: string; path: string; reply: (r: Response) => void };
  let held: Asked[] = [];
  beforeEach(() => {
    held = [];
    globalThis.fetch = (path, init) =>
      new Promise((reply) => {
        held.push({ method: init?.method ?? "GET", path: String(path), reply });
      });
  });
  afterEach(() => {
    unmountAll();
    globalThis.fetch = fetch;
  });

  const fresh = (...n: number[]) =>
    Response.json(coverageOf(n.map((each) => machine(each))));
  const down = () => Response.json({ error: "server_error" }, { status: 500 });
  const changed = () =>
    Response.json(
      { error: "pm_exception_changed", by_name: "Dana Cole", at },
      { status: 409 },
    );
  const create = {
    method: "POST",
    path: "",
    body: { id: uuid(60), asset_id: uuid(101), reason: "Leased" },
  } as const;
  const excepted = machine(1, {
    cover: "excepted",
    exception: {
      id: uuid(60),
      version: 1,
      reason: "Leased",
      by_name: "Sam Kim",
      at,
    },
  });
  const afterSave = () => Response.json(coverageOf([excepted, machine(2)]));

  /** The hook and the page drawn from it, with every request held. */
  function open() {
    let coverage = {} as ReturnType<typeof usePmCoverage>;
    let given = {
      may: true,
      siteId: "s1",
      personId: "p1",
      accessKey: "me",
      mayExcept: true,
      active: true,
      online: true,
    };
    let signedOut = 0;
    const onSignedOut = () => signedOut++;
    const drawn = mount(
      (props) => {
        coverage = usePmCoverage(props as never);
        return null;
      },
      { ...given, onSignedOut },
    );
    const settle = async () => {
      for (let turn = 0; turn < 8; turn++) {
        drawn.tree();
        await new Promise((go) => setTimeout(go));
      }
      drawn.tree();
    };
    return {
      now: () => coverage,
      settle,
      signedOut: () => signedOut,
      close: () => drawn.unmount(),
      change: async (to: Partial<typeof given>) => {
        given = { ...given, ...to };
        drawn.update({ ...given, onSignedOut });
        await settle();
      },
      /** Answers the oldest request held, and says which it was. */
      answer: async (response: Response) => {
        const asked = held.shift();
        assert.ok(asked, "nothing was asked");
        asked.reply(response);
        await settle();
        return `${asked.method} ${asked.path}`;
      },
      retry: async () => {
        coverage.reload();
        await settle();
      },
      /** What the page shows. Due work stays, whatever coverage does. */
      shows: () => {
        const html = draw({ live: coverage, online: given.online });
        assert.match(html, /90%/);
        assert.equal(/Show the 1 missed/.test(html), true);
        assert.equal(
          /loaded 12 Dec 2026, 10:00/.test(html),
          !given.online,
          "due work says when it was saved once it isn't live",
        );
        const figure = /pmp-big[^>]*>(\d+)<\/strong>of \d+ in service/.exec(
          html,
        );
        const gaps = figure ?? /(\d+)<\/strong>of \d+ in service/.exec(html);
        assert.equal(/Machines now/.test(html), gaps !== null);
        assert.equal(/Document exception/.test(html), gaps !== null);
        return {
          gaps: gaps && Number(gaps[1]),
          failed: /load coverage/.test(html),
        };
      },
    };
  }
  const loaded = async () => {
    const page = open();
    await page.settle();
    await page.answer(fresh(1));
    assert.deepEqual(page.shows(), { gaps: 1, failed: false });
    return page;
  };
  const hidden = { gaps: null, failed: false };
  const failed = { gaps: null, failed: true };

  it("keeps a valid view while it refreshes, and hides one that failed until a good answer", async () => {
    const page = await loaded();
    await page.retry();
    assert.equal(held.length, 1);
    assert.deepEqual(page.shows(), { gaps: 1, failed: false });
    await page.answer(down());
    assert.deepEqual(page.shows(), failed);

    await page.retry();
    assert.equal(held.length, 1, "the retry is waiting");
    assert.equal(page.now().view, null);
    assert.deepEqual(page.shows(), hidden);
    await page.answer(down());
    assert.deepEqual(page.shows(), failed);

    await page.retry();
    assert.deepEqual(page.shows(), hidden);
    await page.answer(fresh(1, 2));
    assert.deepEqual(page.shows(), { gaps: 2, failed: false });
  });

  it("hides it from a lost connection until the answer asked for since", async () => {
    const page = await loaded();
    await page.retry();
    await page.change({ online: false });
    assert.deepEqual(page.shows(), hidden);
    await page.change({ online: true });
    assert.equal(held.length, 2);
    assert.deepEqual(page.shows(), hidden);
    await page.answer(fresh(7, 8, 9));
    assert.equal(page.now().view, null, "asked before the connection went");
    assert.deepEqual(page.shows(), hidden);
    await page.answer(fresh(1, 2));
    assert.deepEqual(page.shows(), { gaps: 2, failed: false });
  });

  it("hides it after another site or lost access, back on the same site too", async () => {
    const page = await loaded();
    await page.change({ siteId: "s2" });
    assert.deepEqual(page.shows(), hidden);
    assert.equal(
      await page.answer(fresh(1, 2)),
      "GET /api/sites/s2/pm-coverage",
    );
    assert.deepEqual(page.shows(), { gaps: 2, failed: false });
    await page.change({ siteId: "s1" });
    assert.deepEqual(page.shows(), hidden);
    await page.answer(fresh(1));
    assert.deepEqual(page.shows(), { gaps: 1, failed: false });
    await page.change({ may: false });
    assert.equal(page.now().view, null);
    await page.change({ may: true });
    assert.deepEqual(page.shows(), hidden);
    await page.answer(fresh(1));
    assert.deepEqual(page.shows(), { gaps: 1, failed: false });
  });

  it("hides it when the read after a refused exception fails", async () => {
    const page = await loaded();
    const saved = page.now().write(create);
    await page.answer(changed());
    assert.deepEqual(page.shows(), { gaps: 1, failed: false });
    assert.equal(held.length, 1);
    await page.answer(down());
    const result = await saved;
    assert.ok(!result.ok);
    assert.equal(result.error.error, "pm_exception_changed");
    assert.equal(result.now, null);
    assert.equal(page.now().view, null);
    assert.deepEqual(page.shows(), failed);
    await page.retry();
    assert.deepEqual(page.shows(), hidden);
    await page.answer(fresh(1));
    assert.deepEqual(page.shows(), { gaps: 1, failed: false });
  });

  for (const [name, said, ok] of [
    ["a save", () => afterSave(), true],
    ["a conflict", changed, false],
    [
      "a lost role",
      () => Response.json({ error: "role_refused" }, { status: 403 }),
      false,
    ],
    ["no answer", down, false],
  ] as const) {
    it(`is not brought back by ${name} from before the connection went`, async () => {
      for (const back of [false, true]) {
        const page = await loaded();
        const saved = page.now().write(create);
        await page.change({ online: false });
        if (back) await page.change({ online: true });
        const reads = held.length - 1;
        assert.equal(reads, back ? 1 : 0);
        await page.answer(said());
        assert.equal(page.now().view, null);
        assert.deepEqual(page.shows(), hidden);
        assert.equal(held.length, reads, "it starts no read");
        assert.equal((await saved).ok, ok, "the form hears what happened");
        if (back) {
          await page.answer(afterSave());
          assert.equal(held.length, 0);
          assert.equal(page.now().view?.counts.excepted, 1);
        }
        page.close();
        held = [];
      }
    });

    it(`is left alone by ${name} at a site or a page that was left`, async () => {
      const page = await loaded();
      const saved = page.now().write(create);
      await page.change({ siteId: "s2" });
      assert.equal(held.length, 2);
      await page.answer(said());
      assert.equal(held.length, 1, "it starts no read");
      assert.equal((await saved).ok, ok);
      await page.answer(fresh(4, 5, 6));
      assert.deepEqual(page.shows(), { gaps: 3, failed: false });
      assert.equal(held.length, 0);
      const last = page.now().write(create);
      page.close();
      held.shift()?.reply(said());
      assert.equal((await last).ok, ok);
      assert.equal(held.length, 0);
    });
  }

  it("comes back with a save from the form that stayed open", async () => {
    const page = await loaded();
    await page.retry();
    await page.answer(down());
    assert.deepEqual(page.shows(), failed);
    const saved = page.now().write(create);
    await page.answer(afterSave());
    assert.deepEqual(await saved, { ok: true });
    assert.equal(page.now().view?.counts.excepted, 1);
    assert.equal(page.now().failed, null);
    assert.equal(held.length, 0);
  });

  it("says nothing of a session that ended after the page closed", async () => {
    const page = await loaded();
    const saved = page.now().write(create);
    page.close();
    held
      .shift()
      ?.reply(Response.json({ error: "signed_out" }, { status: 401 }));
    assert.equal((await saved).ok, false);
    assert.equal(page.signedOut(), 0);
  });

  it("never shows a newer read that doesn't hold a save that landed meanwhile", async () => {
    for (const lost of [false, true]) {
      const page = await loaded();
      const saved = page.now().write(create);
      if (lost) {
        await page.change({ online: false });
        await page.change({ online: true });
      } else await page.retry();
      const [save, read] = held;
      held = [save, read].filter((each) => each !== undefined);
      await page.answer(afterSave());
      assert.deepEqual(await saved, { ok: true });
      assert.equal(page.now().view?.counts.excepted ?? null, lost ? null : 1);
      await page.answer(fresh(1, 2));
      assert.notEqual(page.now().view?.counts.excepted, 0, "from before it");
      assert.equal(held.length, 1, "it asks again");
      await page.answer(afterSave());
      assert.equal(page.now().view?.counts.excepted, 1);
      page.close();
      held = [];
    }
  });

  it("drops a newer view from before a save that lands after it", async () => {
    for (const lost of [false, true]) {
      const page = await loaded();
      const saved = page.now().write(create);
      if (lost) {
        await page.change({ online: false });
        await page.change({ online: true });
      } else await page.retry();
      held.reverse();
      await page.answer(fresh(1, 2));
      assert.deepEqual(page.shows(), { gaps: 2, failed: false });
      await page.answer(afterSave());
      assert.deepEqual(await saved, { ok: true });
      assert.equal(page.now().view, null);
      await page.answer(afterSave());
      assert.equal(page.now().view?.counts.excepted, 1);
      assert.equal(held.length, 0);
      page.close();
      held = [];
    }
  });

  it("keeps a newer view that already holds the save", async () => {
    const page = await loaded();
    const saved = page.now().write(create);
    await page.change({ online: false });
    await page.change({ online: true });
    held.reverse();
    await page.answer(afterSave());
    await page.answer(afterSave());
    assert.deepEqual(await saved, { ok: true });
    assert.equal(page.now().view?.counts.excepted, 1);
    assert.equal(held.length, 0);
  });

  it("leaves an open form and its words on the page, for its own site only", () => {
    const nobody = { online: true, view: null, failed: "server_error" };
    const props = (coverage: object) =>
      reportProps({
        work: dueWork(ten()),
        coverage: null,
        page: {},
        filters: {},
        online: true,
        narrow: false,
        failed: null,
        live: coverage as never,
      });
    const drawn = mount(
      PmComplianceReport as Drawn["type"],
      props({ ...nobody, siteId: "s1", view: coverageOf([machine(1)]) }),
    );
    const part = (name: string) =>
      elements(drawn.tree()).find((e) => nameOf(e) === name);
    part("PmMachinesNow")?.props.onExcept({
      kind: "document",
      machine: machine(1),
    });
    const form = part("PmExceptionDialog");
    assert.ok(form);
    drawn.update(props({ ...nobody, siteId: "s1" }));
    assert.equal(part("PmMachinesNow"), undefined);
    assert.equal(part("PmExceptionDialog")?.props.machine, form.props.machine);
    drawn.update(
      props({ ...nobody, siteId: "s2", view: coverageOf([machine(1)]) }),
    );
    assert.equal(part("PmExceptionDialog"), undefined);
  });
});
