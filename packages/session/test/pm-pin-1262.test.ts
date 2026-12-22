import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type HomePin,
  openingPmComplianceView,
  type PmComplianceAnswer,
  type PmComplianceFacts,
  type PmComplianceGroupFilter,
  type PmCompliancePmFacts,
  type PmComplianceViewSettings,
  type PmCycleOutcome,
  parseAddHomePin,
  parseHomePin,
  parseHomePins,
  parsePmComplianceAnswer,
  parsePmComplianceViewSettings,
  parseSavePmComplianceView,
  pmComplianceComparison,
  pmComplianceFiltersQuery,
  pmComplianceReport,
  pmComplianceSummaryQuery,
  pmComplianceWholeSite,
  pmDay,
  pmPinCard,
  SavedViewProblem,
} from "../src/index.ts";
import { SessionViewError } from "../src/parse.ts";

const PIN = "30000000-0000-4000-8000-000000000001";
const VIEW = "20000000-0000-4000-8000-000000000001";
const CREW = "10000000-0000-4000-8000-000000000001";
const PLAN = "10000000-0000-4000-8000-000000000002";
const day = pmDay;

const settings: PmComplianceViewSettings = {
  range: { kind: "days", days: 90 },
  filters: { crew: CREW, asset: null, location: "none", plan: null },
  presentation: "comparison",
};

function pm(
  id: string,
  crew: string | null,
  cycles: [string, PmCycleOutcome][],
): PmCompliancePmFacts {
  return {
    id,
    number: id.toUpperCase(),
    name: `${id} service`,
    kind: "asset",
    mode: "fixed",
    asset_id: "pump-1",
    state: null,
    open: null,
    versions: [{ day: day("2025-01-01"), default_crew_id: crew }],
    ended: cycles.map(([on, outcome], i) => ({
      cycle: i + 1,
      due_day: day(on),
      due_reading: null,
      governing: "time" as const,
      outcome,
      ended_day: day(on),
      work_order: null,
      checkpoints: [],
      stops: [],
      reason: null,
      by: null,
      at: null,
      switched_off_at: null,
    })),
    switches: [],
    switched_off: null,
  };
}

const facts = (filter?: PmComplianceGroupFilter): PmComplianceFacts => ({
  range: { from: day("2026-11-08"), to: day("2026-11-14") },
  today: day("2026-11-14"),
  target: 75,
  pms: [
    pm("pm-1", "day", [
      ["2026-11-02", "on_time"],
      ["2026-11-08", "on_time"],
      ["2026-11-09", "late"],
    ]),
    pm("pm-2", null, [
      ["2026-11-03", "late"],
      ["2026-11-10", "on_time"],
      ["2026-11-11", "switched_off"],
    ]),
  ],
  assets: [{ id: "pump-1", name: "Feed pump 1", code: "FP-01" }],
  crews: [{ id: "day", name: "Day crew" }],
  ...(filter && { filter }),
});

function answerOf(given: PmComplianceFacts): PmComplianceAnswer {
  const { cycles: _, ...numbers } = pmComplianceReport(given);
  return parsePmComplianceAnswer(
    JSON.parse(
      JSON.stringify({
        ...numbers,
        ...(!pmComplianceWholeSite(given.filter ?? {}) && { scope: "subset" }),
        assets_with_cycles: numbers.assets.length,
        definition: { metric: "Counted.", target: null, route: "By asset." },
      }),
    ),
  );
}

const pinOf = (over: Partial<PmComplianceViewSettings> = {}) =>
  ({
    id: PIN,
    kind: "pm_compliance",
    view_id: VIEW,
    link: "linked",
    state: "available",
    name: "Last month",
    settings: { ...openingPmComplianceView, ...over },
  }) satisfies HomePin;

describe("PM compliance for part of the site", () => {
  it("gives each filter the numbers its row has in the whole report", () => {
    const whole = pmComplianceReport(facts());
    for (const [filter, row] of [
      [{ crew: "day" }, whole.crews.find((r) => r.crew?.id === "day")],
      [{ crew: null }, whole.crews.find((r) => r.crew === null)],
      [{ asset: "pump-1" }, whole.assets[0]],
      [{ location: null }, whole.locations[0]],
      [{ plan: "pm-2" }, whole.plans.find((r) => r.plan.id === "pm-2")],
    ] as const) {
      const part = pmComplianceReport(facts(filter)).site;
      assert.ok(row, JSON.stringify(filter));
      assert.deepEqual(
        [part.due, part.left_out, part.rate, part.counts, part.shares],
        [row.due, row.left_out, row.rate, row.counts, row.shares],
      );
    }
  });

  it("keeps a cycle only when every filter matches", () => {
    const { site } = pmComplianceReport(facts({ crew: "day", plan: "pm-2" }));
    assert.deepEqual([site.due, site.rate], [0, null]);
  });

  it("has no target or state of its own, whatever the site's target", () => {
    for (const filter of [{ crew: "day" }, { crew: null }, { plan: "pm-2" }])
      assert.partialDeepStrictEqual(pmComplianceReport(facts(filter)).site, {
        target: null,
        state: "no_target_set",
        more_on_time_needed: null,
      });
    assert.equal(pmComplianceReport(facts()).site.state, "below_target");
  });

  it("narrows the period before in the same way", () => {
    const before = { from: day("2026-11-01"), to: day("2026-11-07") };
    const part = facts({ crew: "day" });
    const { previous } = pmComplianceComparison(
      part,
      before,
      pmComplianceReport(part),
    );
    assert.deepEqual([previous.due, previous.on_time], [1, 1]);
  });
});

describe("a PM compliance pin on Home", () => {
  it("shows the whole site's own numbers, target and state", () => {
    const answer = answerOf(facts());
    const card = pmPinCard(pinOf(), () => answer);
    assert.ok(card.state === "shown");
    assert.equal(card.answer, answer);
    assert.deepEqual(card.judgement, { target: 75, state: "below_target" });
    assert.equal(card.targetNote, null);
  });

  it("judges no part of the site, even with nothing due, and says why", () => {
    for (const filter of [
      { crew: "day" },
      { crew: null },
      { crew: "day", plan: "pm-2" },
    ]) {
      const card = pmPinCard(pinOf(), () => answerOf(facts(filter)));
      assert.ok(card.state === "shown");
      assert.equal(card.judgement, null);
      assert.equal(card.targetNote, "Targets apply to the whole site");
    }
  });

  it("asks for its settings as they are now, so an older answer never shows", () => {
    const read = new Map([
      [pmComplianceSummaryQuery({ kind: "days", days: 30 }), answerOf(facts())],
    ]);
    const card = (over: Partial<PmComplianceViewSettings>) =>
      pmPinCard(
        pinOf(over),
        ({ range, filters }) =>
          read.get(pmComplianceSummaryQuery(range, filters)) ?? null,
      ).state;
    assert.equal(card({}), "shown");
    assert.equal(card({ presentation: "timeline" }), "shown");
    assert.equal(card({ range: { kind: "days", days: 7 } }), "unread");
    assert.equal(card({ filters: settings.filters }), "unread");
  });

  it("shows nothing of a removed source, and never asks for its numbers", () => {
    const removed = {
      id: PIN,
      kind: "pm_compliance",
      view_id: VIEW,
      link: "linked",
      state: "source_removed",
    } as const;
    assert.deepEqual(
      pmPinCard(removed, () => assert.fail("asked for numbers")),
      { state: "source_removed", id: PIN },
    );
  });
});

describe("saving a PM compliance view", () => {
  const body = { name: " Day crew ", revision: 0, settings };

  it("keeps the range as chosen, so last 90 days stays relative", () => {
    const sent = JSON.parse(JSON.stringify(body));
    assert.deepEqual(parseSavePmComplianceView(sent), {
      name: "Day crew",
      revision: 0,
      settings,
    });
    const range = { kind: "dates", from: "2026-11-01", to: "2026-11-30" };
    assert.deepEqual(
      parsePmComplianceViewSettings({ ...settings, range }).range,
      range,
    );
  });

  it("names the field it refuses, and never drops a bad filter", () => {
    const { plan: _, ...threeFilters } = settings.filters;
    const dates = { kind: "dates", from: "2026-11-02", to: "2026-11-01" };
    for (const [over, field] of [
      [{ target: 95 }, "settings"],
      [{ presentation: "pie" }, "presentation"],
      [{ range: { kind: "days", days: 14 } }, "range"],
      [{ range: { kind: "days", days: 7, from: "2026-11-01" } }, "range"],
      [{ range: dates }, "range"],
      [{ range: { ...dates, to: "2026-11-31" } }, "range"],
      [{ range: null }, "range"],
      [{ filters: threeFilters }, "filters"],
      [{ filters: { ...settings.filters, crew: "day" } }, "filters"],
      [{ filters: { ...settings.filters, plan: "none" } }, "filters"],
    ] as const)
      assert.throws(
        () =>
          parseSavePmComplianceView({
            ...body,
            settings: { ...settings, ...over },
          }),
        (err) => err instanceof SavedViewProblem && err.field === field,
        JSON.stringify(over),
      );
  });

  it("asks Hum for the range and every filter, and nothing more for the whole site", () => {
    assert.equal(
      pmComplianceSummaryQuery(settings.range, settings.filters),
      `days=90&crew=${CREW}&location=none`,
    );
    assert.equal(
      pmComplianceSummaryQuery(
        { kind: "dates", from: "2026-11-01", to: "2026-11-30" },
        { ...settings.filters, crew: null, location: null, plan: PLAN },
      ),
      `from=2026-11-01&to=2026-11-30&plan=${PLAN}`,
    );
    const { range, filters } = openingPmComplianceView;
    assert.equal(pmComplianceSummaryQuery(range, filters), "days=30");
    assert.equal(pmComplianceFiltersQuery(filters), "");
  });
});

describe("reading PM compliance pins", () => {
  it("reads them beside Backlog's, each with its own settings", () => {
    const removed = {
      id: "b",
      kind: "backlog",
      view_id: VIEW,
      link: "linked",
      state: "source_removed",
    };
    const pins = [pinOf(settings), removed];
    assert.deepEqual(parseHomePins({ pins }), pins);
    assert.throws(() => parseHomePin({ ...pinOf(), kind: "backlog" }));
  });

  it("reads a removed source only on a linked pin, never on a copy", () => {
    for (const kind of ["backlog", "pm_compliance"] as const) {
      const removed = {
        id: PIN,
        kind,
        view_id: VIEW,
        link: "linked",
        state: "source_removed",
      };
      const pin = parseHomePin(removed);
      assert.ok(pin.state === "source_removed");
      const link: "linked" = pin.link;
      assert.equal(link, "linked");
      const copy = { ...removed, link: "copy" };
      assert.throws(() => parseHomePin(copy), SessionViewError);
      assert.throws(() => parseHomePins({ pins: [copy] }), SessionViewError);
    }
    const kept = { ...pinOf(), link: "copy" };
    assert.deepEqual(parseHomePin(kept), kept);
  });

  it("adds one as linked unless a copy is asked for", () => {
    const asked = { kind: "pm_compliance", view_id: VIEW };
    assert.deepEqual(parseAddHomePin(asked), { ...asked, link: "linked" });
    assert.deepEqual(parseAddHomePin({ ...asked, link: "copy" }), {
      ...asked,
      link: "copy",
    });
  });
});
