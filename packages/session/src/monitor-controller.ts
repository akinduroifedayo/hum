import type { BacklogFilters } from "./backlog-report.ts";
import {
  type MonitorData,
  type MonitorFollowing,
  type MonitorPin,
  type MonitorReading,
  type MonitorView,
  type MonitorWidget,
  mayFollowHome,
  monitorFollowing,
  monitorPinFollowsHome,
  monitorView,
  monitorWidgets,
} from "./monitor.ts";

export const MONITOR_REFRESH_MS = 60_000;
export const MONITOR_READ_MS = 15_000;
/** Two refreshes missed. */
export const MONITOR_STALE_MS = 150_000;
/** How long a value shows without the server confirming the reader's access. */
export const MONITOR_EXPIRES_MS = 15 * 60_000;

export type MonitorLoss = "session" | "access";
export type MonitorFailure = "no_connection" | "failed";

export type MonitorRefusal =
  | { kind: "failed"; reason: MonitorFailure }
  | { kind: "lost"; loss: MonitorLoss };

export type MonitorRead<T> =
  | { kind: "ok"; value: MonitorReading<T> }
  | MonitorRefusal;

/** One person's reads at one site. Another site or person needs a new monitor. */
export interface MonitorReads {
  widget<W extends MonitorWidget>(
    widget: W,
    filters: BacklogFilters,
    signal: AbortSignal,
  ): Promise<MonitorRead<MonitorData[W]>>;
  pin(id: string, signal: AbortSignal): Promise<MonitorRead<MonitorPin>>;
}

export interface MonitorSlot<T> {
  value: MonitorReading<T> | null;
  /** Why the last read failed; `value` is then an earlier answer. */
  failure: MonitorFailure | null;
  refreshing: boolean;
  stale: boolean;
  /** An earlier value is withheld: access has gone unconfirmed too long. */
  expired: boolean;
}

export interface MonitorState {
  lost: MonitorLoss | null;
  filters: BacklogFilters;
  widgets: { [W in MonitorWidget]: MonitorSlot<MonitorData[W]> };
  following: Record<MonitorWidget, MonitorFollowing>;
  /** In Home's order. */
  pins: { id: string; slot: MonitorSlot<MonitorPin> }[];
  view: MonitorView;
}

/** What a server or client error code means for a value already on screen. */
export function monitorRefusal(code: string): MonitorRefusal {
  switch (code) {
    case "signed_out":
    case "session_ended":
    case "guest_access_ended":
      return { kind: "lost", loss: "session" };
    case "not_found":
    case "role_refused":
    case "not_allowed":
      return { kind: "lost", loss: "access" };
    case "no_connection":
      return { kind: "failed", reason: "no_connection" };
    default:
      return { kind: "failed", reason: "failed" };
  }
}

type Read<T> = (signal: AbortSignal) => Promise<MonitorRead<T>>;

async function answerOf<T>(
  read: Read<T>,
  request: AbortController,
): Promise<MonitorRead<T>> {
  const stopped = new Promise<MonitorRead<T>>((resolve) => {
    request.signal.addEventListener("abort", () =>
      resolve({ kind: "failed", reason: "no_connection" }),
    );
  });
  const deadline = setTimeout(() => request.abort(), MONITOR_READ_MS);
  try {
    return await Promise.race([read(request.signal), stopped]);
  } catch {
    return { kind: "failed", reason: "failed" };
  } finally {
    clearTimeout(deadline);
  }
}

export function createMonitorSlot<T>({
  read,
  again = read,
  live,
  changed,
  lost,
  took,
}: {
  read: Read<T>;
  /** The read for `refresh(true)`, which a timer calls. */
  again?: Read<T> | undefined;
  live: () => boolean;
  changed: () => void;
  lost: (loss: MonitorLoss) => void;
  took?: (data: T) => void;
}) {
  let value: MonitorReading<T> | null = null;
  let confirmedAt = 0;
  let failure: MonitorFailure | null = null;
  let inFlight: AbortController | null = null;
  let queued = false;
  let asked = false;

  function standing(): "empty" | "fresh" | "stale" | "expired" {
    if (value === null) return "empty";
    const age = Date.now() - confirmedAt;
    if (age >= MONITOR_EXPIRES_MS) return "expired";
    return failure !== null || age >= MONITOR_STALE_MS ? "stale" : "fresh";
  }

  async function refresh(automatic = false): Promise<void> {
    if (!live()) return;
    if (!automatic) asked = true;
    if (inFlight) {
      queued = true;
      return;
    }
    const request = new AbortController();
    const askedAt = Date.now();
    inFlight = request;
    changed();
    if (inFlight !== request) return;
    const chosen = asked ? read : again;
    asked = false;
    const answer = await answerOf(chosen, request);
    if (inFlight !== request) return;
    inFlight = null;
    if (answer.kind === "lost") {
      queued = false;
      value = null;
      failure = "failed";
      lost(answer.loss);
    } else if (answer.kind === "failed") {
      failure = answer.reason;
    } else {
      value = answer.value;
      confirmedAt = askedAt;
      failure = null;
      took?.(answer.value.data);
    }
    changed();
    if (queued) {
      queued = false;
      await refresh(true);
    }
  }

  return {
    refresh,
    async reread(): Promise<void> {
      const request = inFlight;
      inFlight = null;
      queued = false;
      request?.abort();
      await refresh();
    },
    clear() {
      const request = inFlight;
      inFlight = null;
      queued = false;
      asked = false;
      value = null;
      failure = null;
      request?.abort();
    },
    standing,
    current(): MonitorSlot<T> {
      const now = standing();
      return {
        value: now === "expired" ? null : value,
        failure,
        refreshing: inFlight !== null,
        stale: now === "stale",
        expired: now === "expired",
      };
    },
  };
}

type Slot<T> = ReturnType<typeof createMonitorSlot<T>>;

/** Reads each widget and pin apart, so one failing leaves the others working. */
export function createMonitor({
  reads,
  again = reads,
  filters,
  follows = [],
  dataChanged,
}: {
  reads: MonitorReads;
  /** The reads no person asked for: the timer's, and after a change on this device. */
  again?: MonitorReads;
  filters: BacklogFilters;
  /** Widgets the person chose to follow Home filters. */
  follows?: readonly MonitorWidget[];
  /** Announces a change made on this device. */
  dataChanged?: (listener: () => void) => () => void;
}) {
  let home = filters;
  let lost: MonitorLoss | null = null;
  let closed = false;
  const chosen = new Set(follows);
  const listeners = new Set<() => void>();
  const pins = new Map<string, Slot<MonitorPin>>();
  const live = () => !closed && lost === null;

  const followingOf = (widget: MonitorWidget) =>
    monitorFollowing(widget, home, chosen.has(widget));

  const slotOf = <W extends MonitorWidget>(
    widget: W,
    took?: (data: MonitorData[W]) => void,
  ) =>
    createMonitorSlot<MonitorData[W]>({
      read: (signal) =>
        reads.widget(widget, followingOf(widget).filters, signal),
      again: (signal) =>
        again.widget(widget, followingOf(widget).filters, signal),
      live,
      changed,
      lost: end,
      took,
    });
  const slots: { [W in MonitorWidget]: Slot<MonitorData[W]> } = {
    assigned_work: slotOf("assigned_work"),
    maintenance: slotOf("maintenance"),
    low_stock: slotOf("low_stock"),
    recent_activity: slotOf("recent_activity"),
    backlog: slotOf("backlog"),
    pins: slotOf("pins", (listed) => keepPins(listed.map((pin) => pin.id))),
    crew: slotOf("crew"),
  };
  const everySlot = () => [...Object.values(slots), ...pins.values()];
  const standings = () =>
    everySlot()
      .map((slot) => slot.standing())
      .join();
  let shown = standings();
  let state = snapshot();

  function show() {
    shown = standings();
    state = snapshot();
  }

  function distinguishRemovedPinFromLostSite() {
    void slots.pins.refresh();
  }

  function keepPins(ids: string[]) {
    for (const [id, slot] of pins)
      if (!ids.includes(id)) {
        slot.clear();
        pins.delete(id);
      }
    const added = ids.filter((id) => !pins.has(id));
    for (const id of added)
      pins.set(
        id,
        createMonitorSlot<MonitorPin>({
          read: (signal) => reads.pin(id, signal),
          again: (signal) => again.pin(id, signal),
          live,
          changed,
          lost: (loss) =>
            loss === "session"
              ? end(loss)
              : distinguishRemovedPinFromLostSite(),
        }),
      );
    for (const id of added) void pins.get(id)?.refresh();
  }

  function snapshot(): MonitorState {
    const widgets = {
      assigned_work: slots.assigned_work.current(),
      maintenance: slots.maintenance.current(),
      low_stock: slots.low_stock.current(),
      recent_activity: slots.recent_activity.current(),
      backlog: slots.backlog.current(),
      pins: slots.pins.current(),
      crew: slots.crew.current(),
    };
    return {
      lost,
      filters: home,
      widgets,
      following: Object.fromEntries(
        monitorWidgets.map((widget) => [widget, followingOf(widget)]),
      ) as Record<MonitorWidget, MonitorFollowing>,
      pins: (widgets.pins.value?.data ?? []).flatMap(({ id }) => {
        const slot = pins.get(id)?.current();
        return slot ? [{ id, slot }] : [];
      }),
      view: monitorView(widgets.backlog.value?.data ?? null),
    };
  }

  function changed() {
    if (closed) return;
    show();
    for (const listener of listeners) listener();
  }

  async function refresh(automatic = false): Promise<void> {
    await Promise.all(everySlot().map((slot) => slot.refresh(automatic)));
  }

  const timer = setInterval(() => void refresh(true), MONITOR_REFRESH_MS);
  const unsubscribe = dataChanged?.(() => void refresh(true));

  function stop() {
    clearInterval(timer);
    unsubscribe?.();
    for (const slot of everySlot()) slot.clear();
    pins.clear();
  }

  function end(loss: MonitorLoss) {
    if (!live()) return;
    lost = loss;
    stop();
    changed();
  }

  /** Reads again only the widgets whose own filters differ after `change`. */
  function refilter(change: () => void) {
    if (!live()) return;
    const used = (widget: MonitorWidget) =>
      JSON.stringify(followingOf(widget).filters);
    const before = monitorWidgets.map(used);
    change();
    const moved = monitorWidgets.filter(
      (widget, i) => used(widget) !== before[i],
    );
    for (const widget of moved) slots[widget].clear();
    changed();
    for (const widget of moved) void slots[widget].refresh();
  }

  function rereadFollowingPins() {
    for (const slot of pins.values()) {
      const known = slot.current().value?.data;
      if (known && !monitorPinFollowsHome(known)) continue;
      slot.clear();
      void slot.refresh();
    }
  }

  void refresh();

  return {
    /** The same object until what it shows changes. Ages are checked on each call, as timers stop while a device sleeps. */
    current(): MonitorState {
      if (live() && standings() !== shown) show();
      return state;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Reads everything again, as when a person asks or the screen wakes. `refresh(true)` is for when no person did. */
    refresh,
    async retry(widget: MonitorWidget): Promise<void> {
      await slots[widget].refresh();
    },
    /** Reads it again after a write, and drops an answer asked for before. */
    async reread(widget: MonitorWidget): Promise<void> {
      await slots[widget].reread();
    },
    async retryPin(id: string): Promise<void> {
      await pins.get(id)?.refresh();
    },
    /** Call it once Home's filters are saved: the server reads pins with those. */
    setFilters(next: BacklogFilters) {
      refilter(() => {
        home = next;
      });
      rereadFollowingPins();
    },
    /** False when none of the Home filters fit the widget. */
    follow(widget: MonitorWidget, follow: boolean): boolean {
      if (follow && !mayFollowHome(widget)) return false;
      refilter(() => {
        if (follow) chosen.add(widget);
        else chosen.delete(widget);
      });
      return true;
    },
    close() {
      if (closed) return;
      closed = true;
      stop();
      show();
      listeners.clear();
    },
  };
}

export type Monitor = ReturnType<typeof createMonitor>;
