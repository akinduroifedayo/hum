import type { ReservationClient, ReservationHost } from "@hum/session";
import {
  PartsRequired,
  useLiveReservations,
} from "../src/work-orders/PartsRequired";

/** The parts panel as the work order screen wires it, keyed the same way. */
export function ShortageParent({
  host,
  client,
  person,
  sync,
}: {
  host: ReservationHost;
  client: ReservationClient;
  person: string;
  sync: number;
}) {
  const source = useLiveReservations(
    client,
    host.order.id,
    host.order.site_id,
    person,
    host.online,
    host.source.accessibleOrders,
    undefined,
    sync,
    host.may("movePartReservations"),
  );
  return source ? (
    <PartsRequired
      key={[host.order.id, source.siteId, source.viewerId].join("-")}
      {...host}
      source={source}
    />
  ) : null;
}
