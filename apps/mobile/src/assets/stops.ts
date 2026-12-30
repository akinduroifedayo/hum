import {
  type Action,
  isLocked,
  mayLinkDowntimeTo,
  mayRecordDowntimeOn,
  type Role,
  type SiteCrew,
  type WorkOrderPlan,
} from "@hum/session";
import type { PhoneStop } from "./downtime.ts";

/** A work order on this phone, as far as a stop needs it. */
type Order = Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id"> & {
  id: string;
  asset_id: string | null;
  status: Parameters<typeof isLocked>[0];
};

export interface StopReader<O extends Order> {
  may: (action: Action) => boolean;
  roles: readonly Role[];
  personId: string;
  schedule: { crews: readonly Pick<SiteCrew, "id" | "member_ids">[] };
  orders: readonly O[];
}

/** What the person may do about a machine's stops; Hum checks each again (WO rule 14). */
export function stopRights<O extends Order>(
  reader: StopReader<O>,
  asset: { id: string; state: string },
) {
  const { may, roles, personId, schedule, orders } = reader;
  const live = asset.state !== "retired";
  const here = orders.filter((order) => order.asset_id === asset.id);
  const mine = live
    ? here.filter(
        (order) =>
          !isLocked(order.status) &&
          mayRecordDowntimeOn(roles, order, personId, schedule.crews),
      )
    : [];
  const linkable =
    live && may("linkAssetDowntime")
      ? here.filter((order) =>
          mayLinkDowntimeTo(roles, order, personId, schedule.crews),
        )
      : [];
  const granted = live && may("recordStopWithoutWorkOrder");
  const correct = live && may("correctAssetDowntime");
  return {
    /** The permission of #1734: `Record downtime` under `Report a problem`. */
    granted,
    /** Their own unfinished work here: today's way in (#170). */
    mine,
    linkable,
    /** What this stop's page offers. */
    on(stop: PhoneStop) {
      const order = here.find(({ id }) => id === stop.work_order_id) ?? null;
      const known = stop.version > 0;
      return {
        order,
        restart:
          stop.restarted_at === null &&
          (granted ||
            mine.some(({ id }) => id === stop.reported_on) ||
            (order
              ? mine.includes(order)
              : !stop.work_order_id && mine.length > 0)),
        link: known && !stop.work_order_id && linkable.length > 0,
        correct: known && correct,
        unlink: known && correct && order !== null,
      };
    },
  };
}
