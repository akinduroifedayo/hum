import {
  type FirstWeek,
  type FirstWeekStep,
  parseFirstWeek,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { type ComplianceError, parseError } from "../pm-compliance/api.ts";

type Saved = Promise<Answer<undefined, ComplianceError>>;

/** The person's own first week list (#1493). Every write names what it should be, so sending one twice is safe. */
export interface FirstWeekApi {
  read(): Promise<Answer<FirstWeek, ComplianceError>>;
  skip(step: FirstWeekStep, skipped: boolean): Saved;
  hide(hidden: boolean): Saved;
  completionSeen(): Saved;
  /** `report` is null for one of Hum's own reports. */
  reportOpened(site: string, report: string | null): Saved;
}

function parseSaved(body: unknown): undefined {
  if ((body as { saved?: unknown } | null)?.saved !== true)
    throw new Error("not a saved answer");
}

export function firstWeekApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): FirstWeekApi {
  const call = apiCaller(baseUrl, parseError, options);
  const path = "/api/first-week";
  const write = (method: "PUT" | "POST", to: string, body: object) =>
    call(`${path}/${to}`, { method, secret: true, token, body }, parseSaved);
  return {
    read: () =>
      call(path, { method: "GET", secret: true, token }, parseFirstWeek),
    skip: (step, skipped) => write("PUT", `steps/${step}`, { skipped }),
    hide: (hidden) => write("PUT", "visibility", { hidden }),
    completionSeen: () => write("PUT", "completion-seen", {}),
    reportOpened: (site_id, report_id) =>
      write("POST", "report-opened", { site_id, report_id }),
  };
}
