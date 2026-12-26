import type {
  FirstWeek,
  FirstWeekCounts,
  FirstWeekDone,
  FirstWeekStep,
} from "@hum/session";
import type { FirstWeekApi } from "../src/first-week/api.ts";
import { type FirstWeekFile, firstWeekShelf } from "../src/first-week/saved.ts";
import { firstWeekStore } from "../src/first-week/store.ts";

// Invented lists in #1493's typed contract, and a Hum that keeps one.

export const SITE = "10000000-0000-4000-8000-000000000001";
export const OTHER_SITE = "10000000-0000-4000-8000-000000000002";
export const SERVER = "https://hum.example.test";
export const TZ = "America/Chicago";

export const by = (
  at: string,
  by_name: string | null = "Sam Kim",
  record: string | null = null,
): FirstWeekDone => ({ at, by_name, record });

const COUNTS: FirstWeekCounts = {
  data: { assets: 412, parts: 1304, imports: 0 },
  labels: { assets: 412, labelled: 0 },
  people: { others: 0, invited: 0, joined: 0 },
  pms: { pms: 12, on: 0, imported_off: 12 },
  close: { work_orders: 9, complete: 3, closed: 0 },
  report: { closed_this_week: 0 },
};

type Changes = {
  [S in FirstWeekStep]?:
    | "unknown"
    | {
        done?: FirstWeekDone;
        skipped?: boolean;
        counts?: Partial<FirstWeekCounts[S]>;
      };
};

export function week(
  changes: Changes = {},
  list: Partial<Omit<FirstWeek, "steps">> = {},
): FirstWeek {
  const steps = (Object.keys(COUNTS) as FirstWeekStep[]).map((step) => {
    const change = changes[step];
    if (change === "unknown") return { step, known: false };
    return {
      step,
      known: true,
      done: change?.done ?? null,
      skipped: change?.skipped ?? false,
      counts: { ...COUNTS[step], ...change?.counts },
    };
  });
  return {
    site_id: SITE,
    hidden: false,
    completion_seen: false,
    steps: steps as unknown as FirstWeek["steps"],
    ...list,
  };
}

const when = "2026-12-21T15:00:00.000Z";
export const allDone: Changes = {
  data: { done: by(when) },
  labels: { done: by(when), counts: { labelled: 60 } },
  people: { done: by(when), counts: { others: 14, invited: 14, joined: 9 } },
  pms: { done: by(when), counts: { on: 12 } },
  close: { done: by("2026-12-30T18:00:00.000Z", "Sam Kim", "WO-1041") },
  report: { done: by(when, "Ana Ruiz", "Work closed by week") },
};

/** The phone's files, which outlive the app and a sign-in. */
export function phone() {
  const files = new Map<string, Map<string, string>>();
  const open = (name: string): FirstWeekFile => {
    const data = files.get(name) ?? new Map<string, string>();
    files.set(name, data);
    return {
      get: (key) => data.get(key) ?? null,
      set: (key, value) => void data.set(key, value),
    };
  };
  return { files, shelf: firstWeekShelf(open) };
}

export const settle = async () => {
  for (let at = 0; at < 12; at++)
    await new Promise((resolve) => setImmediate(resolve));
};

/** One Hum, which keeps the list and what each phone asked of it. */
export function hum(list: FirstWeek | null = week()) {
  const held = {
    list,
    calls: [] as string[],
    reads: () => held.calls.filter((call) => call === "read").length,
    fail: {} as Partial<
      Record<"read" | "write", "lost-reply" | "no-connection" | string>
    >,
    refuseReport: false,
    /** Holds writes until it is called. */
    gate: null as Promise<void> | null,
    readGate: null as Promise<void> | null,
  };
  const saved = async (call: string, change: () => string | undefined) => {
    held.calls.push(call);
    if (held.gate) await held.gate;
    const fail = held.fail.write;
    if (fail === "no-connection") return { kind: "unreachable" as const };
    if (fail && fail !== "lost-reply")
      return { kind: "refused" as const, error: { error: fail } };
    const error = held.list ? change() : "not_found";
    if (fail === "lost-reply") return { kind: "unreachable" as const };
    return error
      ? { kind: "refused" as const, error: { error } }
      : { kind: "ok" as const, value: undefined };
  };
  const set = (change: Partial<FirstWeek>) => {
    if (held.list) held.list = { ...held.list, ...change };
    return undefined;
  };
  const api: FirstWeekApi = {
    read: async () => {
      held.calls.push("read");
      if (held.readGate) await held.readGate;
      const fail = held.fail.read;
      if (fail === "no-connection") return { kind: "unreachable" };
      if (fail) return { kind: "refused", error: { error: fail } };
      return held.list
        ? { kind: "ok", value: structuredClone(held.list) }
        : { kind: "refused", error: { error: "not_found" } };
    },
    skip: (step, skipped) =>
      saved(`${skipped ? "skip" : "put back"} ${step}`, () =>
        set({
          steps: held.list?.steps.map((each) =>
            each.step === step && each.known && !each.done
              ? { ...each, skipped }
              : each,
          ) as unknown as FirstWeek["steps"],
        }),
      ),
    hide: (hidden) => saved(hidden ? "hide" : "show", () => set({ hidden })),
    completionSeen: () =>
      saved("completion seen", () =>
        held.list?.steps.every((each) => each.known && each.done)
          ? set({ completion_seen: true })
          : "not_finished",
      ),
    reportOpened: (site, report) =>
      saved(`report ${site === SITE ? "here" : "elsewhere"} ${report}`, () =>
        held.refuseReport ? "not_found" : undefined,
      ),
  };
  return Object.assign(held, {
    api,
    writes: () => held.calls.filter((call) => call !== "read"),
  });
}

/** The app open on a phone: a restart opens another over the same files. */
export function open(
  server: ReturnType<typeof hum>,
  {
    files = phone(),
    person = "p-ana",
    at = SERVER,
    install = "install-1",
    online = true,
  }: {
    files?: ReturnType<typeof phone>;
    person?: string;
    at?: string;
    install?: string | null;
    online?: boolean;
  } = {},
) {
  const world = {
    install,
    now: Date.parse("2026-12-30T13:50:00.000Z"),
    lost: [] as string[],
  };
  const store = firstWeekStore({
    api: server.api,
    saved: files.shelf.open(at, person),
    install: () => world.install,
    now: () => world.now,
    onLost: (error) => world.lost.push(error),
  });
  store.setOnline(online);
  return Object.assign(world, {
    store,
    files,
    sync: async () => {
      store.setOnline(true);
      store.synced();
      await settle();
    },
    /** A sync that brought rows of these tables. */
    bring: async (tables: string[], site = SITE) => {
      store.pulled([{ site, tables }]);
      store.synced();
      await settle();
    },
    /** The app comes back from the background. */
    back: async () => {
      store.refresh();
      await settle();
    },
  });
}
