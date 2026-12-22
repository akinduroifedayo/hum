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
};

/** The page to come back to, without what it did once on opening. */
export const orderAtRest = ({
  action: _action,
  toProposals: _toProposals,
  ...page
}: OrderPage): OrderPage => page;

/**
 * `Open PM` on a work order page: the PM goes on top of whatever the order
 * was over, also when that is the same PM's page. The order's one-time
 * action is dropped, so Back doesn't run it again.
 */
export function openPmFrom(
  trail: readonly PmsOpen[],
  { action: _, ...order }: OrderPage,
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
