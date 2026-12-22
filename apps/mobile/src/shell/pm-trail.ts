import type { WorkOrderOpen } from "../work-orders/WorkOrdersScreen";

type OrderPage = Extract<WorkOrderOpen, { kind: "page" }>;

export type PmsOpen = {
  /** The PM its page opens straight on, or the list. */
  pmId: string | null;
  /** The work order page `Open PM` closed, for Back to open again. */
  order: OrderPage | null;
  asset?: { id: string; name: string; create: boolean };
  back?: string;
  reportBack?: { label: string; onPress: () => void };
  /** The PM on screen now, null on the list; `pmId` until the screens say. */
  showing?: string | null;
};

/** The PM or route on top of the trail, or null on the list and without one. */
export function pmShownIn(trail: readonly PmsOpen[]): string | null {
  const top = trail.at(-1);
  if (!top) return null;
  return top.showing === undefined ? top.pmId : top.showing;
}

/** The PM screens at `at` now show `pmId`, or their list. */
export function showPmAt(
  trail: readonly PmsOpen[],
  at: number,
  pmId: string | null,
): PmsOpen[] {
  return trail.map((open, i) => (i === at ? { ...open, showing: pmId } : open));
}

/** The page to come back to, without what it did once on opening. */
export const orderAtRest = ({
  action: _action,
  toProposals: _toProposals,
  toPickList: _toPickList,
  ...page
}: OrderPage): OrderPage => page;

/**
 * `Open PM` on a work order page: the PM goes on top of whatever the order
 * was over, also when that is the same PM's page. The order's one-time
 * action and scroll to its Pick list are dropped, so Back doesn't run them
 * again.
 */
export function openPmFrom(
  trail: readonly PmsOpen[],
  { action: _, toPickList: _toPickList, ...order }: OrderPage,
  pmId: string,
): PmsOpen[] {
  return [...trail, { pmId, order }];
}

/** Back from the PM screens at `at`: what stays open, and the order to open again. */
export function closePmAt(
  trail: readonly PmsOpen[],
  at: number,
): { trail: PmsOpen[]; order: OrderPage | null } {
  return { trail: trail.slice(0, at), order: trail[at]?.order ?? null };
}
