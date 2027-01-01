import type { ReservationHost } from "../src/reservation-panel.ts";
import { readinessOf } from "../src/work-order-readiness.ts";
export const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
export function reservationFixture(): ReservationHost {
  const order = {
    id: id(1),
    site_id: id(2),
    status: "planned" as const,
    title: "Change filter",
    code: "WO-1",
  };
  const to = { ...order, id: id(3), title: "Repair vent", code: "WO-2" };
  const counts = { available: 1, on_hand: 2, reserved: 1, on_order: 12 };
  const line = {
    id: id(4),
    work_order_id: order.id,
    part_bin_id: id(5),
    requested: 2,
    reserved: 1,
    picked: 1,
    shortage: 0,
  };
  const readiness = readinessOf({ parts_kitted: { met: true } });
  const fromJob = { id: order.id, readiness, reservations: [line] };
  const toJob = { id: to.id, readiness, reservations: [] };
  return {
    order,
    online: true,
    may: () => true,
    open: () => {},
    source: {
      siteId: order.site_id,
      orderId: order.id,
      revision: "1",
      lines: [line],
      catalog: [
        {
          id: id(6),
          site_id: order.site_id,
          name: "Filter",
          code: "AF-220",
          stock_unit: "ea",
          storerooms: [
            {
              id: id(7),
              name: "North",
              totals: counts,
              bins: [
                {
                  ...counts,
                  id: id(5),
                  bin_name: "B1",
                  bin_id: id(8),
                  storeroom_id: id(7),
                  storeroom_name: "North",
                },
              ],
            },
          ],
        },
      ],
      accessibleOrders: [
        order,
        to,
        { ...to, id: id(10), site_id: id(11) },
        { ...to, id: id(12), status: "closed" },
      ],
      newId: () => id(9),
      current: () => true,
      refresh: () => {},
      preview: async (command) => ({
        review_token: "a".repeat(64),
        before: { work_orders: [fromJob, toJob] },
        work_orders: [
          {
            ...fromJob,
            readiness: readinessOf({ parts_kitted: { met: false } }),
            reservations: [{ ...line, reserved: 0, shortage: 1 }],
          },
          {
            ...toJob,
            reservations: [
              {
                ...line,
                id: command.reservation_id,
                work_order_id: to.id,
                picked: 0,
                requested: 1,
              },
            ],
          },
        ],
      }),
      commit: async () => "saved",
      outcome: async () => "unknown",
    },
  };
}
