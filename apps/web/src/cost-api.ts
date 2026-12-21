import {
  type CostClient,
  type CostFailure,
  type CostTransport,
  createCostClient,
  type OtherCostLine,
  type OtherCostRefusal,
  type TimeCategoryRefusal,
} from "@hum/session";
import * as api from "./api-call.ts";

// A work order's cost and an asset's roll-up (#416, #568) through
// `@hum/session`'s cost client, over the web app's one `fetch`.

export type CostApi = CostClient;
export type OtherCostFailure = CostFailure<OtherCostRefusal>;
export type TimeCategoryFailure = CostFailure<TimeCategoryRefusal>;

export type OtherCostOperation =
  | { kind: "add"; id: string }
  | { kind: "correct"; line: OtherCostLine };

/** Hum's answers as the cost client reads them; a lost request is unreachable. */
function costTransport(fetchImpl: api.Fetch): CostTransport {
  return {
    async request({ method, path, body, signal }) {
      let res: Response;
      try {
        res = await fetchImpl(path, {
          method,
          credentials: "same-origin",
          cache: "no-store",
          ...(signal === undefined ? {} : { signal }),
          ...(method === "GET"
            ? {}
            : {
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body ?? {}),
              }),
        });
      } catch {
        return { kind: "unreachable" };
      }
      const answer: unknown =
        res.status === 204 ? null : await res.json().catch(() => undefined);
      return {
        kind: res.ok ? "ok" : "refused",
        status: res.status,
        body: answer,
      };
    },
  };
}

export function createCostApi(fetchImpl: api.Fetch = api.humFetch): CostApi {
  return createCostClient(costTransport(fetchImpl));
}
