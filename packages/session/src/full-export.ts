/**
 * A full export as Hum shows it (#1466, Import, export and restore rules 29
 * and 30, DESIGN.md "Full export and restore").
 */

/** The parts of a package, in the order the page lists them and Hum writes them. */
export const FULL_EXPORT_GROUPS = [
  "people",
  "assets",
  "work",
  "pms",
  "parts",
  "files",
  "audit",
] as const;
export type FullExportGroup = (typeof FULL_EXPORT_GROUPS)[number];

export const FULL_EXPORT_STATES = [
  "building",
  "ready",
  "failed",
  "expired",
] as const;
export type FullExportState = (typeof FULL_EXPORT_STATES)[number];

/** `access`: the person who started it stopped being a company-level Admin. */
export const FULL_EXPORT_FAILURES = ["no_room", "access", "unknown"] as const;
export type FullExportFailure = (typeof FULL_EXPORT_FAILURES)[number];

export interface FullExport {
  id: string;
  state: FullExportState;
  started_at: string;
  started_by: { id: string; name: string };
  /** The one moment the package holds; null until Hum has fixed it. */
  snapshot_at: string | null;
  /** What it held at that moment; null until then. */
  contents: FullExportContents | null;
  /** While building: what Hum is writing now, null for settings and the like. */
  step: { group: FullExportGroup; done: number; total: number } | null;
  /** While building: how much of the whole is done, 0 to 1. */
  progress: number;
  finished_at: string | null;
  failure: FullExportFailure | null;
  /** About how much room it needs. */
  needed_bytes: number | null;
  byte_size: number | null;
  expires_at: string | null;
  file_deleted_at: string | null;
}

export interface FullExportPage {
  organisation: string;
  /** Whether Hum emails the person when it's ready. */
  emails: boolean;
  /** The newest one, whatever became of it. */
  latest: FullExport | null;
  /** Older ones that finished, newest first. */
  earlier: FullExport[];
  /** How long the last finished one took. */
  last_minutes: number | null;
}

export type FullExportContents = Record<FullExportGroup, number>;
