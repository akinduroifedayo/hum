import type { createReportSnapshotsApi } from "../../report-snapshots-api.ts";
import { createRecordsReader } from "./records-reader.ts";

/** A snapshot's records, read from the server each time so access is checked. */
export const createSnapshotRecords = ({
  site,
  snapshot,
  evidence,
  refused,
}: {
  site: string;
  snapshot: string;
  evidence: ReturnType<typeof createReportSnapshotsApi>["evidence"];
  refused: (error: string) => void;
}) =>
  createRecordsReader({
    read: (chart, ask) => evidence(site, snapshot, chart, ask),
    refused,
  });
