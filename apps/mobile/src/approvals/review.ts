import { t } from "@hum/i18n/mobile";
import { orderAtRest } from "../shell/pm-trail.ts";
import type { TabId } from "../shell/tabs.ts";
import type { WorkOrderOpen } from "../work-orders/WorkOrdersScreen";
import type { PhoneApprovals } from "./useApprovals.ts";

type Page = Extract<WorkOrderOpen, { kind: "page" }>;
type Store = PhoneApprovals["store"];
export interface ReviewOrigin {
  store: Store;
  id: string;
  page: Page;
  tab: TabId;
  code: string;
}

export function reviewFromOrder(
  store: Store,
  page: Page,
  tab: TabId,
  leave: (move: () => void) => void,
  show: (id: string, origin: ReviewOrigin) => void,
) {
  return {
    action: store.review,
    open(order: string, id: string, code: string, offset: number) {
      if (page.id !== order) return;
      const enter = () => {
        if (!store.review(order, id)) return;
        if (store.state().id !== id) store.open(id);
        show(id, {
          store,
          id,
          page: { ...orderAtRest(page), offset },
          tab,
          code,
        });
      };
      if (store.state().id === id) enter();
      else leave(enter);
    },
  };
}

/** A delayed discard answer cannot return another item or account to this order. */
export function backFromReview(
  origin: ReviewOrigin,
  restore: (page: Page, tab: TabId) => void,
) {
  if (origin.store.state().id !== origin.id) return;
  origin.store.open(null);
  restore(origin.page, origin.tab);
}

export const approvalDestination = () =>
  t("mobile.work-orders.approval.check.label");

/** Use the screen still underneath the record, including after a fetch. */
export function orderWithApprovalBack(
  open: WorkOrderOpen,
  approvalId: string | null,
): WorkOrderOpen {
  return approvalId &&
    open.kind === "page" &&
    open.fromInbox &&
    !open.returnLabel
    ? { ...open, returnLabel: approvalDestination() }
    : open;
}
