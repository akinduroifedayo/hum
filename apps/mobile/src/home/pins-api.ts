import {
  type AddHomePin,
  type AddHomeReportPin,
  type HomePin,
  type HomePinFilterChanges,
  type HomeReportPin,
  parseHomePin,
  parseHomePins,
  parseHomeReportPin,
  parseHomeReportPins,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import {
  type ComplianceError as HomePinError,
  parseError,
} from "../pm-compliance/api.ts";

export interface HomePinsApi {
  list(): Promise<Answer<HomePin[], HomePinError>>;
  add(id: string, pin: AddHomePin): Promise<Answer<HomePin, HomePinError>>;
  setFilters(
    id: string,
    filters: HomePinFilterChanges,
  ): Promise<Answer<HomePin, HomePinError>>;
  /** Pins linked to published reports. Prepare them as widgets are. */
  reportPins(): Promise<Answer<HomeReportPin[], HomePinError>>;
  addReportPin(
    id: string,
    pin: AddHomeReportPin,
  ): Promise<Answer<HomeReportPin, HomePinError>>;
  /** Changes this person's overrides, never the report. */
  setReportPinFilters(
    id: string,
    filters: HomePinFilterChanges,
  ): Promise<Answer<HomeReportPin, HomePinError>>;
  /** Takes a pin of any kind or a standalone widget off Home. */
  remove(id: string): Promise<Answer<undefined, HomePinError>>;
}

export function homePinsApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): HomePinsApi {
  const call = apiCaller(baseUrl, parseError, options);
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const path = `${site}/home-pins`;
  const reports = `${site}/home-report-pins`;
  const one = (id: string) => `${path}/${encodeURIComponent(id)}`;
  const report = (id: string) => `${reports}/${encodeURIComponent(id)}`;
  return {
    list: () =>
      call(path, { method: "GET", secret: true, token }, parseHomePins),
    add: (id, pin) =>
      call(
        one(id),
        { method: "PUT", secret: true, token, body: pin },
        parseHomePin,
      ),
    setFilters: (id, filters) =>
      call(
        `${one(id)}/filters`,
        { method: "PATCH", secret: true, token, body: { filters } },
        parseHomePin,
      ),
    reportPins: () =>
      call(
        reports,
        { method: "GET", secret: true, token },
        parseHomeReportPins,
      ),
    addReportPin: (id, pin) =>
      call(
        report(id),
        { method: "PUT", secret: true, token, body: pin },
        parseHomeReportPin,
      ),
    setReportPinFilters: (id, filters) =>
      call(
        `${report(id)}/filters`,
        { method: "PATCH", secret: true, token, body: { filters } },
        parseHomeReportPin,
      ),
    remove: (id) =>
      call(one(id), { method: "DELETE", secret: true, token }, () => undefined),
  };
}
