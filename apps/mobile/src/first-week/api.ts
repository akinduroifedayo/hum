import {
  type AiFeature,
  aiAcceptancePath,
  type FirstWeek,
  type FirstWeekStep,
  type FirstWeekSuggestion,
  parseAiAcceptance,
  parseFirstWeek,
  parseFirstWeekSuggestion,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { automaticReads, humFetch } from "../auth/server.ts";
import { type ComplianceError, parseError } from "../pm-compliance/api.ts";
import type { AiNow } from "./suggestion.ts";

type Saved = Promise<Answer<undefined, ComplianceError>>;

/** The person's own first week list (#1493). Every write names what it should be, so sending one twice is safe, and the `install` of the list it was made on. */
export interface FirstWeekApi {
  read(): Promise<Answer<FirstWeek, ComplianceError>>;
  skip(install: string, step: FirstWeekStep, skipped: boolean): Saved;
  hide(install: string, hidden: boolean): Saved;
  completionSeen(install: string): Saved;
  /** `report` is null for one of Hum's own reports. */
  reportOpened(install: string, site: string, report: string | null): Saved;
  /** The next step's AI suggestion (#1500), which writes nothing. Null never says why. `automatic` when no person just opened the list, so Hum may leave a failing AI alone. */
  suggest(
    signal?: AbortSignal,
    automatic?: boolean,
  ): Promise<Answer<FirstWeekSuggestion | null, ComplianceError>>;
  /** What AI settings say at `site` now. Unlike their own page's read, it doesn't check on the provider. */
  ai(site: string): Promise<Answer<AiNow, ComplianceError>>;
}

/** An answer Hum gave but this phone can't read is nothing to show. */
function readSuggestion(body: unknown): FirstWeekSuggestion | null {
  if (typeof body !== "object" || body === null || !("suggestion" in body))
    throw new Error("not a suggestion answer");
  try {
    return parseFirstWeekSuggestion(body);
  } catch {
    return null;
  }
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
  const callAgain = apiCaller(baseUrl, parseError, {
    ...options,
    fetch: automaticReads(options.fetch ?? humFetch),
  });
  const path = "/api/first-week";
  const write = (method: "PUT" | "POST", to: string, body: object) =>
    call(`${path}/${to}`, { method, secret: true, token, body }, parseSaved);
  return {
    read: () =>
      call(path, { method: "GET", secret: true, token }, parseFirstWeek),
    skip: (install, step, skipped) =>
      write("PUT", `steps/${step}`, { install, skipped }),
    hide: (install, hidden) => write("PUT", "visibility", { install, hidden }),
    completionSeen: (install) => write("PUT", "completion-seen", { install }),
    reportOpened: (install, site_id, report_id) =>
      write("POST", "report-opened", { install, site_id, report_id }),
    suggest: (signal, automatic = false) =>
      (automatic ? callAgain : call)(
        `${path}/suggestion`,
        {
          method: "POST",
          secret: true,
          token,
          ...(signal && { signal }),
          // Hum was reached and failed, which isn't a lost connection.
          fallbackHttpError: { error: "failed" },
        },
        readSuggestion,
      ),
    ai: (site) =>
      call(
        `/api/sites/${encodeURIComponent(site)}${aiAcceptancePath}`,
        { method: "GET", secret: true, token },
        (body) => {
          const { features } = parseAiAcceptance(body);
          const on = (feature: AiFeature) =>
            features.some((each) => each.feature === feature && each.on);
          return {
            site,
            suggestions: on("first_week_suggestions"),
            askHum: on("ask_hum"),
          };
        },
      ),
  };
}
