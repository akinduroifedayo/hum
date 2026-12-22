import {
  parseSavedPmComplianceView,
  parseSavedPmComplianceViews,
  type SavedPmComplianceView,
  type SavePmComplianceView,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { type ComplianceError, parseError } from "./api.ts";

export interface ComplianceViewsApi {
  list(): Promise<Answer<SavedPmComplianceView[], ComplianceError>>;
  save(
    id: string,
    view: SavePmComplianceView,
  ): Promise<Answer<SavedPmComplianceView, ComplianceError>>;
  remove(id: string): Promise<Answer<undefined, ComplianceError>>;
}

export function complianceViewsApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): ComplianceViewsApi {
  const call = apiCaller(baseUrl, parseError, options);
  const path = `/api/sites/${encodeURIComponent(siteId)}/pm-compliance-views`;
  const one = (id: string) => `${path}/${encodeURIComponent(id)}`;
  return {
    list: () =>
      call(
        path,
        { method: "GET", secret: true, token },
        parseSavedPmComplianceViews,
      ),
    save: (id, view) =>
      call(
        one(id),
        { method: "PUT", secret: true, token, body: view },
        parseSavedPmComplianceView,
      ),
    remove: (id) =>
      call(one(id), { method: "DELETE", secret: true, token }, () => undefined),
  };
}
