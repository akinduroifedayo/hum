import {
  type ComponentsKnown,
  closeOutMay,
  closeOutRole,
  type Role,
  type SiteCrew,
  type WorkOrder,
} from "@hum/session";
import type { Change } from "@hum/sync";
import type { DeviceStore } from "@hum/sync/device";
import { componentOptionsOf } from "./close-out-model.ts";
import { closeOutCopy } from "./copy.ts";
import { componentsKnownOf, refusedWithCloseOut } from "./store.ts";

/** What the Conflict Inbox needs to correct a refused failed component (#1725). */
export interface ComponentCorrection {
  options: NonNullable<ReturnType<typeof componentOptionsOf>>;
  intro: string;
  /** What to offer against, so the send checks the same list. */
  known: ComponentsKnown;
  /** Sending it again completes the job too. */
  completes: boolean;
  /** Someone else changed the close-out too, so completing it waits for a look at the work order. */
  review: boolean;
}

/**
 * What a refused failed component can become, or null when only Discard is
 * left: the phone no longer holds the work order, it's locked, or this
 * person may not type its close-out any more.
 */
export function componentCorrectionOf<W extends WorkOrder>(
  store: DeviceStore,
  change: Pick<Change, "table" | "record_id">,
  from: {
    orders: readonly W[];
    crews: readonly Pick<SiteCrew, "id" | "member_ids">[];
    viewer: { id: string; roles: readonly Role[]; guest?: boolean };
    assetName: (id: string) => string | undefined;
    siteName: string;
  },
): ComponentCorrection | null {
  const order =
    change.table === "work_order_closeout"
      ? from.orders.find((o) => o.id === change.record_id)
      : undefined;
  if (!order) return null;
  const may = closeOutMay({
    plan: order,
    crews: from.crews,
    viewer: from.viewer,
  });
  if (closeOutRole(order.status, may) !== "edit") return null;
  const known = componentsKnownOf(store, order, from.viewer.guest);
  const again = refusedWithCloseOut(store, order);
  const options = componentOptionsOf(known, null) ?? [];
  const machine = options.some((o) => o.value.kind === "asset");
  return {
    options,
    intro:
      options.length === 0
        ? ""
        : closeOutCopy.componentIntro(
            machine && order.asset_id
              ? (from.assetName(order.asset_id) ?? null)
              : null,
            from.siteName,
          ),
    known,
    completes: again === "complete",
    review: again === "review",
  };
}
