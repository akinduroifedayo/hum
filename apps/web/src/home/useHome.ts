import {
  type BacklogChange,
  type BacklogChangeAnswer,
  type BacklogFilters,
  backlogFilterFields,
  createMonitor,
  type FirstWeekStep,
  type HomeDefaultCard,
  type HomeFilterChanges,
  type HomeFilters,
  type HomeLayoutNames,
  type HomeStartAnswer,
  type HomeView,
  type Monitor,
  type MonitorWidget,
  monitorRefusal,
  monitorWidgets,
  openHome,
  openHomeLayout,
  openingBacklogView,
  type ShortageView,
  type ShortageVisit,
  shortageReturnRow,
} from "@hum/session";
import type { SiteMeasure } from "@hum/session/site-performance";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { automaticFetch, writeSignal } from "../api-call.ts";
import { type BacklogRange, createBacklogApi } from "../backlog-api.ts";
import { createHomeDefaultsApi } from "../home-defaults-api.ts";
import { createHomeLayoutApi } from "../home-layout-api.ts";
import { createHomeWidgetsApi } from "../home-widgets-api.ts";
import { createMonitorApi } from "../monitor-api.ts";
import { createHomeAccess } from "./home-access.ts";
import { createHomeEditor, type HomeEditor } from "./home-editor.ts";
import { createInsightRead, type OpenInsight } from "./home-insight.ts";
import { createHomeRead } from "./home-read.ts";
import type { WidgetLeft } from "./home-widget-author.ts";

/** What Home remembers while the person is on another page. Keep one per person and site. */
export interface HomeVisit {
  view: HomeView | null;
  job: string | null;
  day: string | undefined;
  request: { filter: "all" | "unread"; selected: string | null };
  /** Widgets the person set to follow Home's filters. */
  follows: readonly MonitorWidget[];
  /** The site measure left open, and whose Home it was open on. */
  breakdown: { scope: string; measure: SiteMeasure } | null;
  offset: number;
  /** The stock, kit or delivery row the person left from. */
  stock: ShortageVisit | null;
  /** The dates of the Insight whose work orders were open. */
  insight: BacklogRange | null;
  /** The step of the first week the person left for. */
  firstWeek: { step: FirstWeekStep; entry: string | null } | null;
  /** The last time they asked for that list and got focus on it. */
  firstWeekAsked: number;
  /** Unsaved widget settings, for a role change that restarts Home under them. */
  widget: WidgetLeft | null;
}

export const createHomeVisit = (): HomeVisit => ({
  view: null,
  job: null,
  day: undefined,
  request: { filter: "all", selected: null },
  follows: [],
  breakdown: null,
  offset: 0,
  stock: null,
  insight: null,
  firstWeek: null,
  firstWeekAsked: 0,
  widget: null,
});

/** Where to land among the shortages, once: the row left, or the nearest still there. */
export function takeShortageReturn(
  visit: Pick<HomeVisit, "stock">,
  view: ShortageView,
): { row: string | null; offset: number } | null {
  const left = visit.stock;
  visit.stock = null;
  return (
    left && { row: shortageReturnRow(left, view), offset: left.place.offset }
  );
}

/** One visit for each person and site, kept until the page is loaded again. */
export function createHomeVisits() {
  const kept = new Map<string, HomeVisit>();
  return (personId: string, siteId: string): HomeVisit => {
    const key = `${personId}:${siteId}`;
    const visit = kept.get(key) ?? createHomeVisit();
    kept.set(key, visit);
    return visit;
  };
}

interface Closable {
  close(): void;
}

/** Makes a controller when the component mounts and closes it when it leaves. */
export function useController<C extends Closable>(make: () => C): C | null {
  const first = useRef(make);
  const [made, setMade] = useState<C | null>(null);
  useEffect(() => {
    const next = first.current();
    setMade(next);
    return () => next.close();
  }, []);
  return made;
}

const never = () => () => {};

export function useStore<S>(
  store: { subscribe: (listener: () => void) => () => void } | null,
  read: () => S,
): S {
  return useSyncExternalStore(store?.subscribe ?? never, read);
}

/** Moves on once a minute, for ages and running timers. */
export function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Confirms the person's roles as Home opens and on each of its minutes. */
export function useHomeAccess(confirm: () => Promise<boolean>, now: Date) {
  const [refused, setRefused] = useState(false);
  const latest = useRef(confirm);
  latest.current = confirm;
  const [access] = useState(() =>
    createHomeAccess({
      confirm: () => latest.current(),
      refuse: setRefused,
    }),
  );
  useEffect(() => {
    void now;
    access.refreshed();
  }, [access, now]);
  return { access, refused };
}

export type HomeShown =
  | { kind: "own"; view: HomeView }
  | { kind: "default"; id: string }
  | { kind: "choose" };

interface Opened {
  start: HomeStartAnswer;
  names: HomeLayoutNames;
}

const shownOf = ({ start, names }: Opened, left: HomeView | null) => {
  const opening = openHome(start.start, names, left, "web");
  switch (opening.kind) {
    case "own":
      return { kind: "own", view: opening.view } as const;
    case "default":
      return { kind: "default", id: opening.default.id } as const;
    case "choose":
      return { kind: "choose" } as const;
    case "role":
      return { kind: "own", view: openHomeLayout(null) } as const;
  }
};

/** Whether a change to the site's layouts moves the person: theirs was withdrawn, or a tie may be settled. */
export const reopensHome = (
  shown: HomeShown | null,
  withdrawn: string | null,
): boolean =>
  shown?.kind === "choose" ||
  (shown?.kind === "default" && shown.id === withdrawn);

/** Which layout Home shows, and the ones the person can switch to. */
export function useHomeLayouts(siteId: string, visit: HomeVisit) {
  const api = useMemo(
    () => ({
      defaults: createHomeDefaultsApi(),
      layouts: createHomeLayoutApi(),
    }),
    [],
  );
  const [opened, setOpened] = useState<Opened | null>(null);
  const [shown, setShown] = useState<HomeShown | null>(null);
  const [failed, setFailed] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const show = useCallback(
    (next: HomeShown) => {
      visit.view = next.kind === "own" ? next.view : null;
      setShown(next);
    },
    [visit],
  );

  const load = useCallback(async () => {
    setFailed(false);
    const [start, names] = await Promise.all([
      api.defaults.start(siteId),
      api.layouts.names(siteId),
    ]);
    if (!live.current) return;
    if (!start.ok || !names.ok) {
      setFailed(true);
      return;
    }
    const next = { start: start.value, names: names.value };
    setOpened(next);
    show(shownOf(next, visit.view));
  }, [api, siteId, show, visit]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Reads names and defaults again without moving the person off this layout. */
  const reread = useCallback(async () => {
    const [start, names] = await Promise.all([
      api.defaults.start(siteId),
      api.layouts.names(siteId),
    ]);
    if (live.current && start.ok && names.ok)
      setOpened({ start: start.value, names: names.value });
  }, [api, siteId]);

  const publishedChanged = useCallback(
    (withdrawn: string | null) =>
      reopensHome(shown, withdrawn) ? load() : reread(),
    [load, reread, shown],
  );

  /** Opens a published layout now and each time from here on. */
  const pickDefault = useCallback(
    async ({ id, revision }: HomeDefaultCard): Promise<boolean> => {
      const res = await api.defaults.choose(siteId, {
        kind: "default",
        id,
        revision,
      });
      await reread();
      if (res.ok && live.current) show({ kind: "default", id });
      return res.ok;
    },
    [api, reread, show, siteId],
  );

  /** True once what is on show is what Home opens with. */
  const openFirst = useCallback(async (): Promise<boolean> => {
    if (!opened || !shown || shown.kind === "choose") return false;
    if (shown.kind === "default") {
      const card = opened.start.defaults.find(({ id }) => id === shown.id);
      return card ? pickDefault(card) : false;
    }
    const started = await api.layouts.start(siteId, shown.view.layout_id);
    if (!started.ok) return false;
    const chosen = await api.defaults.choose(siteId, { kind: "own" });
    await reread();
    return chosen.ok;
  }, [api, opened, pickDefault, reread, shown, siteId]);

  /** Renames `layout`, or makes a new one when there is none. Answers with why it couldn't. */
  const nameLayout = useCallback(
    async (
      name: string,
      layout?: { id: string; revision: number },
    ): Promise<string | null> => {
      const id = layout?.id ?? crypto.randomUUID();
      const res = await api.layouts.saveName(siteId, id, {
        revision: layout?.revision ?? 0,
        name,
      });
      if (!res.ok) return res.error.error;
      await reread();
      if (live.current && !layout)
        show({ kind: "own", view: openHomeLayout(id) });
      return null;
    },
    [api, reread, show, siteId],
  );

  const removeLayout = useCallback(
    async (id: string): Promise<boolean> => {
      const res = await api.layouts.removeName(siteId, id);
      if (!res.ok) return false;
      await reread();
      if (live.current) show({ kind: "own", view: openHomeLayout(null) });
      return true;
    },
    [api, reread, show, siteId],
  );

  return {
    opened,
    shown,
    failed,
    load,
    show,
    openFirst,
    pickDefault,
    publishedChanged,
    nameLayout,
    removeLayout,
  };
}

export type HomeLayouts = ReturnType<typeof useHomeLayouts>;

/** Home's widgets. While `quiet`, writes made here don't read them all again. */
export function useHomeMonitor(
  siteId: string,
  visit: HomeVisit,
  quiet: { readonly current: boolean },
): Monitor | null {
  const [monitor, setMonitor] = useState<Monitor | null>(null);
  useEffect(() => {
    const next = createMonitor({
      reads: createMonitorApi(siteId),
      again: createMonitorApi(siteId, automaticFetch),
      filters: openingBacklogView.filters,
      follows: visit.follows,
      dataChanged: (listener) =>
        writeSignal.subscribe(() => {
          if (!quiet.current) listener();
        }),
    });
    setMonitor(next);
    return () => {
      const { following } = next.current();
      visit.follows = monitorWidgets.filter(
        (widget) => following[widget].follows,
      );
      next.close();
    };
  }, [siteId, visit, quiet]);
  return monitor;
}

/** The Insight whose jobs are open, read again on its own dates while it is. */
export function useOpenInsight(
  siteId: string,
  visit: Pick<HomeVisit, "insight">,
) {
  const [open, setOpen] = useState<OpenInsight | null>(
    () => visit.insight && { dates: visit.insight, seen: null },
  );
  const [reading, setReading] = useState<{
    dates: BacklogRange;
    store: ReturnType<typeof createHomeRead<BacklogChangeAnswer>>;
  } | null>(null);
  const dates = open?.dates ?? null;
  useEffect(() => {
    if (!dates) return;
    const store = createHomeRead({
      read: createInsightRead(siteId, dates),
      again: createInsightRead(siteId, dates, createBacklogApi(automaticFetch)),
      dataChanged: writeSignal.subscribe,
    });
    setReading({ dates, store });
    return () => store.close();
  }, [siteId, dates]);
  const store = reading && reading.dates === dates ? reading.store : null;
  const slot = useStore(store, () => (store ? store.current() : undefined));
  const show = useCallback(
    (seen: BacklogChange | null) => {
      const next = seen && { from: seen.before.as_of, to: seen.after.as_of };
      visit.insight = next;
      setOpen(next && { dates: next, seen });
    },
    [visit],
  );
  return { open, slot, show, refresh: () => void store?.refresh() };
}

export function useHomeEditor(
  siteId: string,
  layoutId: string | null,
): HomeEditor | null {
  const [editor, setEditor] = useState<HomeEditor | null>(null);
  useEffect(() => {
    const next = createHomeEditor({
      api: createHomeLayoutApi(),
      site: siteId,
      layoutId,
    });
    setEditor(next);
    void next.load();
    return () => next.close();
  }, [siteId, layoutId]);
  return editor;
}

/** Home's filters in the shape the monitor reads with; any it can't use stays out. */
export const monitorFilters = (home: HomeFilters): BacklogFilters => ({
  ...openingBacklogView.filters,
  ...Object.fromEntries(
    backlogFilterFields.map((field) => [field, home[field] ?? null]),
  ),
});

export function useHomeFilters(
  siteId: string,
  changed: (filters: BacklogFilters) => void,
) {
  const api = useMemo(() => createHomeWidgetsApi(), []);
  const [filters, setFilters] = useState<HomeFilters>({});
  const [known, setKnown] = useState(false);
  const [failed, setFailed] = useState(false);
  const tell = useRef(changed);
  tell.current = changed;
  useEffect(() => {
    let live = true;
    void api.filters(siteId).then((res) => {
      if (!live) return;
      if (!res.ok) {
        setFailed(monitorRefusal(res.error.error).kind === "failed");
        return;
      }
      setFilters(res.value);
      setKnown(true);
      tell.current(monitorFilters(res.value));
    });
    return () => {
      live = false;
    };
  }, [api, siteId]);
  const save = useCallback(
    async (changes: HomeFilterChanges) => {
      const res = await api.setFilters(siteId, changes);
      setFailed(!res.ok);
      if (!res.ok) return;
      setFilters(res.value);
      setKnown(true);
      tell.current(monitorFilters(res.value));
    },
    [api, siteId],
  );
  return { filters, known, failed, save };
}
