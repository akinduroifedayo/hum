import type {
  FirstWeek,
  FirstWeekCounts,
  FirstWeekDone,
  FirstWeekStep,
  FirstWeekSuggestion,
} from "@hum/session";
import type { FirstWeekApi } from "../src/first-week/api.ts";
import { type FirstWeekFile, firstWeekShelf } from "../src/first-week/saved.ts";
import { firstWeekStore } from "../src/first-week/store.ts";

// Invented lists in #1493's typed contract, and a Hum that keeps one.

export const SITE = "10000000-0000-4000-8000-000000000001";
export const OTHER_SITE = "10000000-0000-4000-8000-000000000002";
/** Two Hums' own marks. */
export const INSTALL = "a".repeat(64);
export const OTHER_INSTALL = "b".repeat(64);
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
  people: { others: 0, imported: 0, invited: 0, joined: 0 },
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
    install: INSTALL,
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
  people: {
    done: by(when),
    counts: { others: 14, imported: 0, invited: 14, joined: 9 },
  },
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

type Suggested = Awaited<ReturnType<FirstWeekApi["suggest"]>>;

/** Records' ids, as Hum makes them. */
const recordId = (code: string) =>
  `20000000-0000-4000-8000-${Buffer.from(code.padEnd(6).slice(-6)).toString("hex")}`;
export const sourcesOf = (kind: "asset" | "pm", codes: string[]) =>
  codes.map((code) => ({ kind, id: recordId(code), code }));

/** What Hum's AI says of `week()`'s PMs. */
export const suggestion = (
  change: Partial<FirstWeekSuggestion> = {},
): FirstWeekSuggestion => ({
  site_id: SITE,
  step: "pms",
  fact: "imported_pms_off",
  total: 12,
  critical: 3,
  critical_assets: 3,
  assets: [
    { id: recordId("BP-1"), code: "BP-1", name: "Boiler" },
    { id: recordId("K-2"), code: "K-2", name: "Compressor" },
    { id: recordId("CH-1"), code: "CH-1", name: "Chiller" },
  ],
  sources: sourcesOf("pm", ["PM-0107", "PM-0112", "PM-0118"]),
  written_at: "2026-12-30T13:58:00.000Z",
  ...change,
});

/** One Hum, which keeps the list and what each phone asked of it. */
export function hum(list: FirstWeek | null = week()) {
  const held = {
    list,
    calls: [] as string[],
    /** The mark each write came with. */
    marks: [] as string[],
    reads: () => held.calls.filter((call) => call === "read").length,
    /** By "read", "write" for them all, or one write's own name. */
    fail: {} as Record<string, "lost-reply" | "no-connection" | string>,
    /** Holds writes until it is called. */
    gate: null as Promise<void> | null,
    readGate: null as Promise<void> | null,
    /** Every ask for the AI's suggestion. `answer` settles a held one. */
    asks: [] as {
      signal: AbortSignal | undefined;
      /** No person had just opened the list. */
      automatic: boolean;
      answer: (reply: Suggested) => Promise<void>;
    }[],
    /** What AI settings say, each time the phone reads them. */
    ai: (): ReturnType<FirstWeekApi["ai"]> =>
      Promise.resolve({ kind: "unreachable" }),
    aiReads: 0,
    /** Asks wait for `answer`. Otherwise there is nothing to say. */
    holdAsks: false,
  };
  const saved = async (
    install: string,
    call: string,
    change: () => string | undefined,
  ) => {
    held.calls.push(call);
    held.marks.push(install);
    if (held.gate) await held.gate;
    const fail = held.fail[call] ?? held.fail.write;
    if (fail === "no-connection") return { kind: "unreachable" as const };
    if (fail && fail !== "lost-reply")
      return { kind: "refused" as const, error: { error: fail } };
    const error = !held.list
      ? "not_found"
      : held.list.install !== install
        ? "install_changed"
        : change();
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
    skip: (install, step, skipped) =>
      saved(install, `${skipped ? "skip" : "put back"} ${step}`, () =>
        set({
          steps: held.list?.steps.map((each) =>
            each.step === step && each.known && !each.done
              ? { ...each, skipped }
              : each,
          ) as unknown as FirstWeek["steps"],
        }),
      ),
    hide: (install, hidden) =>
      saved(install, hidden ? "hide" : "show", () => set({ hidden })),
    completionSeen: (install) =>
      saved(install, "completion seen", () =>
        held.list?.steps.every((each) => each.known && each.done)
          ? set({ completion_seen: true })
          : "not_finished",
      ),
    reportOpened: (install, site, report) =>
      saved(
        install,
        `report ${site === SITE ? "here" : "elsewhere"} ${report}`,
        () => undefined,
      ),
    suggest: (signal, automatic = false) =>
      new Promise((resolve) => {
        held.asks.push({
          signal,
          automatic,
          answer: async (reply) => {
            resolve(reply);
            await settle();
          },
        });
        if (!held.holdAsks) resolve({ kind: "ok", value: null });
      }),
    ai: () => {
      held.aiReads++;
      return held.ai();
    },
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
    online = true,
  }: {
    files?: ReturnType<typeof phone>;
    person?: string;
    at?: string;
    online?: boolean;
  } = {},
) {
  const world = {
    now: Date.parse("2026-12-30T13:50:00.000Z"),
    lost: [] as string[],
  };
  const store = firstWeekStore({
    api: server.api,
    saved: files.shelf.open(at, person),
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
      store.returned();
      await settle();
    },
  });
}
