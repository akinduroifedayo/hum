import {
  type FirstWeek,
  type FirstWeekRefusal,
  type FirstWeekStep,
  type FirstWeekSuggestion,
  parseFirstWeek,
  parseFirstWeekSuggestion,
} from "@hum/session";
import { createCaller, type Fetch, humFetch, type Result } from "./api-call.ts";

type FirstWeekError =
  | FirstWeekRefusal
  | { error: "signed_out" }
  | { error: "session_ended" };

function parseError(body: unknown): FirstWeekError | null {
  if (typeof body !== "object" || body === null || !("error" in body))
    return null;
  switch (body.error) {
    case "not_found":
    case "not_finished":
    case "install_changed":
    case "signed_out":
    case "session_ended":
      return { error: body.error };
    default:
      return null;
  }
}

/** The signed-in person's own list. Anyone but its first Admin gets `not_found`. */
export function createFirstWeekApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseError);
  const at = "/api/first-week";
  const write = (
    method: "PUT" | "POST",
    path: string,
    body: unknown,
  ): Promise<Result<undefined, FirstWeekError>> =>
    call(`${at}/${path}`, { method, body }, () => undefined);
  return {
    read: (): Promise<Result<FirstWeek, FirstWeekError>> =>
      call(at, { method: "GET" }, parseFirstWeek),
    /** Every write names the `install` of the list the person had in front of them. */
    skip: (install: string, step: FirstWeekStep, skipped: boolean) =>
      write("PUT", `steps/${step}`, { install, skipped }),
    setHidden: (install: string, hidden: boolean) =>
      write("PUT", "visibility", { install, hidden }),
    completionSeen: (install: string) =>
      write("PUT", "completion-seen", { install }),
    /** A null report is one of Hum's own. */
    reportOpened: (
      install: string,
      site_id: string,
      report_id: string | null,
    ) => write("POST", "report-opened", { install, site_id, report_id }),
    /** The next step's AI suggestion. Null when there is nothing to say, whatever the reason. */
    suggest: (
      signal?: AbortSignal,
    ): Promise<Result<FirstWeekSuggestion | null, FirstWeekError>> =>
      call(
        `${at}/suggestion`,
        { method: "POST", ...(signal && { signal }) },
        parseFirstWeekSuggestion,
      ),
  };
}

export type FirstWeekApi = ReturnType<typeof createFirstWeekApi>;
