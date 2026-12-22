import { currentSite, mayHere } from "@hum/session";
import { useWorkOrders } from "../work-orders/useWorkOrders.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";
import { HomePage, type HomePageProps } from "./HomePage.tsx";

/** Home with the site's work orders, read only for people who may see them. */
export function HomeScreen({
  api,
  ...props
}: Omit<HomePageProps, "works" | "workOrdersApi"> & { api: WorkOrdersApi }) {
  const reads = mayHere(props.session, "readSiteRecords");
  const works = useWorkOrders({
    api,
    siteId: currentSite(props.session).id,
    online: props.online,
    active: reads,
    refreshProjection: false,
    watchQueue: false,
  });
  return (
    <HomePage {...props} works={reads ? works : null} workOrdersApi={api} />
  );
}
