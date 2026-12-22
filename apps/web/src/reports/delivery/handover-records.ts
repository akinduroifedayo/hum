import type { createReportBuilderApi } from "../../report-builder-api.ts";
import {
  createRecordsReader,
  type RecordsAsk,
} from "../viewer/records-reader.ts";

/** A handover figure's records in the run its line was checked against. */
export interface HandoverRecordsPlace {
  readonly run: string;
  readonly ask: RecordsAsk;
}

export function createHandoverRecords({
  site,
  evidence,
  refused,
}: {
  site: string;
  evidence: ReturnType<typeof createReportBuilderApi>["evidence"];
  refused: (error: string) => void;
}) {
  let run: string | null = null;
  const reader = createRecordsReader({
    read: async (chart, ask) =>
      run === null
        ? { ok: false, error: { error: "not_found" } }
        : evidence(site, run, chart, ask),
    refused,
  });
  return {
    reader,
    open(place: HandoverRecordsPlace) {
      run = place.run;
      return reader.open(place.ask);
    },
    /** What is open now, to come back to. */
    place(): HandoverRecordsPlace | null {
      const state = reader.current();
      return run !== null && state ? { run, ask: state.ask } : null;
    },
  };
}
