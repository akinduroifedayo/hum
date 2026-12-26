import {
  createMonitorSlot,
  MONITOR_REFRESH_MS,
  type MonitorLoss,
  type MonitorRead,
  type MonitorSlot,
} from "./monitor-controller.ts";
import { mayHere, type Session } from "./sample-session.ts";
import {
  type ShortageBoard,
  type ShortageView,
  shortageRowKeys,
  shortageView,
} from "./shortages.ts";

export interface ShortageAccess {
  person_id: string;
  session: Session;
  /** The existing screens, which make their own checks and scan once open. */
  openPickList?: ((workOrderId: string) => void) | undefined;
  openReceipt?: ((orderId: string, allocated: boolean) => void) | undefined;
}

export type ShortageTarget =
  | { kind: "pick_list"; work_order_id: string }
  | { kind: "receipt"; order_id: string };

export interface ShortagePlace {
  /** The focused row, by `shortageRowKeys`. */
  row: string | null;
  expanded: readonly string[];
  offset: number;
}

export interface ShortageVisit {
  place: ShortagePlace;
  /** The rows shown when the person left. */
  rows: readonly string[];
}

export interface ShortageState
  extends Omit<MonitorSlot<ShortageBoard>, "value"> {
  lost: MonitorLoss | null;
  /** When the server read what `view` shows. */
  as_of: string | null;
  /** Null while unread or withheld, which isn't empty. */
  view: ShortageView | null;
}

const WITHHELD: ShortageState = {
  lost: "access",
  as_of: null,
  view: null,
  failure: null,
  refreshing: false,
  stale: false,
  expired: false,
};

export const mayReadShortages = (session: Session): boolean =>
  !session.guest && mayHere(session, "kitPartReservations");

/** The row to focus on return: the same one, else the nearest still shown. */
export function shortageReturnRow(
  { place, rows }: ShortageVisit,
  view: ShortageView,
): string | null {
  const shown = new Set(shortageRowKeys(view));
  if (place.row === null) return null;
  if (shown.has(place.row)) return place.row;
  const at = rows.indexOf(place.row);
  if (at < 0) return null;
  const nearest = [...rows.slice(at + 1), ...rows.slice(0, at).reverse()];
  return nearest.find((row) => shown.has(row)) ?? null;
}

function openerOf(
  access: ShortageAccess,
  view: ShortageView,
  target: ShortageTarget,
): (() => void) | null {
  if (target.kind === "pick_list") {
    const id = target.work_order_id;
    const { openPickList } = access;
    const listed =
      view.kits.some((kit) => kit.work_order_id === id) ||
      [...view.stockouts, ...view.low_stock, ...view.job_short].some((row) =>
        row.jobs.some((job) => job.id === id),
      );
    return listed && openPickList ? () => openPickList(id) : null;
  }
  const order = view.orders?.find(({ id }) => id === target.order_id);
  const { openReceipt, session } = access;
  return order && openReceipt && mayHere(session, "recordPurchaseReceipt")
    ? () => openReceipt(order.id, order.kind === "allocation")
    : null;
}

/** One person's board at one site. Another person or site needs a new one. */
export function createShortageBoard({
  read,
  again,
  access,
  dataChanged,
}: {
  read: (signal: AbortSignal) => Promise<MonitorRead<ShortageBoard>>;
  /** The read no person asked for; `read` without one. */
  again?: (signal: AbortSignal) => Promise<MonitorRead<ShortageBoard>>;
  /** Answers with current rights, so each look and press is checked again. */
  access: () => ShortageAccess;
  /** Announces a change made on this device. */
  dataChanged?: (listener: () => void) => () => void;
}) {
  const visitorOf = ({ person_id, session }: ShortageAccess) =>
    JSON.stringify([person_id, session.currentSiteCode]);
  const visitor = visitorOf(access());
  const listeners = new Set<() => void>();
  let lost: MonitorLoss | null = null;
  let closed = false;
  let visit: ShortageVisit | null = null;
  const slot = createMonitorSlot<ShortageBoard>({
    read,
    again,
    live: () => permitted() !== null,
    changed,
    lost: end,
  });
  let standing = slot.standing();
  let state = snapshot();

  function snapshot(): ShortageState {
    const { value, ...rest } = slot.current();
    return {
      ...rest,
      lost,
      as_of: value?.as_of ?? null,
      view: value && shortageView(value.data),
    };
  }

  function show() {
    standing = slot.standing();
    state = snapshot();
  }

  function changed() {
    if (closed) return;
    show();
    for (const listener of listeners) listener();
  }

  function current(): ShortageState {
    if (lost === null && !permitted()) return WITHHELD;
    if (slot.standing() !== standing) show();
    return state;
  }

  /** The person's current access while the board is still theirs, else null. */
  function permitted(): ShortageAccess | null {
    if (closed || lost !== null) return null;
    const now = access();
    return visitorOf(now) === visitor && mayReadShortages(now.session)
      ? now
      : null;
  }

  async function refresh(automatic = false): Promise<void> {
    if (permitted()) await slot.refresh(automatic);
    else end("access");
  }

  const timer = setInterval(() => void refresh(true), MONITOR_REFRESH_MS);
  const unsubscribe = dataChanged?.(() => void refresh(true));

  function stop() {
    clearInterval(timer);
    unsubscribe?.();
    slot.clear();
    visit = null;
  }

  function end(loss: MonitorLoss) {
    if (closed || lost !== null) return;
    lost = loss;
    stop();
    changed();
  }

  const opener = (target: ShortageTarget) => {
    const now = permitted();
    const { view } = current();
    return now && view ? openerOf(now, view, target) : null;
  };

  void refresh();

  return {
    /** The same object until what it shows changes. Ages are checked on each call, as timers stop while a device sleeps. */
    current,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh,
    /** Whether to offer the action at all. */
    canOpen: (target: ShortageTarget): boolean => opener(target) !== null,
    /** False, opening nothing, when the person may no longer go there. */
    open(target: ShortageTarget, place: ShortagePlace): boolean {
      const open = opener(target);
      const { view } = current();
      if (!open || !view) return false;
      visit = { place, rows: shortageRowKeys(view) };
      open();
      return true;
    },
    /**
     * Where the person left, once, whether they finished or cancelled. Reads
     * again either way. Null after the person, site or access changes.
     */
    back(): ShortageVisit | null {
      const from = permitted() ? visit : null;
      visit = null;
      if (from) void refresh();
      return from;
    },
    close() {
      if (closed) return;
      closed = true;
      stop();
      listeners.clear();
    },
  };
}

export type ShortageBoardController = ReturnType<typeof createShortageBoard>;
