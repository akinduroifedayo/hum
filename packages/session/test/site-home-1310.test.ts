import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AllocatedOrderRecord,
  type PurchaseRequestRecord,
  type Role,
  sampleSession,
  withRole,
} from "../src/index.ts";
import {
  createSiteHome,
  readSiteApprovals,
  type SiteApprovals,
  type SiteHomeReads,
  type SiteHomeScope,
  type SiteRead,
  sharedSiteNotes,
  siteHomeScope,
  siteHomeView,
  siteReadRefused,
} from "../src/site-home.ts";
import {
  type ReadSiteFigure,
  SITE_FIGURE_IDS,
  SITE_FIGURES,
  type SiteBreakdown,
  type SiteFigureId,
  type SiteMeasure,
  type SitePerformance,
  siteFigureIdsOf,
} from "../src/site-performance.ts";

const LOST = { kind: "lost" } as const;
const FAILED = { kind: "failed" } as const;
const ok = <T>(value: T) => ({ kind: "ok", value }) as const;

const figure = (id: SiteFigureId, miss = false): ReadSiteFigure => ({
  id,
  state: "read",
  value: miss ? 20 : 5,
  target: miss
    ? { state: "off_target", applied: 10, entered: 10 }
    : { state: "no_target_set" },
  change: { state: "no_data" },
  left_out: 0,
  definition: [],
  money:
    SITE_FIGURES[id].unit === "money"
      ? { currency: "EUR", excludes_labour: false }
      : null,
});
const scope = {
  site_id: "site",
  as_of: "2026-12-22T12:00:00.000Z",
  range: { from: "2026-11-23", to: "2026-12-22" },
  comparison: { from: "2026-10-24", to: "2026-11-22" },
};
const performance = (...misses: SiteFigureId[]): SitePerformance => ({
  ...scope,
  figures: SITE_FIGURE_IDS.map((id) => figure(id, misses.includes(id))),
});
const breakdown = (measure: SiteMeasure): SiteBreakdown => ({
  ...scope,
  measure,
  figures: siteFigureIdsOf(measure).map((id) => figure(id, id === "downtime")),
  groups: [],
  jobs: [{ id: "job", code: "WO-1", title: "Change seal" }],
});
const waiting: SiteApprovals = {
  complete: true,
  rows: [
    {
      kind: "request",
      id: "request",
      request_id: "request",
      code: null,
      name: "Example Seal",
      vendor: "Example Supplies",
      total: "10.00",
      currency: "EUR",
    },
  ],
};
const none: SiteApprovals = { complete: true, rows: [] };

const reads = (over: Partial<SiteHomeReads> = {}): SiteHomeReads => ({
  performance: async () => ok(performance("downtime")),
  breakdown: async (measure) => ok(breakdown(measure)),
  approvals: async () => ok(waiting),
  ...over,
});
const session = (role: Role) => withRole(sampleSession, role);
const scopeFor = (
  role: Role,
  over: Partial<SiteHomeReads> = {},
  person = "person",
): SiteHomeScope => {
  const made = siteHomeScope(session(role), person, reads(over));
  assert.ok(made);
  return made;
};
async function opened(role: Role, over: Partial<SiteHomeReads> = {}) {
  const home = createSiteHome();
  await home.open(scopeFor(role, over));
  return home;
}
const measuresOf = (home: ReturnType<typeof createSiteHome>) =>
  siteHomeView(home.state()).measures.map(({ measure }) => measure);

describe("who has a site home", () => {
  it("gives one to Manager and Viewer, with approvals for Manager alone", () => {
    assert.partialDeepStrictEqual(scopeFor("Manager"), {
      duty: "manager",
      approvals: true,
    });
    assert.partialDeepStrictEqual(scopeFor("Viewer"), {
      duty: "viewer",
      approvals: false,
    });
    for (const role of ["Requester", "Planner", "Admin"] as const)
      assert.equal(siteHomeScope(session(role), "person", reads()), null);
    const guest = { ...session("Viewer"), guest: { ends_on: "2026-12-31" } };
    assert.equal(siteHomeScope(guest, "person", reads()), null);
  });

  it("changes its key with the person, the site and the roles held", () => {
    const other = { ...session("Manager"), currentSiteCode: "T01" };
    const keys = [
      scopeFor("Manager").key,
      scopeFor("Manager", {}, "someone else").key,
      scopeFor("Viewer").key,
      siteHomeScope(
        { ...other, rolesAt: { T01: ["Manager"] } },
        "person",
        reads(),
      )?.key,
    ];
    assert.equal(new Set(keys).size, 4);
  });
});

describe("the Manager's group", () => {
  it("leads with the largest miss once, then the other measures, then approvals", async () => {
    const home = await opened("Manager", {
      performance: async () => ok(performance("downtime", "cost")),
    });
    const view = siteHomeView(home.state());
    assert.deepEqual(view.sections, ["measures", "approvals"]);
    assert.partialDeepStrictEqual(view.lead, {
      measure: "downtime",
      leading: "downtime",
    });
    assert.deepEqual(measuresOf(home), [
      "pm_compliance",
      "time_to_repair",
      "time_between_stops",
      "backlog",
      "cost",
    ]);
    assert.deepEqual(view.lifts, ["offTarget", "approval"]);
  });

  it("keeps both Backlog figures together when its hours lead", async () => {
    const home = await opened("Manager", {
      performance: async () => ok(performance("backlog_hours")),
    });
    const { lead } = siteHomeView(home.state());
    assert.equal(lead?.leading, "backlog_hours");
    assert.deepEqual(
      lead?.figures.map(({ id }) => id),
      ["backlog_count", "backlog_hours"],
    );
    assert.ok(!measuresOf(home).includes("backlog"));
  });

  it("shows six measures and no lead when nothing misses, and lifts nothing quiet", async () => {
    const home = await opened("Manager", {
      performance: async () => ok(performance()),
      approvals: async () => ok(none),
    });
    const view = siteHomeView(home.state());
    assert.equal(view.lead, null);
    assert.equal(view.measures.length, 6);
    assert.equal(view.approvals?.quiet, true);
    assert.deepEqual(view.lifts, []);
  });

  it("never calls a failed, loading or partly read queue clear", async () => {
    const failed = await opened("Manager", { approvals: async () => FAILED });
    assert.partialDeepStrictEqual(siteHomeView(failed.state()).approvals, {
      status: "failed",
      quiet: false,
    });
    const partial = await opened("Manager", {
      approvals: async () => ok({ complete: false, rows: [] }),
    });
    assert.equal(siteHomeView(partial.state()).approvals?.quiet, false);
    const home = createSiteHome();
    const loading = home.open(scopeFor("Manager"));
    assert.partialDeepStrictEqual(siteHomeView(home.state()).approvals, {
      status: "loading",
      quiet: false,
    });
    await loading;
  });
});

describe("the Viewer's snapshot", () => {
  it("shows all six measures, the exceptions and the jobs, and never reads approvals", async () => {
    let approvals = 0;
    const home = await opened("Viewer", {
      approvals: async () => {
        approvals += 1;
        return ok(waiting);
      },
    });
    await home.openBreakdown("downtime");
    const view = siteHomeView(home.state());
    assert.deepEqual(view.sections, ["measures"]);
    assert.equal(view.approvals, null);
    assert.equal(view.lead, null);
    assert.equal(view.measures.length, 6);
    assert.deepEqual(
      view.exceptions.map(({ id }) => id),
      ["downtime"],
    );
    assert.deepEqual(view.breakdown?.value?.jobs, breakdown("downtime").jobs);
    assert.equal(approvals, 0);
  });
});

describe("failed reads and lost access", () => {
  it("keeps each section when the other fails", async () => {
    const measures = await opened("Manager", {
      performance: async () => {
        throw new Error("offline");
      },
    });
    const view = siteHomeView(measures.state());
    assert.equal(view.status, "failed");
    assert.deepEqual(view.measures, []);
    assert.equal(view.approvals?.rows.length, 1);
  });

  it("keeps the last values on a failed refresh, lifting nothing", async () => {
    let fail = false;
    const home = await opened("Manager", {
      performance: async () => (fail ? FAILED : ok(performance("cost"))),
      approvals: async () => (fail ? FAILED : ok(waiting)),
    });
    fail = true;
    await home.refresh();
    const view = siteHomeView(home.state());
    assert.equal(view.status, "failed");
    assert.equal(view.lead?.measure, "cost");
    assert.equal(view.approvals?.rows.length, 1);
    assert.deepEqual(view.lifts, []);
  });

  it("clears everything once the site can't be read, from any read", async () => {
    let lost = false;
    const home = await opened("Manager", {
      performance: async () => (lost ? LOST : ok(performance("cost"))),
      breakdown: async (measure) => (lost ? LOST : ok(breakdown(measure))),
    });
    await home.openBreakdown("cost");
    lost = true;
    await home.openBreakdown("cost");
    assert.deepEqual(siteHomeView(home.state()), {
      duty: "manager",
      status: "lost",
      as_of: null,
      range: null,
      comparison: null,
      sections: ["measures"],
      lead: null,
      measures: [],
      exceptions: [],
      approvals: null,
      breakdown: null,
      returnTo: null,
      lifts: [],
    });
    await home.refresh();
    assert.equal(siteHomeView(home.state()).status, "lost");
  });

  it("drops approvals alone when only those are refused", async () => {
    let lost = false;
    const home = await opened("Manager", {
      approvals: async () => (lost ? LOST : ok(waiting)),
    });
    lost = true;
    await home.refresh();
    const view = siteHomeView(home.state());
    assert.equal(view.approvals, null);
    assert.deepEqual(view.sections, ["measures"]);
    assert.equal(view.status, "ready");
  });

  it("clears before the next scope loads, and ignores the last scope's late answer", async () => {
    let answer: (read: SiteRead<SitePerformance>) => void = () => {};
    const home = createSiteHome();
    const late = home.open(
      scopeFor("Manager", {
        performance: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      }),
    );
    const next = home.open(scopeFor("Viewer"));
    assert.equal(home.state().performance.value, null);
    assert.equal(home.state().approvals, null);
    await next;
    answer(ok(performance("cost")));
    await late;
    assert.deepEqual(
      siteHomeView(home.state()).exceptions.map(({ id }) => id),
      ["downtime"],
    );
    await home.open(null);
    assert.equal(home.state().performance.value, null);
    assert.deepEqual(siteHomeView(home.state()).sections, []);
  });

  it("tells a refusal of access from a server that failed", () => {
    for (const error of ["not_found", "role_refused", "session_ended"])
      assert.deepEqual(siteReadRefused(error), LOST);
    for (const error of ["server_error", "no_connection"])
      assert.deepEqual(siteReadRefused(error), FAILED);
  });
});

it("asks a timer's refresh through the timer's reads, and a person's through their own", async () => {
  const asked: string[] = [];
  const readsBy = (who: string): SiteHomeReads => ({
    performance: async () => {
      asked.push(`${who} performance`);
      return ok(performance("cost"));
    },
    breakdown: async (measure) => {
      asked.push(`${who} breakdown`);
      return ok(breakdown(measure));
    },
    approvals: async () => {
      asked.push(`${who} approvals`);
      return ok(waiting);
    },
  });
  const all = (who: string) => [
    `${who} performance`,
    `${who} approvals`,
    `${who} breakdown`,
  ];
  const home = await opened("Manager", readsBy("person"));
  await home.openBreakdown("cost");
  asked.length = 0;

  await home.refresh(readsBy("timer"));
  assert.deepEqual(asked.splice(0), all("timer"));
  await home.refresh();
  assert.deepEqual(asked.splice(0), all("person"));
  await home.openBreakdown("backlog");
  assert.deepEqual(asked, ["person breakdown"]);
});

describe("the breakdown on Home", () => {
  it("opens over the same values and returns to the measure it came from", async () => {
    const home = await opened("Manager");
    const before = home.state().performance;
    await home.openBreakdown("downtime");
    assert.partialDeepStrictEqual(siteHomeView(home.state()).breakdown, {
      measure: "downtime",
      status: "ready",
    });
    home.closeBreakdown();
    const view = siteHomeView(home.state());
    assert.equal(view.breakdown, null);
    assert.equal(view.returnTo, "downtime");
    assert.deepEqual(home.state().performance, before);
  });

  it("shows the measure picked last, whichever answers first", async () => {
    const answers = new Map<SiteMeasure, () => void>();
    const home = await opened("Manager", {
      breakdown: (measure) =>
        new Promise((resolve) =>
          answers.set(measure, () => resolve(ok(breakdown(measure)))),
        ),
    });
    const first = home.openBreakdown("cost");
    const second = home.openBreakdown("backlog");
    answers.get("backlog")?.();
    answers.get("cost")?.();
    await Promise.all([first, second]);
    assert.equal(home.state().breakdown?.value?.measure, "backlog");
  });

  it("keeps an old breakdown's own time when only the summary refreshes, until a retry", async () => {
    const later = "2026-12-22T12:05:00.000Z";
    let as_of = scope.as_of;
    let fail = false;
    const home = await opened("Manager", {
      performance: async () => ok({ ...performance("cost"), as_of }),
      breakdown: async (measure) =>
        fail ? FAILED : ok({ ...breakdown(measure), as_of }),
    });
    await home.openBreakdown("cost");
    as_of = later;
    fail = true;
    await home.refresh();
    const old = siteHomeView(home.state());
    assert.equal(old.status, "ready");
    assert.equal(old.as_of, later);
    assert.equal(old.breakdown?.status, "failed");
    assert.equal(old.breakdown?.value?.as_of, scope.as_of);
    fail = false;
    await home.openBreakdown("cost");
    const { breakdown: retried } = siteHomeView(home.state());
    assert.equal(retried?.status, "ready");
    assert.equal(retried?.value?.as_of, later);
  });

  it("clears the summary too when a refresh is refused the breakdown", async () => {
    let lost = false;
    const home = await opened("Manager", {
      breakdown: async (measure) => (lost ? LOST : ok(breakdown(measure))),
    });
    await home.openBreakdown("cost");
    lost = true;
    await home.refresh();
    const view = siteHomeView(home.state());
    assert.equal(view.status, "lost");
    assert.equal(view.as_of, null);
    assert.equal(view.approvals, null);
    assert.equal(view.breakdown, null);
  });

  it("starts with a measure picked earlier, read afresh", async () => {
    const home = createSiteHome();
    const opening = home.open(scopeFor("Manager"), "cost");
    assert.deepEqual(home.state().breakdown, {
      measure: "cost",
      value: null,
      status: "loading",
    });
    await opening;
    assert.equal(home.state().breakdown?.value?.measure, "cost");
    await home.open(null, "cost");
    assert.equal(home.state().breakdown, null);
  });

  it("keeps Home when only the breakdown fails", async () => {
    const home = await opened("Manager", { breakdown: async () => FAILED });
    await home.openBreakdown("cost");
    const view = siteHomeView(home.state());
    assert.partialDeepStrictEqual(view.breakdown, {
      status: "failed",
      value: null,
    });
    assert.equal(view.status, "ready");
  });
});

describe("a figure that changed since Home was read", () => {
  const at = (minute: number) =>
    `2026-12-22T12:${String(minute).padStart(2, "0")}:00.000Z`;
  const nextDays = {
    range: { from: "2026-11-24", to: "2026-12-23" },
    comparison: { from: "2026-10-25", to: "2026-11-23" },
  };
  const backlogOf = (count: number): ReadSiteFigure => ({
    ...figure("backlog_count"),
    value: count,
    target: {
      state: count > 7 ? "off_target" : "on_target",
      applied: 7,
      entered: 7,
    },
  });
  const summaryOf = (count: number, minute: number): SitePerformance => ({
    ...performance(),
    as_of: at(minute),
    figures: SITE_FIGURE_IDS.map((id) =>
      id === "backlog_count" ? backlogOf(count) : figure(id),
    ),
  });
  const behind = (count: number, minute: number): SiteBreakdown => ({
    ...breakdown("backlog"),
    as_of: at(minute),
    figures: [backlogOf(count), figure("backlog_hours")],
    jobs: Array.from({ length: count }, (_, index) => ({
      id: `job-${index}`,
      code: `WO-${index}`,
      title: "Change seal",
    })),
  });
  const costOf = (value: number, labour: boolean): ReadSiteFigure => ({
    ...figure("cost"),
    value,
    target: labour ? { state: "off_target", applied: 10, entered: 10 } : null,
    money: { currency: "EUR", excludes_labour: !labour },
  });
  const costSummary = (labour: boolean, minute: number): SitePerformance => ({
    ...performance(),
    as_of: at(minute),
    figures: SITE_FIGURE_IDS.map((id) =>
      id === "cost" ? costOf(labour ? 20 : 5, labour) : figure(id),
    ),
  });
  const costBehind = (labour: boolean, minute: number): SiteBreakdown => ({
    ...breakdown("cost"),
    as_of: at(minute),
    figures: [costOf(labour ? 20 : 5, labour)],
  });
  const shown = (
    home: ReturnType<typeof createSiteHome>,
    id: SiteFigureId = "backlog_count",
  ) => {
    const found = home
      .state()
      .performance.value?.figures.find((each) => each.id === id);
    return found?.state === "read" ? found.value : found?.state;
  };
  function held<T>() {
    const answers: ((read: SiteRead<T>) => void)[] = [];
    return {
      answers,
      read: () =>
        new Promise<SiteRead<T>>((resolve) => {
          answers.push(resolve);
        }),
    };
  }
  const settled = () => new Promise((resolve) => setImmediate(resolve));

  it("moves the headline, target, lead and date from 7 to 8 with the jobs behind it", async () => {
    const again = held<SitePerformance>();
    let first = true;
    const home = await opened("Manager", {
      performance: () => {
        if (!first) return again.read();
        first = false;
        return Promise.resolve(ok(summaryOf(7, 0)));
      },
      breakdown: async () => ok(behind(8, 5)),
    });
    assert.equal(siteHomeView(home.state()).lead, null);
    const seen: [unknown, unknown][] = [];
    home.subscribe(() => {
      const jobs = home.state().breakdown?.value?.jobs.length;
      if (jobs !== undefined) seen.push([shown(home), jobs]);
    });

    const opening = home.openBreakdown("backlog");
    await settled();
    const early = siteHomeView(home.state());
    assert.equal(early.lead?.leading, "backlog_count");
    assert.equal(early.status, "loading");
    assert.equal(early.as_of, at(0));
    assert.equal(early.breakdown?.value?.as_of, at(5));

    again.answers[0]?.(ok(summaryOf(8, 6)));
    await opening;
    const view = siteHomeView(home.state());
    assert.equal(view.status, "ready");
    assert.equal(view.as_of, at(6));
    assert.equal(view.breakdown?.value?.as_of, at(5));
    assert.deepEqual(
      view.exceptions.map(({ id }) => id),
      ["backlog_count"],
    );
    assert.ok(seen.length > 0);
    for (const pair of seen) assert.deepEqual(pair, [8, 8]);
  });

  it("reads the summary once when nothing changed", async () => {
    let asked = 0;
    const home = await opened("Manager", {
      performance: async () => {
        asked += 1;
        return ok(summaryOf(7, 0));
      },
      breakdown: async () => ok(behind(7, 5)),
    });
    await home.openBreakdown("backlog");
    assert.equal(asked, 1);
    assert.equal(home.state().performance.value?.as_of, at(0));
  });

  it("keeps the newer figure after closing when the summary can't be read again", async () => {
    let fail = false;
    const home = await opened("Manager", {
      performance: async () => (fail ? FAILED : ok(summaryOf(7, 0))),
      breakdown: async () => ok(behind(8, 5)),
    });
    fail = true;
    await home.openBreakdown("backlog");
    home.closeBreakdown();
    assert.equal(shown(home), 8);
    const view = siteHomeView(home.state());
    assert.equal(view.status, "failed");
    assert.equal(view.as_of, at(0));
    assert.deepEqual(view.lifts, ["approval"]);
  });

  it("ignores a summary asked for before the breakdown that answers after it", async () => {
    const late = held<SitePerformance>();
    let turn = 0;
    const home = await opened("Manager", {
      performance: () => {
        turn += 1;
        return turn === 2
          ? late.read()
          : Promise.resolve(ok(turn === 1 ? summaryOf(7, 0) : summaryOf(8, 6)));
      },
      breakdown: async () => ok(behind(8, 5)),
    });
    const refreshing = home.refresh();
    await home.openBreakdown("backlog");
    late.answers[0]?.(ok(summaryOf(7, 4)));
    await refreshing;
    assert.equal(shown(home), 8);
    assert.equal(home.state().performance.value?.as_of, at(6));
  });

  it("agrees through a refresh whichever part answers first", async () => {
    for (const summaryFirst of [true, false]) {
      const summaries = held<SitePerformance>();
      const parts = held<SiteBreakdown>();
      const home = await opened("Manager", {
        performance: async () => ok(summaryOf(7, 0)),
        breakdown: async () => ok(behind(7, 0)),
      });
      await home.openBreakdown("backlog");
      const refreshing = home.refresh({
        ...reads(),
        performance: summaries.read,
        breakdown: parts.read,
      });
      const answers = [
        () => summaries.answers[0]?.(ok(summaryOf(8, 5))),
        () => parts.answers[0]?.(ok(behind(8, 5))),
      ];
      for (const answer of summaryFirst ? answers : answers.reverse()) {
        answer();
        await settled();
        assert.equal(
          shown(home),
          home.state().breakdown?.value?.jobs.length,
          `summary first: ${summaryFirst}`,
        );
      }
      await refreshing;
      assert.equal(shown(home), 8);
    }
  });

  it("shows the newer headline beside evidence that couldn't refresh, through a retry", async () => {
    const retry = held<SiteBreakdown>();
    const home = await opened("Manager", {
      performance: async () => ok(summaryOf(7, 0)),
      breakdown: async () => ok(behind(7, 0)),
    });
    await home.openBreakdown("backlog");
    const next = {
      ...reads(),
      performance: async () => ok(summaryOf(8, 5)),
      breakdown: async () => FAILED,
    };
    await home.refresh(next);
    assert.equal(shown(home), 8);
    assert.equal(home.state().breakdown?.status, "failed");
    assert.equal(home.state().breakdown?.value?.as_of, at(0));
    const again = home.refresh({ ...next, breakdown: retry.read });
    assert.equal(shown(home), 8);
    retry.answers[0]?.(ok(behind(8, 6)));
    await again;
    assert.equal(shown(home), 8);
    assert.equal(home.state().breakdown?.value?.jobs.length, 8);
  });

  it("never puts a new day's figure under the old day's dates", async () => {
    const again = held<SitePerformance>();
    let first = true;
    const home = await opened("Manager", {
      performance: () => {
        if (!first) return again.read();
        first = false;
        return Promise.resolve(ok(summaryOf(7, 0)));
      },
      breakdown: async () => ok({ ...behind(8, 5), ...nextDays }),
    });
    const opening = home.openBreakdown("backlog");
    await settled();
    assert.equal(shown(home), 7);
    assert.deepEqual(home.state().performance.value?.range, scope.range);
    again.answers[0]?.(ok({ ...summaryOf(8, 6), ...nextDays }));
    await opening;
    assert.equal(shown(home), 8);
    assert.deepEqual(home.state().performance.value?.range, nextDays.range);
  });

  it("withholds evidence while midnight falls between the two answers, until a retry", async () => {
    for (const summaryFirst of [true, false])
      for (const summaryNewer of [true, false]) {
        const label = `summary first: ${summaryFirst}, newer: ${summaryNewer}`;
        const summaries = held<SitePerformance>();
        const parts = held<SiteBreakdown>();
        let nextDay = false;
        const day = () => (nextDay ? nextDays : {});
        const home = await opened("Manager", {
          performance: async () =>
            ok({ ...summaryOf(nextDay ? 8 : 7, nextDay ? 7 : 0), ...day() }),
          breakdown: async () =>
            ok({ ...behind(nextDay ? 8 : 7, nextDay ? 6 : 0), ...day() }),
        });
        await home.openBreakdown("backlog");
        home.subscribe(() => {
          const { performance: slot, breakdown: open } = home.state();
          if (slot.value && open?.value)
            assert.deepEqual(open.value.range, slot.value.range, label);
        });
        const refreshing = home.refresh({
          ...reads(),
          performance: summaries.read,
          breakdown: parts.read,
        });
        const answers = [
          () =>
            summaries.answers[0]?.(
              ok(
                summaryNewer
                  ? { ...summaryOf(8, 5), ...nextDays }
                  : summaryOf(7, 4),
              ),
            ),
          () =>
            parts.answers[0]?.(
              ok(
                summaryNewer ? behind(7, 4) : { ...behind(8, 5), ...nextDays },
              ),
            ),
        ];
        for (const answer of summaryFirst ? answers : answers.reverse()) {
          answer();
          await settled();
        }
        await refreshing;
        assert.deepEqual(
          siteHomeView(home.state()).breakdown,
          { measure: "backlog", value: null, status: "failed" },
          label,
        );
        assert.equal(shown(home), summaryNewer ? 8 : 7, label);

        nextDay = true;
        await home.openBreakdown("backlog");
        const view = siteHomeView(home.state());
        assert.equal(view.breakdown?.status, "ready", label);
        assert.equal(view.breakdown?.value?.jobs.length, 8, label);
        assert.deepEqual(view.range, nextDays.range, label);
        assert.equal(shown(home), 8, label);
      }
  });

  it("shows evidence again once a later summary reaches its days", async () => {
    const home = await opened("Manager", {
      performance: async () => ok(summaryOf(7, 0)),
      breakdown: async () => ok({ ...behind(8, 5), ...nextDays }),
    });
    await home.openBreakdown("backlog");
    assert.partialDeepStrictEqual(home.state().breakdown, {
      value: null,
      status: "failed",
    });
    const late = held<SiteBreakdown>();
    const refreshing = home.refresh({
      ...reads(),
      performance: async () => ok({ ...summaryOf(8, 6), ...nextDays }),
      breakdown: late.read,
    });
    await settled();
    assert.equal(home.state().breakdown?.value?.jobs.length, 8);
    late.answers[0]?.(FAILED);
    await refreshing;
    assert.equal(home.state().breakdown?.status, "failed");
    assert.equal(home.state().breakdown?.value?.as_of, at(5));
  });

  it("clears everything when the second summary read is refused", async () => {
    let lost = false;
    const home = await opened("Manager", {
      performance: async () => (lost ? LOST : ok(summaryOf(7, 0))),
      breakdown: async () => ok(behind(8, 5)),
    });
    lost = true;
    await home.openBreakdown("backlog");
    const { performance: slot, breakdown: open } = home.state();
    assert.deepEqual(slot, { value: null, status: "lost" });
    assert.equal(open, null);
  });

  it("keeps the last scope's figure out of the next one", async () => {
    const late = held<SiteBreakdown>();
    const home = await opened("Manager", {
      performance: async () => ok(summaryOf(7, 0)),
      breakdown: late.read,
    });
    const opening = home.openBreakdown("backlog");
    await home.open(
      scopeFor("Viewer", { performance: async () => ok(summaryOf(7, 0)) }),
    );
    late.answers[0]?.(ok(behind(8, 5)));
    await opening;
    assert.equal(shown(home), 7);
    assert.equal(home.state().breakdown, null);
  });

  it("drops the inclusive cost and its rank once a breakdown hides labour", async () => {
    let fail = false;
    for (const days of [{}, nextDays]) {
      fail = false;
      const home = await opened("Manager", {
        performance: async () => (fail ? FAILED : ok(costSummary(true, 0))),
        breakdown: async () => ok({ ...costBehind(false, 5), ...days }),
      });
      assert.equal(siteHomeView(home.state()).lead?.leading, "cost");
      fail = true;
      await home.openBreakdown("cost");
      assert.notEqual(shown(home, "cost"), 20);
      assert.equal(siteHomeView(home.state()).lead, null);
    }
  });

  it("drops inclusive evidence once the summary hides labour, and a late copy of it", async () => {
    const late = held<SiteBreakdown>();
    const home = await opened("Manager", {
      performance: async () => ok(costSummary(true, 0)),
      breakdown: async () => ok(costBehind(true, 0)),
    });
    await home.openBreakdown("cost");
    const refreshing = home.refresh({
      ...reads(),
      performance: async () => ok(costSummary(false, 5)),
      breakdown: late.read,
    });
    await settled();
    assert.equal(shown(home, "cost"), 5);
    assert.equal(home.state().breakdown?.value, null);
    late.answers[0]?.(ok(costBehind(true, 4)));
    await refreshing;
    assert.partialDeepStrictEqual(home.state().breakdown, {
      value: null,
      status: "failed",
    });
    assert.equal(shown(home, "cost"), 5);
    assert.equal(siteHomeView(home.state()).lead, null);
  });

  const RESTRICTED_AT = [1, 2, 3];
  const assertRestricted = (
    home: ReturnType<typeof createSiteHome>,
    label: string,
  ) => {
    const cost = home
      .state()
      .performance.value?.figures.find(({ id }) => id === "cost");
    assert.deepEqual(cost, costOf(5, false), label);
    const view = siteHomeView(home.state());
    assert.equal(view.lead, null, label);
    assert.deepEqual(view.exceptions, [], label);
  };

  it("lets a summary that hides labour win over a breakdown, whatever their times or order", async () => {
    for (const minute of RESTRICTED_AT)
      for (const summaryFirst of [true, false]) {
        const label = `restricted at ${minute}, summary first: ${summaryFirst}`;
        const summaries = held<SitePerformance>();
        const parts = held<SiteBreakdown>();
        let now = 0;
        const home = await opened("Manager", {
          performance: async () => ok(costSummary(true, now)),
          breakdown: async () => ok(costBehind(true, now)),
        });
        await home.openBreakdown("cost");
        const refreshing = home.refresh({
          ...reads(),
          performance: summaries.read,
          breakdown: parts.read,
        });
        const answers = [
          () => summaries.answers[0]?.(ok(costSummary(false, minute))),
          () => parts.answers[0]?.(ok(costBehind(true, 2))),
        ];
        for (const answer of summaryFirst ? answers : answers.reverse()) {
          answer();
          await settled();
        }
        await refreshing;
        assertRestricted(home, label);
        assert.deepEqual(
          home.state().breakdown,
          { measure: "cost", value: null, status: "failed" },
          label,
        );
        home.closeBreakdown();
        assertRestricted(home, label);

        now = 10;
        await home.openBreakdown("cost");
        assert.equal(shown(home, "cost"), 20, label);
        assert.equal(home.state().breakdown?.status, "ready", label);
        home.closeBreakdown();
        assert.equal(siteHomeView(home.state()).lead?.leading, "cost", label);
      }
  });

  it("lets a breakdown that hides labour win over a summary, whatever their times or order", async () => {
    for (const minute of RESTRICTED_AT)
      for (const summaryFirst of [true, false]) {
        const label = `restricted at ${minute}, summary first: ${summaryFirst}`;
        const summaries = held<SitePerformance>();
        const parts = held<SiteBreakdown>();
        let now = 0;
        const home = await opened("Manager", {
          performance: async () => ok(costSummary(true, now)),
          breakdown: async () => ok(costBehind(true, now)),
        });
        await home.openBreakdown("cost");
        const refreshing = home.refresh({
          ...reads(),
          performance: summaries.read,
          breakdown: parts.read,
        });
        const answers = [
          () => summaries.answers[0]?.(ok(costSummary(true, 2))),
          () => parts.answers[0]?.(ok(costBehind(false, minute))),
        ];
        for (const answer of summaryFirst ? answers : answers.reverse()) {
          answer();
          await settled();
        }
        await refreshing;
        assertRestricted(home, label);
        assert.deepEqual(
          home.state().breakdown?.value,
          costBehind(false, minute),
          label,
        );
        home.closeBreakdown();
        assertRestricted(home, label);
        await home.refresh({ ...reads(), performance: async () => FAILED });
        assertRestricted(home, label);

        now = 10;
        await home.refresh();
        assert.equal(shown(home, "cost"), 20, label);
        assert.equal(siteHomeView(home.state()).lead?.leading, "cost", label);
      }
  });

  it("withholds a first summary that answers after a breakdown hiding labour", async () => {
    for (const days of [{}, nextDays]) {
      const summaries = held<SitePerformance>();
      const home = createSiteHome();
      const opening = home.open(
        scopeFor("Manager", {
          performance: summaries.read,
          breakdown: async () => ok({ ...costBehind(false, 1), ...days }),
        }),
        "cost",
      );
      await settled();
      summaries.answers[0]?.(ok(costSummary(true, 2)));
      await opening;
      const expected = days === nextDays ? "failed" : 5;
      assert.equal(shown(home, "cost"), expected);
      home.closeBreakdown();
      assert.equal(shown(home, "cost"), expected);
      assert.equal(siteHomeView(home.state()).lead, null);
    }
  });

  it("reads the summary again when a breakdown asked for earlier hides labour", async () => {
    let asked = 0;
    const home = await opened("Manager", {
      performance: async () => {
        asked += 1;
        return ok(costSummary(asked === 1, asked === 1 ? 2 : 3));
      },
      breakdown: async () => ok(costBehind(false, 1)),
    });
    await home.openBreakdown("cost");
    assert.equal(asked, 2);
    assert.equal(home.state().performance.value?.as_of, at(3));
    home.closeBreakdown();
    assertRestricted(home, "after the second summary");
  });

  describe("an answer to a read since closed or replaced", () => {
    const leaves: [
      string,
      (home: ReturnType<typeof createSiteHome>) => unknown,
      SiteMeasure | undefined,
    ][] = [
      ["closed", (home) => home.closeBreakdown(), undefined],
      ["switched", (home) => home.openBreakdown("backlog"), "backlog"],
    ];
    async function leftBehind(
      leave: (home: ReturnType<typeof createSiteHome>) => unknown,
      over: Partial<SiteHomeReads> = {},
    ) {
      const late = held<SiteBreakdown>();
      const home = await opened("Manager", {
        performance: async () => ok(costSummary(true, 0)),
        breakdown: (measure) =>
          measure === "cost"
            ? late.read()
            : Promise.resolve(ok(breakdown(measure))),
        ...over,
      });
      const opening = home.openBreakdown("cost");
      await leave(home);
      const answer = async (read: SiteRead<SiteBreakdown>) => {
        late.answers[0]?.(read);
        await opening;
      };
      return { home, answer };
    }

    it("hides the inclusive cost without opening again, until a later read", async () => {
      for (const [label, leave, open] of leaves) {
        const { home, answer } = await leftBehind(leave);
        assert.equal(shown(home, "cost"), 20, label);
        await answer(ok(costBehind(false, 5)));
        assert.equal(shown(home, "cost"), "failed", label);
        assert.equal(siteHomeView(home.state()).lead, null, label);
        assert.equal(home.state().breakdown?.value?.measure, open, label);
        await home.refresh({ ...reads(), performance: async () => FAILED });
        assert.equal(shown(home, "cost"), "failed", label);
        await home.refresh();
        assert.equal(shown(home, "cost"), 20, label);
      }
    });

    it("clears everything when it says access is gone", async () => {
      for (const [label, leave] of leaves) {
        const { home, answer } = await leftBehind(leave);
        await answer(LOST);
        const { performance: slot, breakdown: open, approvals } = home.state();
        assert.deepEqual(slot, { value: null, status: "lost" }, label);
        assert.equal(open, null, label);
        assert.equal(approvals, null, label);
      }
    });

    it("changes nothing when it hides nothing", async () => {
      for (const [label, leave] of leaves)
        for (const read of [ok(costBehind(true, 5)), FAILED]) {
          const { home, answer } = await leftBehind(leave);
          const before = home.state();
          await answer(read);
          assert.equal(home.state(), before, label);
        }
    });

    it("keeps an inclusive summary asked for before it from showing the cost", async () => {
      const { home, answer } = await leftBehind((each) =>
        each.closeBreakdown(),
      );
      const summaries = held<SitePerformance>();
      const refreshing = home.refresh({
        ...reads(),
        performance: summaries.read,
      });
      await answer(ok(costBehind(false, 5)));
      summaries.answers[0]?.(ok(costSummary(true, 6)));
      await refreshing;
      assert.equal(shown(home, "cost"), "failed");
      await home.refresh();
      assert.equal(shown(home, "cost"), 20);
    });

    it("hides the same measure opened again, whichever answers first", async () => {
      for (const lateFirst of [true, false]) {
        const label = `late first: ${lateFirst}`;
        const parts = held<SiteBreakdown>();
        const home = await opened("Manager", {
          performance: async () => ok(costSummary(true, 0)),
          breakdown: parts.read,
        });
        const first = home.openBreakdown("cost");
        home.closeBreakdown();
        const second = home.openBreakdown("cost");
        const answers = [
          () => parts.answers[0]?.(ok(costBehind(false, 5))),
          () => parts.answers[1]?.(ok(costBehind(true, 0))),
        ];
        for (const answer of lateFirst ? answers : answers.reverse()) {
          answer();
          await settled();
        }
        await Promise.all([first, second]);
        assert.deepEqual(
          home.state().breakdown,
          { measure: "cost", value: null, status: "failed" },
          label,
        );
        const third = home.openBreakdown("cost");
        parts.answers[2]?.(ok(costBehind(true, 7)));
        await third;
        assert.equal(home.state().breakdown?.value?.as_of, at(7), label);
        assert.equal(shown(home, "cost"), 20, label);
      }
    });

    it("never puts its own figures over a fresher restricted read", async () => {
      const { home, answer } = await leftBehind((each) =>
        each.closeBreakdown(),
      );
      await home.refresh({
        ...reads(),
        performance: async () => ok(costSummary(false, 6)),
      });
      await answer(
        ok({ ...costBehind(false, 5), figures: [costOf(4, false)] }),
      );
      assertRestricted(home, "the fresher read");
      assert.equal(home.state().performance.value?.as_of, at(6));
    });

    it("hides through a replaced summary, and drops the evidence behind it", async () => {
      const late = held<SitePerformance>();
      const home = await opened("Manager", {
        performance: async () => ok(costSummary(true, 0)),
        breakdown: async () => ok(costBehind(true, 0)),
      });
      await home.openBreakdown("cost");
      const replaced = home.refresh({ ...reads(), performance: late.read });
      await home.refresh();
      late.answers[0]?.(ok(costSummary(false, 5)));
      await replaced;
      assert.equal(shown(home, "cost"), "failed");
      assert.deepEqual(home.state().breakdown, {
        measure: "cost",
        value: null,
        status: "failed",
      });
    });

    it("drops approvals when a replaced read of them is refused, and a copy still on its way", async () => {
      const queues = held<SiteApprovals>();
      const home = await opened("Manager");
      const both = { ...reads(), approvals: queues.read };
      const first = home.refresh(both);
      const second = home.refresh(both);
      queues.answers[0]?.(LOST);
      await first;
      assert.equal(home.state().approvals, null);
      queues.answers[1]?.(ok(waiting));
      await second;
      assert.equal(home.state().approvals, null);
      assert.equal(home.state().performance.status, "ready");
    });

    it("never touches Home after signing out, another site, or coming back", async () => {
      const other = siteHomeScope(
        {
          ...session("Manager"),
          currentSiteCode: "T01",
          rolesAt: { T01: ["Manager"] },
        },
        "person",
        reads({ performance: async () => ok(costSummary(true, 0)) }),
      );
      assert.ok(other);
      const back = scopeFor("Manager", {
        performance: async () => ok(costSummary(true, 0)),
      });
      for (const path of [[null], [other], [null, back], [other, back]])
        for (const read of [LOST, ok(costBehind(false, 5))]) {
          const { home, answer } = await leftBehind((each) =>
            each.closeBreakdown(),
          );
          for (const next of path) await home.open(next);
          const before = home.state();
          await answer(read);
          assert.equal(home.state(), before);
        }
    });
  });
});

const terms = {
  total_cost: "10.00",
  stock_units: 1,
  currency: "EUR",
} as PurchaseRequestRecord["terms"];
const request = (
  id: string,
  over: Partial<PurchaseRequestRecord> = {},
): PurchaseRequestRecord => ({
  id,
  code: `PR-${id}`,
  version: 1,
  status: "pending",
  terms,
  site_id: "site",
  part_name: "Example Seal",
  vendor_name: "Example Supplies",
  part_bin_id: "bin",
  jobs: [],
  order: null,
  available_actions: ["approve", "reject"],
  ...over,
});
const combined = (
  id: string,
  status: "pending" | "approved",
): NonNullable<PurchaseRequestRecord["allocation_orders"]>[number] => ({
  id,
  code: `PO-${id}`,
  status,
  vendor_name: "Example Supplies",
  total_cost: "30.00",
  currency: "EUR",
  first_part_name: "Example Belt",
});
const detail = (
  available_actions: AllocatedOrderRecord["available_actions"],
): AllocatedOrderRecord => ({
  order: {
    id: "order",
    site_id: "site",
    status: "pending",
    version: 1,
    decision_reason: null,
  },
  vendor_name: "Example Supplies",
  can_edit: false,
  vendors: [],
  available_actions,
  lines: [],
});

describe("reading approvals", () => {
  it("lists only what this person may decide, through every page", async () => {
    const first = [
      request("1"),
      request("2", { available_actions: [] }),
      request("3", { available_actions: ["create"] }),
    ];
    const second = request("4", {
      order: {
        id: "order-4",
        code: "PO-4",
        version: 1,
        status: "pending",
        terms: { ...terms, total_cost: "12.00" },
      },
    });
    const answer = await readSiteApprovals({
      page: async (before) =>
        before === "3"
          ? ok({ rows: [second], next: null })
          : ok({ rows: first, next: "3" }),
      order: async () => FAILED,
    });
    assert.ok(answer.kind === "ok");
    assert.equal(answer.value.complete, true);
    assert.deepEqual(
      answer.value.rows.map((r) => [r.kind, r.id, r.request_id, r.total]),
      [
        ["request", "1", "1", "10.00"],
        ["order", "order-4", "4", "12.00"],
      ],
    );
  });

  it("opens each pending combined order once to check who may decide it", async () => {
    const asked: string[] = [];
    const orders = [
      combined("mine", "pending"),
      combined("theirs", "pending"),
      combined("hidden", "pending"),
      combined("done", "approved"),
    ];
    const row = { available_actions: [], allocation_orders: orders };
    const answer = await readSiteApprovals({
      page: async () =>
        ok({ rows: [request("1", row), request("2", row)], next: null }),
      order: async (id) => {
        asked.push(id);
        if (id === "hidden") return LOST;
        return ok(detail(id === "mine" ? ["approve", "reject"] : []));
      },
    });
    assert.deepEqual(asked.sort(), ["hidden", "mine", "theirs"]);
    assert.ok(answer.kind === "ok");
    assert.partialDeepStrictEqual(answer.value.rows, [
      { kind: "allocation", id: "mine", request_id: null, total: "30.00" },
    ]);
    assert.equal(answer.value.rows.length, 1);
  });

  it("fails whole rather than showing part of the queue", async () => {
    const page = ok({ rows: [request("1")], next: "1" });
    assert.deepEqual(
      await readSiteApprovals({
        page: async (before) => (before ? FAILED : page),
        order: async () => FAILED,
      }),
      FAILED,
    );
    assert.deepEqual(
      await readSiteApprovals({
        page: async () => LOST,
        order: async () => FAILED,
      }),
      LOST,
    );
  });

  it("stops at a limit and says the queue is incomplete", async () => {
    let turn = 0;
    const answer = await readSiteApprovals({
      page: async () => {
        turn += 1;
        return ok({
          rows: [request(String(turn), { available_actions: [] })],
          next: String(turn),
        });
      },
      order: async () => FAILED,
    });
    assert.deepEqual(answer, ok({ complete: false, rows: [] }));
  });
});

it("says once only what no figure has", () => {
  const since = scope.as_of;
  const change = { state: "missing_history", recorded_from: since } as const;
  const repair: ReadSiteFigure = { ...figure("time_to_repair"), change };
  const cost: ReadSiteFigure = { ...figure("cost"), change };
  assert.deepEqual(sharedSiteNotes([repair, cost]), {
    noTargets: true,
    noEarlier: { since },
  });
  const never = { state: "missing_history", recorded_from: null } as const;
  assert.deepEqual(
    sharedSiteNotes([
      { ...repair, change: never },
      { ...cost, change: never },
    ]).noEarlier,
    { since: null },
  );
  const { noTargets, noEarlier } = sharedSiteNotes([
    repair,
    figure("cost", true),
  ]);
  assert.deepEqual([noTargets, noEarlier], [false, null]);
  assert.equal(
    sharedSiteNotes([repair, { ...cost, target: null }]).noTargets,
    false,
  );
  const later = "2026-12-10T00:00:00Z";
  assert.deepEqual(
    sharedSiteNotes([
      { ...cost, change: { ...change, recorded_from: later } },
      repair,
      { ...figure("downtime"), change },
    ]).noEarlier,
    { since },
  );
  for (const figures of [
    [],
    [repair],
    [repair, { id: "cost", state: "failed" } as const],
  ])
    assert.deepEqual(sharedSiteNotes(figures), {
      noTargets: false,
      noEarlier: null,
    });
});
