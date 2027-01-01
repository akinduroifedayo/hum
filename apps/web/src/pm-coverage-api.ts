import {
  type PmExceptionRequest,
  parsePmCoverageAnswer,
  parsePmCoverageError,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

/** Which machines have no active PM now, and the exceptions to it (#1709). */
export function createPmCoverageApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(
    fetchImpl,
    (body) => parsePmCoverageError(body) ?? parseReportError(body),
  );
  const base = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/pm-coverage`;
  return {
    read: (site: string) =>
      call(base(site), { method: "GET" }, parsePmCoverageAnswer),
    /** Saves or withdraws an exception. Hum answers with the whole new view. */
    write: (site: string, { method, path, body }: PmExceptionRequest) =>
      call(
        `${base(site)}/exceptions${path}`,
        { method, body },
        parsePmCoverageAnswer,
      ),
  };
}

export type PmCoverageApi = ReturnType<typeof createPmCoverageApi>;
