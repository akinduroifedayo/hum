import {
  mayHere,
  type Role,
  type Session,
  type TodaySection,
} from "@hum/session";
import type { TodayRow } from "../work-orders/today.ts";

// What's yours now on the phone's Today (#864): one place takes the shared
// classifier's sections (`todayOf`) and decides the featured job, the
// groups, the count and the screen's state, so a restyle draws from it.

/**
 * Today's to-do order as last snapshotted. Under one key the to-do jobs keep
 * this order and jobs not in it stay hidden; the key is the shift (or the
 * site day), the refresh count and whether the phone has synced once.
 */
export interface FrozenOrder {
  key: string;
  order: readonly string[];
}

interface HomeRow {
  order: Pick<TodayRow["order"], "id" | "status" | "estimated_hours">;
  timer: Pick<TodayRow["timer"], "state">;
}

export interface HomeInput {
  /** The `todayOf` result, or the part of it the model reads. */
  today: {
    today: string;
    shift: { day: string; shift: { id: string } } | null;
    sections: Record<TodaySection, readonly HomeRow[]>;
  };
  refreshCount: number;
  online: boolean;
  syncError: boolean;
  syncedOnce: boolean;
  frozen: FrozenOrder | null;
}

export type HomeState = "loading" | "empty" | "allDone" | "busy";

export interface Home {
  featured: { id: string; inProgress: boolean } | null;
  /** Work order IDs in the order the screen lists them. */
  groups: {
    inProgress: string[];
    next: string[];
    onHold: string[];
    upNext: string[];
    done: string[];
  };
  count: number;
  hours: number;
  state: HomeState;
  /** The same object as the input's while its key holds. */
  frozen: FrozenOrder;
}

export function homeOf({
  today: { sections, today, shift },
  refreshCount,
  online,
  syncError,
  syncedOnce,
  frozen,
}: HomeInput): Home {
  const toDo = sections.up_next.filter((row) => row.order.status !== "on_hold");
  const heldRows = [
    ...sections.up_next.filter((row) => row.order.status === "on_hold"),
    ...sections.carried_over,
  ];
  const shiftKey = shift ? `${shift.day}/${shift.shift.id}` : today;
  const key = `${shiftKey}/${refreshCount}/${syncedOnce}`;
  const snapshot =
    frozen?.key === key
      ? frozen
      : {
          key,
          order: [...toDo, ...heldRows, ...sections.active].map(
            (row) => row.order.id,
          ),
        };
  const byId = new Map(toDo.map((row) => [row.order.id, row]));
  const ordered = snapshot.order.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
  const visible = new Set(snapshot.order);
  const held = heldRows.filter((row) => visible.has(row.order.id));
  const next = sections.active.length === 0 ? ordered[0] : undefined;
  const upcoming = next ? ordered.slice(1) : ordered;
  const count = sections.active.length + ordered.length + held.length;
  const loading =
    count === 0 &&
    sections.done.length === 0 &&
    !syncedOnce &&
    online &&
    !syncError;
  const featuredActive =
    sections.active.find((row) => row.timer.state === "running") ??
    sections.active[0];
  const hours = [...sections.active, ...ordered, ...held].reduce(
    (sum, row) => sum + (row.order.estimated_hours ?? 0),
    0,
  );
  const ids = (rows: readonly HomeRow[]) => rows.map((row) => row.order.id);
  return {
    featured: featuredActive
      ? { id: featuredActive.order.id, inProgress: true }
      : next
        ? { id: next.order.id, inProgress: false }
        : null,
    groups: {
      inProgress: featuredActive
        ? ids([
            featuredActive,
            ...sections.active.filter((row) => row !== featuredActive),
          ])
        : [],
      next: next ? [next.order.id] : [],
      onHold: ids(held),
      upNext: ids(upcoming),
      done: ids(sections.done),
    },
    count,
    hours,
    state: loading
      ? "loading"
      : count > 0
        ? "busy"
        : sections.done.length > 0
          ? "allDone"
          : "empty",
    frozen: snapshot,
  };
}

/**
 * Whether the person gets Today's personal list: a guest, or a Technician or
 * Team lead (by a site or company role) who may start work at this site.
 */
export function hasPersonalList({
  guest,
  shown,
}: {
  /** The real session's guest, not a previewed role's. */
  guest: boolean;
  shown: Session;
}): boolean {
  const workRoles: Role[] = [
    ...(shown.rolesAt[shown.currentSiteCode] ?? []),
    ...(shown.companyRole ? [shown.companyRole] : []),
  ];
  return (
    guest ||
    (workRoles.some((role) => role === "Technician" || role === "Team lead") &&
      mayHere(shown, "startAndCompleteWork"))
  );
}
