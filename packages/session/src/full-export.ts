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

/**
 * `GET /api/full-exports/restored`: what a restore left for a company-level
 * Admin to finish (#1487). Null before any restore, once the list is closed and
 * once nothing is left.
 */
export interface RestoredList {
  /** The restore, which `POST /api/full-exports/restored/close` names. */
  id: string;
  organisation: string;
  /** The point Hum went back to. */
  made_at: string;
  finished_at: string;
  records: number;
  files: number;
  /**
   * How many of each are left, over every site. A person or agent counts once,
   * and only while a live site's People page lists them.
   */
  remaining: {
    agents: number;
    invitations: number;
    /** Sites whose mail service waits for its password. */
    mail: number;
    passwords: number;
    /** Sites whose AI waits for its key. */
    ai: number;
    webhooks: number;
    /** Rules at live sites that only an Admin switches on again. */
    automations: number;
  };
  /**
   * The sites `remaining.mail` and `remaining.ai` count, and those with a
   * webhook or an automation rule left, by site code.
   */
  sites: {
    mail: string[];
    ai: string[];
    webhooks: string[];
    automations: string[];
  };
}

/**
 * `GET /api/sites/:siteId/off-since-restore`: what the site's own screens show
 * as `Off since the restore`, for its Admin (#1487).
 */
export interface OffSinceRestore {
  /** When the restore finished. */
  since: string;
  /** Agents and integrations with no key since. Issuing one switches it on. */
  agents: string[];
  /** People whose invite link is off. */
  invitations: string[];
  /** People with no password since. */
  passwords: string[];
  /** The mail service as it was, without its password; null when it isn't off. */
  mail: {
    host: string;
    port: number;
    security: "tls" | "starttls" | "none";
    username: string;
    from_name: string;
    from_address: string;
  } | null;
  /** Where the site's AI went, without its key; null when it isn't off. */
  ai: {
    mode: "own_key" | "own_agent" | "local";
    provider: { id: string; label: string };
  } | null;
}
