import {
  type MonitorRead,
  monitorRefusal,
  openingBacklogView,
  type PlannerWork,
  parseWorkOrdersView,
  SessionViewError,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createPlannerHomeRead(
  site: string,
  fetchImpl: Fetch = humFetch,
) {
  const call = createCaller(fetchImpl, parseReportError);
  return async (signal: AbortSignal): Promise<MonitorRead<PlannerWork>> => {
    const res = await call(
      `/api/sites/${encodeURIComponent(site)}/work-orders`,
      { method: "GET", signal },
      (body) => {
        const view = parseWorkOrdersView(body);
        if (!view || view.work_orders.some(({ site_id }) => site_id !== site))
          throw new SessionViewError("answer is not this site's work orders");
        return view;
      },
    );
    if (!res.ok) return monitorRefusal(res.error.error);
    return {
      kind: "ok",
      value: {
        site_id: site,
        as_of: new Date().toISOString(),
        filters: openingBacklogView.filters,
        data: res.value,
      },
    };
  };
}
