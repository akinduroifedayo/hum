import {
  isLocked,
  partsPanelKey,
  type ReservationClient,
  type ReservationHost,
} from "@hum/session";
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
    host.may("readSiteRecords") ? host.order.id : undefined,
    host.order.site_id,
    person,
    host.online,
    host.source.accessibleOrders,
    undefined,
    sync,
    host.may("movePartReservations") && !isLocked(host.order.status),
  );
  // In a list, because the stand-in for React minds a key only there.
  return (
    <>
      {[
        source ? (
          <PartsRequired
            key={partsPanelKey(host.order, source)}
            {...host}
            source={source}
          />
        ) : null,
      ]}
    </>
  );
}
