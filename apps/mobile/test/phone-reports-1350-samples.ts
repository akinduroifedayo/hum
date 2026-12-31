import assert from "node:assert/strict";
import * as session from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import type { BacklogError } from "../src/backlog/api.ts";
import { backlogStore } from "../src/backlog/store.ts";
import type { ComplianceApi } from "../src/pm-compliance/api.ts";
import { complianceCache } from "../src/pm-compliance/cache.ts";
import {
  type ComplianceStore,
  complianceStore,
} from "../src/pm-compliance/store.ts";
import type { exportStore } from "../src/reports/export-store.ts";
import { overviewStore } from "../src/reports/overview-store.ts";
import type { Look } from "./draw-part.ts";
import { alerts, at, dialogs, settle } from "./phone-reports-1350-draw.ts";
import { heard, tap, typeIn } from "./phone-requests-1358-draw.ts";
import { type Drawn, h } from "./render-bar.ts";

// Invented work at an invented site: Dallas Plant 02, site time Chicago.
// Today is Tue 22 Dec 2026.

export const NOW = Date.parse("2026-12-22T15:00:00.000Z");
export const ZONE = "America/Chicago";
export const uuid = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const ok = <T>(value: T) => ({ kind: "ok" as const, value });
export const down = { kind: "unreachable" as const };
export const refused = <E extends string>(error: E) => ({
  kind: "refused" as const,
  error: { error },
});
export const never = () => new Promise<never>(() => {});

export const places = [
  { id: uuid(1), code: "LOC-0001", name: "Line 3" },
  { id: uuid(2), code: "LOC-0002", name: "Line 4" },
];
export const assets = [
  { id: uuid(11), code: "CS-3", name: "Case Sealer CS-3" },
  { id: uuid(12), code: "PL-1", name: "Palletizer 1" },
];
const crew = { kind: "crew" as const, id: uuid(21), name: "Packaging crew" };
const titles = [
  "Replace the infeed belt",
  "Fix the leak on the filler",
  "Align the outfeed rollers",
  "Replace a guard switch",
  "Tighten the chain guard",
  "Clean the vacuum pump",
  "Swap the photo eye",
  "Grease the lift bearing",
  "Check the pallet stops",
  "Repair the glue nozzle",
  "Reset the light curtain",
  "Change the pusher seal",
];
export const orders: session.BacklogOrder[] = titles.map((title, i) => ({
  id: uuid(100 + i),
  code: `WO-${2601 + i}`,
  title,
  status: i % 3 === 0 ? "in_progress" : "approved",
  priority: ([1, 2, 2, 3, 4] as const)[i % 5] ?? 2,
  scheduled_day: i % 4 === 0 ? "2026-12-23" : null,
  scheduled_shift_id: null,
  estimated_hours: i === 5 ? null : 1.5 + i,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: i % 2 === 0 ? (assets[i % 4 === 0 ? 0 : 1] ?? null) : null,
  locations: [places[i % 3 === 0 ? 0 : 1] as (typeof places)[number]],
  assigned: i % 3 === 0 ? [crew] : [],
  opened_at: new Date(NOW - (i * 5 + 2) * 86_400_000).toISOString(),
}));
export const backlog = (
  list: session.BacklogOrder[] = orders,
  limits: session.BacklogLimits = { count: 10, hours: 60 },
): session.Backlog => ({
  state: "available",
  site_id: "s1",
  as_of: new Date(NOW).toISOString(),
  definition: "Every work order that is approved, scheduled or in progress.",
  orders: list,
  limits,
});

type Live = () => Promise<Answer<session.Backlog, BacklogError>>;
type Past = (instants: readonly string[]) => Promise<never> | unknown;

const everyPast: Past = (instants) =>
  ok({
    readings: instants.map((at) =>
      backlog(orders.slice(0, 5 + (new Date(at).getUTCDate() % 6))),
    ),
  });
/** Site history begins on 1 Dec. */
const shortPast: Past = (instants) =>
  ok({
    readings: instants.map((at) =>
      at < "2026-12-01"
        ? {
            state: "unavailable",
            site_id: "s1",
            as_of: at,
            definition: "Every open work order.",
            reason: "before_history",
            recorded_from: "2026-12-01T06:00:00.000Z",
          }
        : backlog(orders.slice(0, 5 + (new Date(at).getUTCDate() % 6))),
    ),
  });

export const pmCycle = (
  n: number,
  over: Partial<session.PmComplianceCycle> = {},
): session.PmComplianceCycle => ({
  pm: {
    id: `pm-${n}`,
    number: `PM-01${20 + n}`,
    name: ["Monthly gearbox oil check", "Inspect the seals", "Clean the belts"][
      n % 3
    ] as string,
    kind: "asset",
    mode: "fixed",
  },
  asset: {
    id: (assets[n % 2] as (typeof assets)[number]).id,
    name: (assets[n % 2] as (typeof assets)[number]).name,
    code: (assets[n % 2] as (typeof assets)[number]).code,
    location: { id: uuid(1 + (n % 2)), name: n % 2 ? "Line 4" : "Line 3" },
  },
  crew: { id: uuid(21), name: "Packaging crew" },
  cycle: n,
  due_on: `2026-12-${String(4 + n).padStart(2, "0")}`,
  due_reading: null,
  on: `2026-12-${String(4 + n).padStart(2, "0")}`,
  outcome: "on_time",
  still_open: false,
  work_order: null,
  done_on: `2026-12-${String(4 + n).padStart(2, "0")}`,
  window_closed_on: null,
  days_after_window: null,
  reason: null,
  by: null,
  at: null,
  ...over,
});
const cycles = [
  pmCycle(1),
  pmCycle(2, {
    outcome: "late",
    done_on: "2026-12-11",
    window_closed_on: "2026-12-08",
    days_after_window: 3,
  }),
  pmCycle(3),
  pmCycle(4),
  pmCycle(5, { outcome: "overdue", done_on: null, still_open: true }),
];

/** One site's figures and how they stand to its target. */
export const siteOf = (
  all: session.PmComplianceCycle[],
  target: number | null,
): session.PmComplianceAnswer["site"] => {
  const totals = session.pmComplianceTotals(all);
  const state = session.pmComplianceState(totals, target);
  return {
    ...totals,
    target,
    state,
    more_on_time_needed: state === "below_target" ? 2 : null,
  };
};

export interface Net {
  held?: Promise<unknown>;
  down?: boolean;
}
/**
 * Answers the summary and the cycles from one set, as Hum does. `net` can hold
 * the answers back, or have each of them fail.
 */
export function pmSite(all = cycles, net: Net = {}): ComplianceStore {
  const answer = async <T>(all: () => T) => {
    await net.held;
    return net.down ? down : ok(all());
  };
  const definition = {
    metric: "Cycles that were due.",
    target: null,
    route: "Route.",
  };
  const answered = (range: session.PmComplianceRange) => ({
    range:
      range.kind === "dates"
        ? { from: range.from, to: range.to, today: "2026-12-22" }
        : { from: "2026-11-25", to: "2026-12-22", today: "2026-12-22" },
    definition,
  });
  const kept = (query: string) => {
    const only = new URLSearchParams(query);
    const matches = (field: string, id: string | undefined) =>
      !only.has(field) || only.get(field) === id;
    return all.filter(
      ({ asset }) =>
        matches("asset", asset.id) && matches("location", asset.location?.id),
    );
  };
  const api: ComplianceApi = {
    summary: (range, filters) =>
      answer(() => ({
        ...answered(range),
        site: siteOf(
          kept(session.pmComplianceSummaryQuery(range, filters)),
          90,
        ),
        crews: [],
        assets: [],
        assets_with_cycles: 0,
        switched_off: { pms: 0, cycles: 0, list: [] },
      })),
    cycles: (range, scope) =>
      answer(() => ({
        ...answered(range),
        cycles: kept(session.pmComplianceQuery(range, scope)),
      })),
    recovery: async () => down,
  };
  const files = new Map<string, string>();
  return complianceStore({
    api,
    cache: complianceCache(
      {
        get: (key) => files.get(key) ?? null,
        set: (key, value) => void files.set(key, value),
        clear: () => files.clear(),
      },
      { server: "https://hum.example.test", personId: "p1", siteId: "s1" },
    ),
    now: () => NOW,
    onLost: () => {},
  });
}

const lineView = {
  id: uuid(301),
  revision: 1,
  name: "Line 3, urgent first",
  settings: session.backlogViewSettings({
    ...session.openingBacklogView,
    filters: {
      ...session.openingBacklogView.filters,
      location: uuid(1),
      priority: "1",
    },
    sort: { field: "labour", direction: "desc" },
  }),
} as unknown as session.SavedBacklogView;
export const crewView = {
  id: uuid(302),
  revision: 1,
  name: "Packaging crew, 90 days",
  settings: {
    range: { kind: "days", days: 90 },
    filters: { ...session.openingPmComplianceView.filters, crew: uuid(21) },
    presentation: "headline",
  },
} as session.SavedPmComplianceView;
export const libraryOf = (
  reports: number,
  read: () => Promise<unknown> = async () =>
    ok({
      reports: Array.from({ length: reports }, (_, i) => ({
        report_id: uuid(400 + i),
        name: `Line report ${i + 1}`,
        access: i === 0 ? "owner" : "viewer",
        owner: { person_id: uuid(31), name: "Sample Planner" },
        favorite: i === 1,
        tags: i === 0 ? ["weekly"] : [],
        opened_at: i < 3 ? "2026-12-21T08:00:00.000Z" : null,
        folder_ids: [],
      })),
      folders: [],
    }),
) => ({ read }) as never;

type Exporting = ReturnType<typeof exportStore>;
const exporting = (state: Record<string, unknown> = { kind: "idle" }) =>
  ({
    state: () => state,
    start: async () => {},
    share: async () => {},
    cancel: () => {},
    subscribe: () => () => {},
    version: () => 0,
    close: () => {},
  }) as unknown as Exporting;

/** Presses a button by its words, or by how they start. */
export function press(drawn: Drawn, label: string) {
  const whole = heard(drawn).find(
    (line) => line.startsWith(`[${label}`) && !line.endsWith("dimmed"),
  );
  const named = /^\[(.*)\]( chosen)?$/s.exec(whole ?? "")?.[1];
  if (named === undefined)
    throw new Error(`no button ${label} in:\n${heard(drawn).join("\n")}`);
  tap(drawn, named);
}
export interface Page {
  drawn: Drawn;
  props: Record<string, unknown>;
}
/** A press on what starts so, or anything else that happens. */
export type Step = string | ((page: Page) => void);
export type Show = (look?: Look) => Promise<string[]>;

/** What a page says, or what is over it once a sheet is up. */
export const says = ({ drawn, before }: Page & { before: string[][] }) => {
  const now = heard(drawn);
  const under = before.find(
    (page) =>
      page.length > 0 &&
      page.length < now.length &&
      page.every((line, at) => line === now[at]),
  );
  return under ? ["(over the page)", ...now.slice(under.length)] : now;
};

/** Draws a page, takes the steps and answers what it shows then. */
export async function walk(
  file: string,
  name: string,
  props: Record<string, unknown>,
  steps: readonly Step[],
  look: Look = {},
  extra: Record<string, unknown> = {},
): Promise<Page & { show: () => Promise<Drawn>; before: string[][] }> {
  const draw = at(file, name, look, extra);
  const show = async () => {
    draw(props);
    await settle();
    draw(props);
    await settle();
    return draw(props);
  };
  const page = { drawn: await show(), props, show, before: [] as string[][] };
  for (const step of steps) {
    page.before.push(heard(page.drawn));
    if (typeof step === "string") press(page.drawn, step);
    else step(page);
    page.drawn = await show();
  }
  return page;
}
export const goOffline: Step = ({ props }) => {
  props.online = false;
};
export const type =
  (label: string, words: string): Step =>
  ({ drawn }) =>
    typeIn(drawn, label, words);
/** Confirms what the phone asks in its own dialog. */
export const confirm: Step = () => alerts.pop()?.buttons.at(-1)?.onPress?.();
export { dialogs };

export interface Asked {
  live?: Live;
  past?: Past;
  compliance?: ComplianceStore | null;
  exporter?: Exporting;
  props?: Record<string, unknown>;
}
/** Reports as a person at the site opens it. */
export function overviewProps({
  live = async () => ok(backlog()),
  past = everyPast,
  compliance = pmSite(),
  exporter = exporting(),
  props = {},
}: Asked = {}) {
  const nothing = async () => ok([]);
  return {
    overview: overviewStore({
      api: { history: async (instants) => (await past(instants)) as never },
      saved: { get: () => null, set: () => {} },
      now: () => NOW,
      onLost: () => {},
    }),
    backlog: backlogStore({
      api: { read: live },
      now: () => NOW,
      onLost: () => {},
    }),
    compliance,
    views: {
      list: async () => ok([lineView]),
      save: never,
      remove: async () => ok(undefined),
    },
    pmViews: {
      list: async () => ok([crewView]),
      save: never,
      remove: async () => ok(undefined),
    },
    pins: {
      list: nothing,
      reportPins: nothing,
      add: async () => down,
      remove: async () => ok(undefined),
    },
    library: libraryOf(3),
    exporter,
    timeZone: ZONE,
    online: true,
    covered: false,
    openable: new Set(orders.slice(0, 11).map(({ id }) => id)),
    onOpenOrder: () => {},
    onOpenBacklog: () => {},
    onOpenCompliance: () => {},
    onOpenComplianceView: () => {},
    onHomeChanged: () => {},
    onOpenPm: () => {},
    onOpenReport: () => {},
    onLost: () => {},
    ...props,
  };
}
const overview =
  (asked: () => Asked = () => ({}), ...steps: Step[]): Show =>
  async (look) =>
    says(
      await walk(
        "reports/ReportsOverview.tsx",
        "ReportsOverview",
        overviewProps(asked()),
        steps,
        look,
      ),
    );
const plain = () => ({});
/** Opens the choices for the period, whatever it is now. */
export const choosesPeriod: Step = ({ drawn }) => {
  const label = heard(drawn).find((line) => line.startsWith("[Range: "));
  assert.ok(label, "the period can be changed");
  tap(drawn, label.slice(1, -1));
};
const change = h("HumText", {
  type: "body",
  children: "What changed, from its own part.",
});

/** The figures are there; the PMs behind them are not. */
const pmsDueWhen =
  (now: Net): Show =>
  (look) => {
    const net: Net = {};
    return overview(
      () => ({ compliance: pmSite(cycles, net) }),
      () => void Object.assign(net, now),
      "PMs due",
    )(look);
  };

export const overviewShows: Record<string, Show> = {
  Reports: overview(() => ({ props: { change } })),
  "Reports, still loading": overview(() => ({ live: never, past: never })),
  "Reports, Hum didn’t answer": overview(() => ({
    live: async () => down,
    past: async () => down,
    compliance: pmSite([], { down: true }),
  })),
  "Reports, earlier readings lost": overview(() => ({
    past: async () => down,
  })),
  "Reports, PM compliance lost": overview(() => ({
    compliance: pmSite([], { down: true }),
  })),
  "Reports, history starts late": overview(() => ({ past: shortPast })),
  "Reports, nothing open": overview(() => ({
    live: async () => ok(backlog([])),
    compliance: pmSite([]),
  })),
  "Reports, a few open and no targets": overview(() => ({
    live: async () =>
      ok(backlog(orders.slice(0, 3), { count: null, hours: null })),
  })),
  "Reports, no signal": overview(plain, goOffline),
  "Reports, no signal and nothing saved": overview(() => ({
    props: { online: false },
  })),
  "Reports, someone who can’t see PM compliance": overview(() => ({
    compliance: null,
    props: { onOpenPm: null },
  })),
  "Reports, no access": overview(() => ({
    live: async () => refused("not_found"),
  })),
  "Reports, twelve weeks": overview(plain, choosesPeriod, "Last 12 weeks"),
  "Reports, by labour hours": overview(plain, "Labour hours"),
  "Reports, priority": overview(plain, "All priorities"),
  "Reports, one priority": overview(plain, "All priorities", "P2"),
  "Reports, a view with nothing in it": overview(
    () => ({ live: async () => ok(backlog(orders.slice(1, 2))) }),
    "Views",
    "Line 3, urgent first",
  ),
  "Reports, sorting": overview(plain, "Sort"),
  "Reports, every record": overview(plain, "Show all"),
  "Reports, PMs due": overview(plain, "PMs due"),
  "Reports, PMs due with no signal": overview(plain, "PMs due", goOffline),
  "Reports, PMs due, none": overview(
    () => ({ compliance: pmSite([]) }),
    "PMs due",
  ),
  "Reports, PMs due, loading": pmsDueWhen({ held: never() }),
  "Reports, PMs due, not loaded": pmsDueWhen({ down: true }),
  "Reports, exporting": overview(plain, "Export CSV"),
  "Reports, a file on its way": overview(() => ({
    exporter: exporting({ kind: "running", step: "preparing" }),
  })),
  "Reports, a file ready": overview(() => ({
    exporter: exporting({ kind: "ready", name: "reports.csv", csv: "a" }),
  })),
  "Reports, a file that failed": overview(() => ({
    exporter: exporting({ kind: "failed" }),
  })),
  "Reports, a file no longer allowed": overview(() => ({
    exporter: exporting({ kind: "gone" }),
  })),
  "Edit report": overview(plain, "Edit report"),
  "Edit report, one hidden": overview(plain, "Edit report", ({ drawn }) =>
    tap(drawn, "Show Backlog trend"),
  ),
  Views: overview(plain, "Views"),
  "Views, one opened": overview(plain, "Views", "Line 3, urgent first"),
  "Views, a view’s menu": overview(
    plain,
    "Views",
    "Actions for Line 3, urgent first",
  ),
  "Views, nothing yet": overview(
    () => ({
      props: {
        views: { list: async () => ok([]) },
        pmViews: { list: async () => ok([]) },
        library: libraryOf(0),
      },
    }),
    "Views",
  ),
  "Views, not loaded": overview(
    () => ({
      props: {
        views: { list: async () => down },
        pmViews: { list: async () => down },
        pins: { list: async () => down, reportPins: async () => down },
        library: libraryOf(0, async () => down),
      },
    }),
    "Views",
  ),
  "Views, many reports": overview(
    () => ({ props: { library: libraryOf(12) } }),
    "Views",
  ),
  "Views, a report that isn’t there": overview(
    plain,
    "Views",
    type("Find a report", "compressor"),
  ),
};
