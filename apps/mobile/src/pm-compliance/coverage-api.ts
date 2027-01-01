import {
  type PmCoverageAnswer,
  type PmCoverageError,
  type PmExceptionRequest,
  parsePmCoverageAnswer,
  parsePmCoverageError,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { type ComplianceError, parseError } from "./api.ts";

export type CoverageError = PmCoverageError | ComplianceError;

/** Which machines have no active PM now, and the exceptions to it (#1709). */
export interface CoverageApi {
  read(): Promise<Answer<PmCoverageAnswer, CoverageError>>;
  /** Saves or withdraws an exception. Hum answers with the whole new view. */
  write(
    request: PmExceptionRequest,
  ): Promise<Answer<PmCoverageAnswer, CoverageError>>;
}

export function coverageApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): CoverageApi {
  const call = apiCaller<CoverageError>(
    baseUrl,
    (body) => parsePmCoverageError(body) ?? parseError(body),
    options,
  );
  const path = `/api/sites/${encodeURIComponent(siteId)}/pm-coverage`;
  const sent = { secret: true, token };
  return {
    read: () => call(path, { method: "GET", ...sent }, parsePmCoverageAnswer),
    write: ({ method, path: at, body }) =>
      call(
        // i18n-ignore: an API path
        `${path}/exceptions${at}`,
        { method, body, ...sent },
        parsePmCoverageAnswer,
      ),
  };
}
