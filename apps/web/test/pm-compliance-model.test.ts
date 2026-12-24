import assert from "node:assert/strict";
import { it } from "node:test";
import type { PmComplianceTotals } from "@hum/session";
import {
  PM_COMPLIANCE_ASSETS_SHOWN,
  pmComplianceAssetMatches,
  pmComplianceBreakdownRows,
  pmComplianceDatesProblem,
  pmComplianceGroupOpens,
  pmComplianceGroupTotals,
  pmComplianceListKey,
  pmComplianceListRows,
  pmComplianceLook,
  pmComplianceOffPlace,
  pmComplianceOpens,
  pmComplianceQuery,
  pmComplianceRangeKey,
  pmComplianceRateOpens,
  pmComplianceRefused,
  pmComplianceScopeKey,
  pmComplianceSheetKey,
  pmComplianceSheetNext,
  pmComplianceShown,
} from "../src/pm-compliance-model.ts";
import { savedPmRead } from "../src/pms/usePms.ts";

const packaging = { id: "crew-pack", name: "Packaging crew" };
const sealer = { id: "asset-cs3", name: "Case Sealer CS-3", code: "CS-3" };

it("asks for a preset range by days and a chosen one by dates", () => {
  assert.equal(pmComplianceQuery({ kind: "days", days: 30 }), "days=30");
  assert.equal(
    pmComplianceQuery({ kind: "dates", from: "2026-11-01", to: "2026-11-30" }),
    "from=2026-11-01&to=2026-11-30",
  );
});

it("asks for one number's cycles by outcome and group; Due asks for every outcome", () => {
  const days = { kind: "days", days: 7 } as const;
  assert.equal(
    pmComplianceQuery(days, {
      number: "late",
      group: { kind: "crew", crew: packaging },
    }),
    "days=7&outcome=late&crew=crew-pack",
  );
  assert.equal(
    pmComplianceQuery(days, {
      number: "due",
      group: { kind: "crew", crew: null },
    }),
    "days=7&crew=none",
  );
  assert.equal(
    pmComplianceQuery(days, {
      number: "overdue",
      group: { kind: "asset", asset: sealer },
    }),
    "days=7&outcome=overdue&asset=asset-cs3",
  );
  assert.equal(
    pmComplianceQuery(days, { number: "skipped", group: { kind: "site" } }),
    "days=7&outcome=skipped",
  );
});

it("keeps ranges and scopes apart by key", () => {
  assert.equal(pmComplianceRangeKey({ kind: "days", days: 90 }), "d90");
  assert.equal(
    pmComplianceRangeKey({
      kind: "dates",
      from: "2026-11-01",
      to: "2026-11-30",
    }),
    "2026-11-01/2026-11-30",
  );
  const keys = new Set([
    pmComplianceScopeKey({ number: "late", group: { kind: "site" } }),
    pmComplianceScopeKey({
      number: "late",
      group: { kind: "crew", crew: null },
    }),
    pmComplianceScopeKey({
      number: "late",
      group: { kind: "crew", crew: packaging },
    }),
    pmComplianceScopeKey({
      number: "late",
      group: { kind: "asset", asset: sealer },
    }),
    pmComplianceScopeKey({ number: "due", group: { kind: "site" } }),
  ]);
  assert.equal(keys.size, 5);
});

it("says how many more only below target with fresh numbers", () => {
  assert.deepEqual(pmComplianceLook("below_target", true), {
    showMore: true,
    tone: "amber",
  });
  assert.deepEqual(pmComplianceLook("below_target", false), {
    showMore: false,
    tone: "amber",
  });
  assert.deepEqual(pmComplianceLook("on_target", true), {
    showMore: false,
    tone: "clear",
  });
  for (const state of ["no_target_set", "no_data"] as const)
    assert.deepEqual(pmComplianceLook(state, true), {
      showMore: false,
      tone: null,
    });
});

it("points Switched off at the plate on the right only at the wide layout", () => {
  assert.equal(pmComplianceOffPlace("wide", true), "right");
  assert.equal(pmComplianceOffPlace("compact", true), "below");
  assert.equal(pmComplianceOffPlace("wide", false), null);
  assert.equal(pmComplianceOffPlace("compact", false), null);
});

it("opens a number's cycles only above zero", () => {
  assert.equal(pmComplianceOpens(0), false);
  assert.equal(pmComplianceOpens(1), true);
});

it("finds a report asset by name or equipment tag, including unpunctuated codes", () => {
  const belt = { id: "belt", name: "Conveyor C-14", code: "AST-0015" };
  assert.equal(pmComplianceAssetMatches(belt, "C14"), true);
  assert.equal(pmComplianceAssetMatches(belt, "ast0015"), true);
  assert.equal(
    pmComplianceAssetMatches({ ...belt, code: null }, "  cOnVEyor  "),
    true,
  );
  assert.equal(
    pmComplianceAssetMatches({ ...belt, code: null }, "AST-0015"),
    false,
  );
});

it("shows the first assets in the API's order, then all of them", () => {
  const rows = Array.from({ length: 11 }, (_, i) => i);
  assert.deepEqual(
    pmComplianceBreakdownRows(rows, false),
    rows.slice(0, PM_COMPLIANCE_ASSETS_SHOWN),
  );
  assert.deepEqual(pmComplianceBreakdownRows(rows, true), rows);
  assert.deepEqual(pmComplianceBreakdownRows([3, 1], false), [3, 1]);
});

it("refuses chosen dates that are missing, after today or out of order", () => {
  const today = "2026-12-12";
  assert.equal(pmComplianceDatesProblem("", "2026-12-01", today), "missing");
  assert.equal(
    pmComplianceDatesProblem("2026-12-01", "2026-12-13", today),
    "after_today",
  );
  assert.equal(
    pmComplianceDatesProblem("2026-12-05", "2026-12-01", today),
    "after_to",
  );
  assert.equal(pmComplianceDatesProblem("2026-12-01", today, today), null);
  assert.equal(pmComplianceDatesProblem(today, today, today), null);
});

function totals(
  counts: Partial<PmComplianceTotals["counts"]> = {},
): PmComplianceTotals {
  const all = {
    on_time: 0,
    early: 0,
    late: 0,
    overdue: 0,
    skipped: 0,
    paused: 0,
    switched_off: 0,
    ...counts,
  };
  const due = all.on_time + all.early + all.late + all.overdue + all.skipped;
  const share = (n: number) => (due === 0 ? null : Math.round((n * 100) / due));
  return {
    due,
    left_out: all.paused + all.switched_off,
    rate: due === 0 ? null : share(all.on_time),
    counts: all,
    shares: {
      on_time: share(all.on_time),
      early: share(all.early),
      late: share(all.late),
      overdue: share(all.overdue),
      skipped: share(all.skipped),
    },
  };
}

it("opens a 0% rate's due cycles; a rate with nothing due opens nothing", () => {
  const none = totals({ overdue: 3 });
  assert.equal(none.rate, 0);
  assert.equal(pmComplianceRateOpens(none), true);
  assert.equal(pmComplianceRateOpens(totals({ paused: 2 })), false);
  assert.equal(pmComplianceRateOpens(totals({ on_time: 4 })), true);
});

it("opens a phone group row when it has any cycle, left-out ones included", () => {
  assert.equal(pmComplianceGroupOpens(totals({ overdue: 1 })), true);
  assert.equal(pmComplianceGroupOpens(totals({ paused: 1 })), true);
  assert.equal(pmComplianceGroupOpens(totals()), false);
});

it("lists every outcome for a group, zeros closed, left-out rows without a share", () => {
  const rows = pmComplianceListRows(totals({ on_time: 3, late: 1, paused: 2 }));
  assert.deepEqual(
    rows.counted.map((r) => [r.outcome, r.count, r.share, r.opens]),
    [
      ["on_time", 3, 75, true],
      ["early", 0, 0, false],
      ["late", 1, 25, true],
      ["overdue", 0, 0, false],
      ["skipped", 0, 0, false],
    ],
  );
  assert.deepEqual(
    rows.leftOut.map((r) => [r.outcome, r.count, r.share, r.opens]),
    [
      ["paused", 2, null, true],
      ["switched_off", 0, null, false],
    ],
  );
});

it("finds a group's numbers: the site, a crew, No crew or an asset", () => {
  const site = { ...totals({ on_time: 5 }), target: 90 };
  const crew = { ...totals({ late: 2 }), crew: packaging };
  const noCrew = { ...totals({ overdue: 1 }), crew: null };
  const asset = { ...totals({ skipped: 1 }), asset: sealer };
  const value = {
    site: { ...site, state: "on_target", more_on_time_needed: null },
    crews: [crew, noCrew],
    assets: [asset],
  } as unknown as Parameters<typeof pmComplianceGroupTotals>[0];
  assert.equal(pmComplianceGroupTotals(value, { kind: "site" }), value.site);
  assert.equal(
    pmComplianceGroupTotals(value, { kind: "crew", crew: packaging }),
    crew,
  );
  assert.equal(
    pmComplianceGroupTotals(value, { kind: "crew", crew: null }),
    noCrew,
  );
  assert.equal(
    pmComplianceGroupTotals(value, { kind: "asset", asset: sealer }),
    asset,
  );
  assert.equal(
    pmComplianceGroupTotals(value, {
      kind: "asset",
      asset: { ...sealer, id: "gone" },
    }),
    null,
  );
});

it("steps a phone sheet from a group's list to its cycles and back", () => {
  const group = { kind: "crew", crew: packaging } as const;
  const listed = pmComplianceSheetNext(null, { kind: "list", group });
  assert.deepEqual(listed, { list: group, cycles: null });
  const scope = { number: "late", group } as const;
  const opened = pmComplianceSheetNext(listed, {
    kind: "cycles",
    scope,
    count: 2,
  });
  assert.deepEqual(opened, { list: group, cycles: { scope, count: 2 } });
  assert.deepEqual(pmComplianceSheetNext(opened, { kind: "back" }), listed);
  assert.equal(pmComplianceSheetNext(opened, { kind: "close" }), null);
});

it("opens again as it was left, with the list to go back to", () => {
  const group = { kind: "crew", crew: packaging } as const;
  const scope = { number: "late", group } as const;
  const sheet = { list: group, cycles: { scope, count: 2 } };
  const again = pmComplianceSheetNext(null, { kind: "again", sheet });
  assert.deepEqual(again, sheet);
  assert.deepEqual(pmComplianceSheetNext(again, { kind: "back" }), {
    list: group,
    cycles: null,
  });
});

it("knows a sheet by the control that opened it", () => {
  const group = { kind: "crew", crew: packaging } as const;
  const cycles = { scope: { number: "late", group }, count: 2 } as const;
  assert.equal(
    pmComplianceSheetKey({ list: null, cycles }),
    pmComplianceScopeKey(cycles.scope),
  );
  // A group's row opens its list; the numbers are inside.
  assert.equal(
    pmComplianceSheetKey({ list: group, cycles }),
    pmComplianceListKey(group),
  );
  assert.notEqual(
    pmComplianceListKey(group),
    pmComplianceScopeKey({ number: "due", group }),
  );
});

it("opens a number straight to its cycles with no list to go back to", () => {
  const scope = { number: "due", group: { kind: "site" } } as const;
  const opened = pmComplianceSheetNext(null, {
    kind: "cycles",
    scope,
    count: 4,
  });
  assert.deepEqual(opened, { list: null, cycles: { scope, count: 4 } });
  assert.equal(pmComplianceSheetNext(opened, { kind: "back" }), null);
});

it("treats numbers kept after a failed refresh as not fresh, under Load failed", () => {
  const base = { online: true, rangeFailed: false, refreshFailed: false };
  assert.deepEqual(pmComplianceShown(base), { fresh: true, failure: null });
  assert.deepEqual(pmComplianceShown({ ...base, refreshFailed: true }), {
    fresh: false,
    failure: "refresh",
  });
  assert.deepEqual(pmComplianceShown({ ...base, rangeFailed: true }), {
    fresh: true,
    failure: "range",
  });
  assert.deepEqual(
    pmComplianceShown({ ...base, online: false, refreshFailed: true }),
    { fresh: false, failure: null },
  );
  const kept = pmComplianceShown({ ...base, refreshFailed: true });
  assert.deepEqual(pmComplianceLook("below_target", kept.fresh), {
    showMore: false,
    tone: "amber",
  });
});

it("takes the report away when Hum refuses it, and only then", () => {
  assert.equal(pmComplianceRefused("role_refused"), true);
  assert.equal(pmComplianceRefused("not_found"), true);
  assert.equal(pmComplianceRefused("unreachable"), false);
  assert.equal(pmComplianceRefused("session_ended"), false);
  assert.equal(pmComplianceRefused(null), false);
});

it("opens one interval without sharing cached cycles with the full site or another period", () => {
  const scope = { number: "due", group: { kind: "site" } } as const;
  const period = { from: "2026-12-14", to: "2026-12-20" };
  const first = { ...scope, period };
  assert.equal(
    pmComplianceQuery({ kind: "days", days: 90 }, first),
    "from=2026-12-14&to=2026-12-20",
  );
  assert.notEqual(pmComplianceScopeKey(scope), pmComplianceScopeKey(first));
  assert.notEqual(
    pmComplianceScopeKey(first),
    pmComplianceScopeKey({ ...scope, period: { ...period, to: "2026-12-18" } }),
  );
});

it("withholds previously loaded cycle evidence on reopening the same online sheet", () => {
  const cache = {};
  const first = { cache };
  const next = { cache };
  const earlier = {
    value: ["Pump inspection"],
    at: "2026-12-21",
    access: first,
  };
  assert.equal(savedPmRead(earlier, first, true), earlier);

  assert.equal(savedPmRead(earlier, next, true), undefined);
  // A late response to the first opening is still tagged with its old check.
  const late = { ...earlier, value: ["Late response to the first opening"] };
  assert.equal(savedPmRead(late, next, true), undefined);
  const checked = { ...earlier, access: next };
  assert.equal(savedPmRead(checked, next, true), checked);
});

it("keeps an offline cycle copy only under the same site and permission scope", () => {
  const cache = {};
  const from = {
    value: ["Pump inspection"],
    at: "2026-12-21",
    access: { cache },
  };
  assert.equal(savedPmRead(from, { cache }, false), from);
  assert.equal(savedPmRead(from, { cache }, true), undefined);

  const changedAccess = { cache: {} };
  assert.equal(savedPmRead(from, changedAccess, false), undefined);
  assert.equal(savedPmRead(from, changedAccess, true), undefined);
  assert.equal(savedPmRead(undefined, { cache }, false), undefined);
});

it("keeps the ordinary PM summary cache behavior", () => {
  const saved = { value: { due: 5 }, at: "2026-12-21" };
  assert.equal(savedPmRead(saved, undefined, true), saved);
  assert.equal(savedPmRead(saved, undefined, false), saved);
});
