import {
  parseSavedReportFormula,
  parseSavedReportFormulas,
  type SaveReportFormula,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createReportFormulaApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const base = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/report-formulas`;
  return {
    list: (site: string) =>
      call(base(site), { method: "GET" }, parseSavedReportFormulas),
    /** Repeat it with the same id after a lost answer: Hum saves it once. */
    save: (site: string, id: string, formula: SaveReportFormula) =>
      call(
        `${base(site)}/${encodeURIComponent(id)}`,
        { method: "PUT", body: formula },
        parseSavedReportFormula,
      ),
  };
}
