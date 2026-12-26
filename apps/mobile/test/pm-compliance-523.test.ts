import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Action,
  can,
  type PmComplianceAnswer,
  type PmComplianceCycle,
  type PmComplianceCyclesAnswer,
  type PmComplianceState,
  type PmRecoveryAnswer,
  parsePmComplianceAnswer,
  parsePmComplianceCycle,
  pmComplianceCycleLine,
  type Role,
  type Session,
} from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import {
  type RoleSection,
  type RoleTodayInput,
  roleTodayOf,
} from "../src/home/role-today.ts";
import type {
  ComplianceApi,
  ComplianceError,
} from "../src/pm-compliance/api.ts";
import {
  type ComplianceCache,
  complianceCache,
  complianceFileName,
  complianceShelf,
} from "../src/pm-compliance/cache.ts";
import {
  cycleMeta,
  nothingDueText,
  offMeta,
  offPeriodText,
  statusText,
} from "../src/pm-compliance/copy.ts";
import {
  assetRows,
  closePage,
  datesProblem,
  openPage,
  PM_COMPLIANCE_START,
  type PmComplianceRange,
  type PmComplianceScope,
  pageBelow,
  pickRange,
  rangeAnswered,
  rangeQuery,
  scopeKey,
  startPick,
} from "../src/pm-compliance/model.ts";
import { complianceStore, type Slot } from "../src/pm-compliance/store.ts";
import { closePmAt, type PmsOpen } from "../src/shell/pm-trail.ts";

const ME = "a0000000-0000-4000-8000-000000000001";
const SITE = "5a1e0000-0000-4000-8000-0000000000f1";
const OTHER_SITE = "5a1e0000-0000-4000-8000-0000000000f2";
const SERVER = "https://hum.example.test";
const TZ = "America/Chicago";
const NOW = new Date("2026-12-12T15:12:00.000Z");
const SCOPE = { server: SERVER, personId: ME, siteId: SITE };

function session(roles: Role[]): Session {
  return {
    person: { name: "Rowan Pike", initials: "RP" },
    sites: [
      {
        id: SITE,
        code: "F02",
        name: "Sample Plant 02",
        time_zone: TZ,
        currency: "USD",
      },
    ],
    rolesAt: { F02: roles },
    currentSiteCode: "F02",
    companyRole: null,
  };
}

function totals(onTime: number, due: number, left = 0) {
  const rest = due - onTime;
  return {
    due,
    left_out: left,
    rate: due === 0 ? null : Math.round((onTime / due) * 100),
    counts: {
      on_time: onTime,
      early: 0,
      late: rest,
      overdue: 0,
      skipped: 0,
      paused: left,
      switched_off: 0,
    },
    shares: {
      on_time: due === 0 ? null : Math.round((onTime / due) * 100),
      early: due === 0 ? null : 0,
      late: due === 0 ? null : Math.round((rest / due) * 100),
      overdue: due === 0 ? null : 0,
      skipped: due === 0 ? null : 0,
    },
  };
}

function answer(
  state: PmComplianceState,
  over: { onTime?: number; due?: number; left?: number } = {},
): PmComplianceAnswer {
  const site = totals(over.onTime ?? 109, over.due ?? 120, over.left ?? 0);
  return parsePmComplianceAnswer({
    range: { from: "2026-11-13", to: "2026-12-12", today: "2026-12-12" },
    site: {
      ...site,
      target: state === "no_target_set" ? null : 95,
      state,
      more_on_time_needed: state === "below_target" ? 5 : null,
    },
    crews: [{ ...totals(23, 28, 6), crew: null }],
    assets: [
      {
        ...totals(5, 8),
        asset: { id: "as1", name: "Case Sealer CS-3", code: "CS-3" },
      },
    ],
    switched_off: { pms: 0, cycles: 0, list: [] },
    assets_with_cycles: 1,
    definition: {
      metric: "PM compliance is the share of due PM cycles done on time.",
      target: state === "no_target_set" ? null : "Target: at least 95%.",
      route: "A route checkpoint counts against the asset it checks.",
    },
  });
}

const slot = (
  value: PmComplianceAnswer | null,
  status: Slot<PmComplianceAnswer>["status"] = "ok",
): Slot<PmComplianceAnswer> => ({
  saved: value ? { value, savedAt: NOW.getTime() - 60_000 } : null,
  status,
});

function input(
  roles: Role[],
  over: Partial<RoleTodayInput> = {},
): RoleTodayInput {
  return {
    shown: session(roles),
    guest: false,
    personId: ME,
    siteName: "Sample Plant 02",
    timeZone: TZ,
    now: NOW,
    may: (action: Action) => roles.some((role) => can(role, action)),
    sync: { syncedAt: NOW.getTime() - 60_000, online: true, syncError: false },
    workOrders: {
      orders: [],
      schedule: { shifts: [], crews: [], people: [] },
      crewTime: null,
      flagged: () => null,
    },
    requests: null,
    ...over,
  };
}

function compliance(sections: readonly RoleSection[]) {
  const found = sections.find((s) => s.kind === "pmCompliance");
  assert.ok(found && found.kind === "pmCompliance", "no PM compliance group");
  return found;
}

const kinds = (sections: readonly RoleSection[]) => sections.map((s) => s.kind);

describe("PM compliance on a Manager's Home", () => {
  it("leads when fresh numbers are below target", () => {
    const today = roleTodayOf(
      input(["Manager"], { pmCompliance: slot(answer("below_target")) }),
    );
    assert.deepEqual(kinds(today.sections), [
      "pmCompliance",
      "site",
      "existing",
    ]);
    assert.deepEqual(today.facts, ["Sample Plant 02", "Last 30 days"]);
    assert.equal(today.lift, "offTarget");
    const group = compliance(today.sections);
    assert.equal(group.tone, "amber");
    assert.equal(group.state, "ready");
    assert.equal(group.period, null);
  });

  it("is no miss on target or with no target, toned only on target", () => {
    for (const [state, tone] of [
      ["on_target", "clear"],
      ["no_target_set", null],
      ["no_data", null],
    ] as const) {
      const today = roleTodayOf(
        input(["Manager"], { pmCompliance: slot(answer(state)) }),
      );
      const group = compliance(today.sections);
      assert.equal(group.tone, tone, state);
      assert.equal(today.lift, null, state);
    }
  });

  it("follows a work order in progress, its miss still amber", () => {
    const today = roleTodayOf(
      input(["Manager", "Technician"], {
        plateInProgress: true,
        pmCompliance: slot(answer("below_target")),
      }),
    );
    assert.equal(today.frame, "plate");
    assert.equal(today.lift, "personalWork");
    const group = compliance(today.sections);
    assert.equal(group.tone, "amber");
    assert.equal(today.sections[0]?.kind, "pmCompliance");
  });

  it("keeps the last numbers offline, still amber, with when they loaded", () => {
    const today = roleTodayOf(
      input(["Manager"], {
        sync: { syncedAt: NOW.getTime(), online: false, syncError: false },
        pmCompliance: slot(answer("below_target")),
      }),
    );
    const group = compliance(today.sections);
    assert.equal(group.state, "offline-cached");
    assert.equal(group.tone, "amber");
    assert.equal(group.note, "offline");
    assert.equal(group.savedAt, NOW.getTime() - 60_000);
    assert.equal(group.answer?.site.rate, 91);
    assert.equal(today.lift, null);
  });

  it("keeps a copy with a failed refresh, leads with nothing, and says so", () => {
    const today = roleTodayOf(
      input(["Manager"], {
        pmCompliance: slot(answer("below_target"), "failed"),
      }),
    );
    const group = compliance(today.sections);
    assert.equal(today.lift, null);
    assert.equal(group.note, "failed");
  });

  it("loads, fails or waits for the connection with no copy", () => {
    const online = input(["Manager"]).sync;
    const offline = { ...online, online: false };
    const cases = [
      [slot(null, "loading"), online, "loading"],
      [slot(null, "idle"), online, "loading"],
      [slot(null, "failed"), online, "error"],
      [slot(null, "idle"), offline, "unavailable"],
    ] as const;
    for (const [given, sync, state] of cases) {
      const group = compliance(
        roleTodayOf(input(["Manager"], { sync, pmCompliance: given })).sections,
      );
      assert.equal(group.state, state);
      assert.equal(group.answer, null);
    }
  });

  it("shows nothing for a refused read, another duty, or no site records", () => {
    const refused = roleTodayOf(
      input(["Manager"], { pmCompliance: slot(null, "gone") }),
    );
    assert.deepEqual(kinds(refused.sections), ["site", "existing"]);
    const planner = roleTodayOf(
      input(["Planner"], { pmCompliance: slot(answer("below_target")) }),
    );
    assert.ok(!kinds(planner.sections).includes("pmCompliance"));
    const unread = roleTodayOf(
      input(["Manager"], {
        may: () => false,
        pmCompliance: slot(answer("below_target")),
      }),
    );
    assert.ok(!kinds(unread.sections).includes("pmCompliance"));
  });

  it("names its period in the group when another duty dates the facts", () => {
    const today = roleTodayOf(
      input(["Manager", "Planner"], {
        pmCompliance: slot(answer("on_target")),
      }),
    );
    assert.notEqual(today.facts[1], "Last 30 days");
    assert.equal(compliance(today.sections).period, "Last 30 days");
    assert.equal(today.sections[0]?.kind, "pmCompliance");
  });

  it("leaves a Manager's Home as it was without the number", () => {
    const today = roleTodayOf(input(["Manager"]));
    assert.deepEqual(kinds(today.sections), ["site", "existing"]);
    assert.deepEqual(today.facts, ["Sample Plant 02", "Sat 12 Dec"]);
  });
});

function memory(): Map<string, string> & {
  get(key: string): string | null;
} {
  const map = new Map<string, string>();
  return Object.assign(map, {
    get: (key: string) => Map.prototype.get.call(map, key) ?? null,
  }) as never;
}

describe("the saved copy", () => {
  it("is read back only for the same server, person and site", () => {
    const kv = memory();
    complianceCache(kv, SCOPE).saveSummary("d30", answer("on_target"), 42);
    assert.equal(complianceCache(kv, SCOPE).summary("d30")?.savedAt, 42);
    for (const other of [
      { ...SCOPE, server: "https://other.example.test" },
      { ...SCOPE, personId: "a0000000-0000-4000-8000-000000000009" },
      { ...SCOPE, siteId: OTHER_SITE },
    ])
      assert.equal(complianceCache(kv, other).summary("d30"), null);
    assert.equal(complianceCache(kv, SCOPE).summary("d7"), null);
  });

  it("is read back only under the roles it was read with", () => {
    const kv = memory();
    const planner = { ...SCOPE, access: "Planner" };
    complianceCache(kv, planner).saveSummary("d30", answer("on_target"), 42);
    assert.equal(complianceCache(kv, planner).summary("d30")?.savedAt, 42);
    for (const other of [{ ...SCOPE, access: "Manager" }, SCOPE])
      assert.equal(complianceCache(kv, other).summary("d30"), null);
  });

  it("drops a copy that no longer parses", () => {
    const kv = memory();
    const cache = complianceCache(kv, SCOPE);
    cache.saveSummary("d30", answer("on_target"), 42);
    const [key] = [...kv.keys()];
    assert.ok(key);
    const body = JSON.parse(kv.get(key) ?? "");
    kv.set(key, JSON.stringify({ ...body, value: { site: {} } }));
    assert.equal(cache.summary("d30"), null);
    kv.set(key, "not json");
    assert.equal(cache.summary("d30"), null);
  });

  it("is gone when its person signs out, and a late answer can't bring it back", () => {
    const files = new Map<string, ReturnType<typeof memory>>();
    const shelf = complianceShelf((name) => {
      const file = files.get(name) ?? memory();
      files.set(name, file);
      return file;
    });
    const other = {
      ...SCOPE,
      personId: "a0000000-0000-4000-8000-000000000009",
    };
    const before = shelf.cache(SCOPE);
    before.saveSummary("d30", answer("on_target"), 1);
    shelf.cache(other).saveSummary("d30", answer("on_target"), 2);
    shelf.clear(SCOPE.server, SCOPE.personId);
    before.saveSummary("d30", answer("on_target"), 3);
    assert.equal(shelf.cache(SCOPE).summary("d30"), null);
    assert.equal(shelf.cache(other).summary("d30")?.savedAt, 2);
    shelf.cache(SCOPE).saveSummary("d30", answer("on_target"), 4);
    assert.equal(shelf.cache(SCOPE).summary("d30")?.savedAt, 4);
  });

  it("works without a file", () => {
    const shelf = complianceShelf(() => null);
    const cache = shelf.cache(SCOPE);
    cache.saveSummary("d30", answer("on_target"), 1);
    assert.equal(cache.summary("d30"), null);
    shelf.clear(SCOPE.server, SCOPE.personId);
  });

  it("lives in its own file beside the sync store", () => {
    const name = complianceFileName(SERVER, ME);
    assert.match(name, /^hum-compliance-/);
  });
});

type Pending<T> = {
  resolve: (answer: Answer<T, ComplianceError>) => void;
};

function fakeApi() {
  const asked: {
    range: PmComplianceRange;
    pending: Pending<PmComplianceAnswer>;
  }[] = [];
  const cyclesAsked: Pending<PmComplianceCyclesAnswer>[] = [];
  const recoveryAsked: Pending<PmRecoveryAnswer>[] = [];
  const api: ComplianceApi = {
    summary: (range) =>
      new Promise((resolve) => asked.push({ range, pending: { resolve } })),
    cycles: () => new Promise((resolve) => cyclesAsked.push({ resolve })),
    recovery: () => new Promise((resolve) => recoveryAsked.push({ resolve })),
  };
  return { api, asked, cyclesAsked, recoveryAsked };
}

function storeWith(cache: ComplianceCache = complianceCache(memory(), SCOPE)) {
  const fake = fakeApi();
  let lost = 0;
  const store = complianceStore({
    api: fake.api,
    cache,
    now: () => NOW.getTime(),
    onLost: () => {
      lost += 1;
    },
  });
  return { store, ...fake, lost: () => lost };
}

describe("the PM compliance store", () => {
  it("opens on the saved copy, then the answer, and saves it", async () => {
    const cache = complianceCache(memory(), SCOPE);
    cache.saveSummary("d30", answer("on_target"), 7);
    const { store, asked } = storeWith(cache);
    assert.equal(store.summary(PM_COMPLIANCE_START).saved?.savedAt, 7);
    const done = store.loadSummary(PM_COMPLIANCE_START);
    assert.equal(store.summary(PM_COMPLIANCE_START).status, "loading");
    assert.equal(store.summary(PM_COMPLIANCE_START).saved?.savedAt, 7);
    asked[0]?.pending.resolve({ kind: "ok", value: answer("below_target") });
    assert.equal(await done, "ok");
    const now = store.summary(PM_COMPLIANCE_START);
    assert.equal(now.status, "ok");
    assert.equal(now.saved?.value.site.state, "below_target");
    assert.equal(cache.summary("d30")?.value.site.state, "below_target");
  });

  it("asks once while a load runs", () => {
    const { store, asked } = storeWith();
    void store.loadSummary(PM_COMPLIANCE_START);
    void store.loadSummary(PM_COMPLIANCE_START);
    assert.equal(asked.length, 1);
  });

  it("refreshes without flicker: ok and gone hold, failed loads again and can fail again", async () => {
    const { store, asked } = storeWith();
    const status = () => store.summary(PM_COMPLIANCE_START).status;
    const first = store.loadSummary(PM_COMPLIANCE_START);
    asked[0]?.pending.resolve({ kind: "ok", value: answer("below_target") });
    await first;

    const fromOk = store.loadSummary(PM_COMPLIANCE_START);
    assert.equal(status(), "ok");
    asked[1]?.pending.resolve({ kind: "unreachable" });
    assert.equal(await fromOk, "failed");
    assert.equal(status(), "failed");
    assert.equal(
      store.summary(PM_COMPLIANCE_START).saved?.value.site.state,
      "below_target",
    );

    const fromFailed = store.loadSummary(PM_COMPLIANCE_START);
    assert.equal(status(), "loading");
    asked[2]?.pending.resolve({
      kind: "refused",
      error: { error: "role_refused" },
    });
    assert.equal(await fromFailed, "gone");

    const fromGone = store.loadSummary(PM_COMPLIANCE_START);
    assert.equal(status(), "gone");
    asked[3]?.pending.resolve({ kind: "unreachable" });
    assert.equal(await fromGone, "failed");
  });

  it("keeps the copy when a load fails, and drops it when access is refused", async () => {
    const cache = complianceCache(memory(), SCOPE);
    cache.saveSummary("d30", answer("on_target"), 7);
    const { store, asked } = storeWith(cache);
    const failed = store.loadSummary(PM_COMPLIANCE_START);
    asked[0]?.pending.resolve({ kind: "unreachable" });
    assert.equal(await failed, "failed");
    assert.equal(store.summary(PM_COMPLIANCE_START).saved?.savedAt, 7);
    const refused = store.loadSummary(PM_COMPLIANCE_START);
    asked[1]?.pending.resolve({
      kind: "refused",
      error: { error: "role_refused" },
    });
    assert.equal(await refused, "gone");
    assert.deepEqual(store.summary(PM_COMPLIANCE_START), {
      saved: null,
      status: "gone",
    });
  });

  it("drops every range's copy, on screen and on the phone, when the report is refused", async () => {
    const week = { kind: "days", days: 7 } as const;
    const late: PmComplianceScope = { number: "late", group: { kind: "site" } };
    const cache = complianceCache(memory(), SCOPE);
    const { store, asked } = storeWith(cache);
    const month = store.loadSummary(PM_COMPLIANCE_START);
    asked[0]?.pending.resolve({ kind: "ok", value: answer("on_target") });
    await month;
    store.cycles(PM_COMPLIANCE_START, late);
    const refused = store.loadSummary(week);
    asked[1]?.pending.resolve({
      kind: "refused",
      error: { error: "not_found" },
    });
    assert.equal(await refused, "gone");
    const gone = { saved: null, status: "gone" };
    assert.deepEqual(store.summary(PM_COMPLIANCE_START), gone);
    assert.deepEqual(store.cycles(PM_COMPLIANCE_START, late), gone);
    assert.equal(cache.summary("d30"), null);

    const again = store.loadSummary(PM_COMPLIANCE_START);
    asked[2]?.pending.resolve({ kind: "ok", value: answer("on_target") });
    assert.equal(await again, "ok");
    assert.equal(cache.summary("d30")?.value.site.state, "on_target");
  });

  it("ignores a delayed report answer after another range is refused", async () => {
    const cache = complianceCache(memory(), SCOPE);
    cache.saveSummary("d30", answer("on_target"), 7);
    const { store, asked } = storeWith(cache);
    const delayed = store.loadSummary(PM_COMPLIANCE_START);
    const refusal = store.loadSummary({ kind: "days", days: 7 });
    asked[1]?.pending.resolve({
      kind: "refused",
      error: { error: "not_found" },
    });
    await refusal;
    const retry = store.loadSummary(PM_COMPLIANCE_START);
    assert.equal(asked.length, 3);
    asked[0]?.pending.resolve({ kind: "ok", value: answer("below_target") });
    await delayed;

    assert.equal(store.summary(PM_COMPLIANCE_START).saved, null);
    assert.equal(cache.summary("d30"), null);
    assert.equal(store.loadSummary(PM_COMPLIANCE_START), retry);
    asked[2]?.pending.resolve({ kind: "ok", value: answer("on_target") });
    assert.equal(await retry, "ok");
    assert.equal(cache.summary("d30")?.value.site.state, "on_target");
  });

  it("hides the report and saved copies as soon as a cycle read is refused", async () => {
    const cache = complianceCache(memory(), SCOPE);
    cache.saveSummary("d30", answer("on_target"), 7);
    const { store, cyclesAsked } = storeWith(cache);
    const scope: PmComplianceScope = {
      number: "late",
      group: { kind: "site" },
    };
    assert.equal(store.summary(PM_COMPLIANCE_START).saved?.savedAt, 7);

    const refusal = store.loadCycles(PM_COMPLIANCE_START, scope);
    cyclesAsked[0]?.resolve({
      kind: "refused",
      error: { error: "not_found" },
    });
    await refusal;

    assert.deepEqual(store.summary(PM_COMPLIANCE_START), {
      saved: null,
      status: "gone",
    });
    assert.equal(cache.summary("d30"), null);
  });

  it("keeps the current PM work off the phone's saved copies, and drops all on a refusal", async () => {
    const kv = memory();
    const cache = complianceCache(kv, SCOPE);
    cache.saveSummary("d30", answer("on_target"), 7);
    const { store, recoveryAsked } = storeWith(cache);
    assert.equal(store.summary(PM_COMPLIANCE_START).saved?.savedAt, 7);
    const files = kv.size;
    const loaded = store.loadRecovery();
    const value = { today: "2026-12-12", rows: [] };
    recoveryAsked[0]?.resolve({ kind: "ok", value });
    assert.equal(await loaded, "ok");
    assert.deepEqual(store.recovery().saved?.value, value);
    assert.equal(kv.size, files);

    const refusal = store.loadRecovery();
    recoveryAsked[1]?.resolve({
      kind: "refused",
      error: { error: "not_found" },
    });
    assert.equal(await refusal, "gone");
    const gone = { saved: null, status: "gone" };
    assert.deepEqual(store.recovery(), gone);
    assert.deepEqual(store.summary(PM_COMPLIANCE_START), gone);
    assert.equal(cache.summary("d30"), null);
  });

  it("signs out when the session ended", async () => {
    const { store, asked, lost } = storeWith();
    const done = store.loadSummary(PM_COMPLIANCE_START);
    asked[0]?.pending.resolve({
      kind: "refused",
      error: { error: "session_ended" },
    });
    await done;
    assert.equal(lost(), 1);
  });

  it("takes no answer after it closes, so a site change never shows the old site's", async () => {
    const cache = complianceCache(memory(), SCOPE);
    const { store, asked } = storeWith(cache);
    let heard = 0;
    store.subscribe(() => {
      heard += 1;
    });
    const done = store.loadSummary(PM_COMPLIANCE_START);
    const before = heard;
    store.close();
    asked[0]?.pending.resolve({ kind: "ok", value: answer("below_target") });
    await done;
    assert.equal(heard, before);
    assert.equal(store.summary(PM_COMPLIANCE_START).status, "loading");
    assert.equal(cache.summary("d30"), null);
  });

  it("keeps each range and scope's cycles apart", async () => {
    const { store, cyclesAsked } = storeWith();
    const late: PmComplianceScope = { number: "late", group: { kind: "site" } };
    const due: PmComplianceScope = { number: "due", group: { kind: "site" } };
    const done = store.loadCycles(PM_COMPLIANCE_START, late);
    cyclesAsked[0]?.resolve({
      kind: "ok",
      value: {
        range: { from: "2026-11-13", to: "2026-12-12", today: "2026-12-12" },
        definition: { metric: "m", target: null, route: "r" },
        cycles: [],
      },
    });
    await done;
    assert.equal(store.cycles(PM_COMPLIANCE_START, late).status, "ok");
    assert.equal(store.cycles(PM_COMPLIANCE_START, due).status, "idle");
    assert.equal(store.cycles({ kind: "days", days: 7 }, late).status, "idle");
  });
});

describe("changing the range", () => {
  const week: PmComplianceRange = { kind: "days", days: 7 };
  const quarter: PmComplianceRange = { kind: "days", days: 90 };

  it("keeps the old range shown until the new numbers arrive", () => {
    const asked = pickRange(startPick, week);
    assert.deepEqual(asked.shown, PM_COMPLIANCE_START);
    assert.deepEqual(rangeAnswered(asked, week, true).shown, week);
  });

  it("keeps the old range when the new one fails, and says which failed", () => {
    const failed = rangeAnswered(pickRange(startPick, week), week, false);
    assert.deepEqual(failed.shown, PM_COMPLIANCE_START);
    assert.deepEqual(failed.failed, week);
  });

  it("ignores an answer for a range no longer asked for", () => {
    const now = pickRange(pickRange(startPick, week), quarter);
    assert.deepEqual(rangeAnswered(now, week, true), now);
    assert.deepEqual(rangeAnswered(now, quarter, true).shown, quarter);
  });

  it("asks the API for the range and the number's scope", () => {
    assert.equal(rangeQuery(PM_COMPLIANCE_START), "days=30");
    assert.equal(
      rangeQuery(
        { kind: "dates", from: "2026-12-06", to: "2026-12-12" },
        { number: "late", group: { kind: "crew", crew: null } },
      ),
      "from=2026-12-06&to=2026-12-12&outcome=late&crew=none",
    );
    assert.equal(
      rangeQuery(PM_COMPLIANCE_START, {
        number: "due",
        group: { kind: "asset", asset: { id: "as1", name: "A", code: null } },
      }),
      "days=30&asset=as1",
    );
  });

  it("takes chosen dates only in order and no later than today", () => {
    assert.equal(datesProblem("", "2026-12-12", "2026-12-12"), "missing");
    assert.equal(
      datesProblem("2026-12-01", "2026-12-13", "2026-12-12"),
      "after_today",
    );
    assert.equal(
      datesProblem("2026-12-10", "2026-12-01", "2026-12-12"),
      "after_to",
    );
    assert.equal(datesProblem("2026-12-01", "2026-12-12", "2026-12-12"), null);
  });
});

describe("pages from Home to a cycle's PM", () => {
  const crew = {
    kind: "crew" as const,
    crew: { id: "c1", name: "Packaging crew" },
  };
  const lateForCrew: PmComplianceScope = { number: "late", group: crew };

  it("steps back one page at a time", () => {
    const list = openPage([], { kind: "list", group: crew });
    const cycles = openPage(list, { kind: "cycles", scope: lateForCrew });
    assert.equal(cycles.length, 2);
    assert.deepEqual(pageBelow(cycles, 1), { kind: "list", group: crew });
    assert.equal(pageBelow(cycles, 0), null);
    assert.deepEqual(closePage(cycles, 1), list);
    assert.deepEqual(closePage(cycles, 0), []);
  });

  it("returns from a cycle's PM to the cycles, naming them", () => {
    const trail: PmsOpen[] = [
      { pmId: "pm1", order: null, back: "Late cycles" },
    ];
    assert.deepEqual(closePmAt(trail, 0), { trail: [], order: null });
  });

  it("starts By asset with four rows on a phone", () => {
    assert.deepEqual(assetRows([1, 2, 3, 4, 5, 6], false), [1, 2, 3, 4]);
    assert.equal(assetRows([1, 2, 3, 4, 5, 6], true).length, 6);
  });
});

function cycle(over: Partial<PmComplianceCycle>): PmComplianceCycle {
  return {
    pm: {
      id: "pm1",
      number: "PM-0121",
      name: "Case sealer belt check",
      kind: "asset",
      mode: "fixed",
    },
    asset: { id: "as1", name: "Case Sealer CS-3", code: "CS-3" },
    crew: null,
    cycle: 1,
    due_on: "2026-11-20",
    due_reading: null,
    on: "2026-11-20",
    outcome: "late",
    still_open: false,
    work_order: null,
    done_on: null,
    window_closed_on: "2026-11-21",
    days_after_window: null,
    reason: null,
    by: null,
    at: null,
    ...over,
  };
}

describe("a cycle's words", () => {
  it("reads a set done date as done, even while the route's order is open", () => {
    const line = pmComplianceCycleLine(
      cycle({ done_on: "2026-11-24", days_after_window: 3, still_open: true }),
    );
    assert.equal(
      statusText(line.status, TZ),
      "Late · done 24 Nov, 3 days after the window closed",
    );
  });

  it("names No crew and the due day", () => {
    assert.deepEqual(cycleMeta(cycle({})), [
      "PM-0121",
      "Case Sealer CS-3",
      "No crew",
      "due 20 Nov 2026",
    ]);
  });

  it("gives who and when for a skip, leaving out who when nobody is named", () => {
    const skipped = pmComplianceCycleLine(
      cycle({
        outcome: "skipped",
        by: null,
        at: "2026-11-30T20:10:00.000Z",
        reason: "Line down",
      }),
    );
    assert.equal(
      statusText(skipped.status, TZ),
      "Skipped · 30 Nov 2026, 14:10",
    );
  });

  it("shows import attribution only with a known import source", () => {
    const off = cycle({
      outcome: "switched_off",
      at: "2026-11-30T20:10:00Z",
      by: { name: "Sample Planner", role: "Planner" },
      reason: "import",
    });
    const imported = pmComplianceCycleLine(
      parsePmComplianceCycle({ ...off, imported: true }),
    ).status;
    assert.equal(
      statusText(imported, TZ),
      "Switched off by an import · 30 Nov 2026, 14:10",
    );
    assert.ok(imported.kind === "act");
    assert.equal(imported.by, null);
    assert.equal(imported.reason, null);
    for (const source of [false, null, undefined]) {
      const human = pmComplianceCycleLine(
        parsePmComplianceCycle({ ...off, imported: source }),
      ).status;
      assert.equal(
        statusText(human, TZ),
        "Switched off · Sample Planner, Planner · 30 Nov 2026, 14:10",
      );
      assert.ok(human.kind === "act");
      assert.equal(human.reason, "import");
    }
  });

  it("says an import switched a PM off, and a route has no asset", () => {
    const row = {
      pm: {
        id: "pm2",
        number: "PM-0133",
        name: "Line 2 route",
        kind: "route" as const,
        mode: "fixed" as const,
      },
      asset: null,
      cycles: 2,
      periods: [],
    };
    assert.deepEqual(offMeta(row), ["PM-0133", "2 cycles"]);
    assert.equal(
      offPeriodText(
        {
          from: "2026-11-30",
          to: null,
          at: "2026-11-30T20:10:00.000Z",
          by: null,
          reason: null,
          imported: true,
          cycles: [],
        },
        TZ,
      ),
      "Switched off by an import · 30 Nov 2026, 14:10",
    );
  });

  it("explains a range with nothing due by its dates, never as 0%", () => {
    const none = answer("no_data", { onTime: 0, due: 0, left: 2 });
    assert.equal(none.site.rate, null);
    assert.equal(
      nothingDueText(none.site, { from: "2026-12-06", to: "2026-12-12" }),
      "No PM cycle reached its due point between 6 Dec and 12 Dec 2026, so there is no share to show. 2 cycles were left out because their PMs were paused.",
    );
  });
});

it("opens one interval without sharing cached cycles with the full site or another period", () => {
  const scope = { number: "due", group: { kind: "site" } } as const;
  const period = { from: "2026-12-14", to: "2026-12-20" };
  const first = { ...scope, period };
  assert.equal(
    rangeQuery({ kind: "days", days: 90 }, first),
    "from=2026-12-14&to=2026-12-20",
  );
  assert.notEqual(scopeKey(scope), scopeKey(first));
  assert.notEqual(
    scopeKey(first),
    scopeKey({ ...scope, period: { ...period, to: "2026-12-18" } }),
  );
});
