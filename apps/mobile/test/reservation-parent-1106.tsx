import type { ReservationClient, ReservationHost } from "@hum/session";
import {
  PartsRequired,
  useLiveReservations,
} from "../src/work-orders/PartsRequired";

export function ReservationParent({
  host,
  client,
  changed,
}: {
  host: ReservationHost;
  client: ReservationClient;
  changed: () => void;
}) {
  const source = useLiveReservations(
    client,
    host.order.id,
    host.order.site_id,
    "planner",
    true,
    host.source.accessibleOrders,
    changed,
  );
  return source ? <PartsRequired {...host} source={source} /> : null;
}
