import type { NewReport } from "../library/report-library-model.ts";
import type { RecordsAsk } from "./records-reader.ts";

/** What the builder opens: a new report, a published one, or a kept draft. */
export type AuthoringTarget =
  | ({ kind: "new" } & NewReport)
  | { kind: "report"; id: string }
  | { kind: "draft"; id: string };

/** The page over the standard reports, at one site. */
export type ReportPlacePage =
  | { kind: "report"; siteId: string }
  /** One of the person's own runs, as its notification opens it. */
  | { kind: "run"; siteId: string }
  | {
      kind: "builder";
      siteId: string;
      target: AuthoringTarget;
      /** Whether Back goes to the open report, not the overview. */
      fromReport: boolean;
    }
  | {
      kind: "snapshot";
      siteId: string;
      id: string;
      /** Where the reader was, when they come back from a record. */
      tab: string | null;
      records: RecordsAsk | null;
    };

export const blankReport: NewReport = { name: "", definition: { charts: [] } };
