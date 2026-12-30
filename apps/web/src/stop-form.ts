import {
  type AssetDowntime,
  type AssetRow,
  type AssetStop,
  type DowntimeTimes,
  openStopDraft,
  readStopDraft,
  type StopDraft,
} from "@hum/session";

export type StopMode = "stop" | "restart" | "correct" | "link" | "unlink";

/** How the newest read of a machine's stops went. */
export type StopsRead = "reading" | "read" | "failed";

/** Why Save can't be pressed. */
export type SaveHold =
  | "offline"
  | "reading"
  | "failed"
  | "gone"
  | "restarted"
  | "linked"
  | "changed";

/**
 * What a person may do with a machine's stops, whatever the connection. A
 * dropped connection hides the buttons, but it takes nobody's rights away.
 */
export function stopRights({
  state,
  stops,
  recordable,
  mayRecordHere,
}: {
  state: AssetRow["state"];
  stops: readonly AssetStop[];
  /** The unfinished work here they are assigned. */
  recordable: readonly { id: string }[];
  /** The permission to record one with no work order. */
  mayRecordHere: boolean;
}) {
  const active = state !== "retired";
  const running = stops.find((stop) => stop.restarted_at === null) ?? null;
  const may = active && !running;
  return {
    active,
    running,
    record: may && (mayRecordHere || recordable.length === 1),
    /** They record on their own work, and there is more than one to choose. */
    several: may && !mayRecordHere && recordable.length > 1,
    restart: (stop: AssetStop) =>
      active &&
      stop.restarted_at === null &&
      (mayRecordHere ||
        (stop.work_order_id
          ? recordable.some(({ id }) => id === stop.work_order_id)
          : recordable.length > 0)),
  };
}

export interface OrderChoice {
  id: string;
  label: string;
}

/**
 * The work orders a form offers. The one already chosen stays in view when
 * the list moves on without it, so nothing goes to Hum unseen. Hum still
 * refuses it if the person may no longer use it.
 */
export const offeredOrders = (
  orders: readonly OrderChoice[],
  chosen: OrderChoice | null,
): readonly OrderChoice[] =>
  chosen && !orders.some(({ id }) => id === chosen.id)
    ? [...orders, chosen]
    : orders;

/**
 * The stop an open form is about, as Hum has it now, and what holds its Save.
 * It is always the one the form opened on: when that one is closed or gone,
 * nothing goes to another. A correction and an unlink are for the version the
 * person opened, so a newer one holds them; a restart shows the newer start.
 */
export function stopInForm({
  mode,
  opened,
  stops,
  read,
  online,
  order,
  sent,
}: {
  mode: StopMode;
  opened: AssetDowntime | null;
  stops: readonly AssetDowntime[];
  read: StopsRead;
  online: boolean;
  /** The work order chosen in the form. */
  order: string;
  /** The restart this form already sent, whose answer may have been lost. */
  sent: string | null;
}): { stop: AssetDowntime | null; hold: SaveHold | null } {
  const held = (hold: SaveHold | null, stop = opened) => ({ stop, hold });
  const now = opened && stops.find(({ id }) => id === opened.id);
  const shown = mode === "restart" ? (now ?? opened) : opened;
  if (!online) return held("offline", shown);
  if (!opened) return held(null);
  if (read !== "read") return held(read, shown);
  if (!now) return held("gone");
  if (mode === "restart")
    return held(
      now.restarted_at && now.restarted_at !== sent ? "restarted" : null,
      now,
    );
  if (mode === "link")
    return held(
      now.work_order_id && now.work_order_id !== order ? "linked" : null,
    );
  return held(now.version === opened.version ? null : "changed");
}

/** What the form says. A restart is checked against the stop's start as it is now. */
export function readStopForm(
  mode: StopMode,
  draft: StopDraft,
  exact: DowntimeTimes,
  stop: AssetDowntime | null,
  timeZone: string,
) {
  if (mode !== "restart" || !stop) return readStopDraft(draft, timeZone, exact);
  const { stopDay, stopTime } = openStopDraft(stop, timeZone);
  return readStopDraft({ ...draft, stopDay, stopTime }, timeZone, {
    stopped_at: stop.stopped_at,
    restarted_at: exact.restarted_at,
  });
}
