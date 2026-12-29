import {
  FULL_EXPORT_FAILURES,
  FULL_EXPORT_GROUPS,
  FULL_EXPORT_STATES,
  type FullExport,
  type FullExportContents,
  type FullExportGroup,
  type FullExportPage,
} from "@hum/session";
import {
  automaticFetch,
  createCaller,
  type Fetch,
  humFetch,
  type Result,
} from "./api-call.ts";

export type FullExportError = { error: "not_found" | "bad_request" };
export type FullExportResult<T> = Result<T, FullExportError>;

export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function text(v: unknown): string {
  if (typeof v !== "string") throw new Error("expected text");
  return v;
}
function number(v: unknown): number {
  if (typeof v !== "number") throw new Error("expected a number");
  return v;
}
export function oneOf<T extends string>(all: readonly T[], v: unknown): T {
  if (!all.includes(v as T)) throw new Error("unexpected word");
  return v as T;
}
export const orNull = <T>(v: unknown, parse: (v: unknown) => T): T | null =>
  v === null ? null : parse(v);

function parseExport(v: unknown): FullExport {
  if (!isObject(v) || !isObject(v.started_by)) throw new Error("bad export");
  return {
    id: text(v.id),
    state: oneOf(FULL_EXPORT_STATES, v.state),
    started_at: text(v.started_at),
    started_by: { id: text(v.started_by.id), name: text(v.started_by.name) },
    snapshot_at: orNull(v.snapshot_at, text),
    contents: orNull(v.contents, parseContents),
    step: orNull(v.step, (step) => {
      if (!isObject(step)) throw new Error("bad step");
      return {
        group: oneOf<FullExportGroup>(FULL_EXPORT_GROUPS, step.group),
        done: number(step.done),
        total: number(step.total),
      };
    }),
    progress: number(v.progress),
    finished_at: orNull(v.finished_at, text),
    failure: orNull(v.failure, (f) => oneOf(FULL_EXPORT_FAILURES, f)),
    needed_bytes: orNull(v.needed_bytes, number),
    byte_size: orNull(v.byte_size, number),
    expires_at: orNull(v.expires_at, text),
    file_deleted_at: orNull(v.file_deleted_at, text),
  };
}

function parsePage(v: unknown): FullExportPage {
  if (
    !isObject(v) ||
    !Array.isArray(v.earlier) ||
    typeof v.emails !== "boolean"
  )
    throw new Error("bad full export page");
  return {
    organisation: text(v.organisation),
    emails: v.emails,
    latest: orNull(v.latest, parseExport),
    earlier: v.earlier.map(parseExport),
    last_minutes: orNull(v.last_minutes, number),
  };
}

function parseContents(v: unknown): FullExportContents {
  if (!isObject(v)) throw new Error("bad contents");
  return Object.fromEntries(
    FULL_EXPORT_GROUPS.map((group) => [group, number(v[group])]),
  ) as FullExportContents;
}

function parseError(body: unknown): FullExportError | null {
  return isObject(body) &&
    (body.error === "not_found" || body.error === "bad_request")
    ? { error: body.error }
    : null;
}

/** A read a timer asks for doesn't keep the person signed in. */
export type AskedBy = "person" | "timer";

/**
 * How long to wait for an answer, so a stalled connection fails like any other.
 * A start is answered once Hum has fixed the moment and counted what it holds.
 */
const LIMITS_MS = { read: 15_000, start: 60_000 };

export interface FullExportApi {
  page(by: AskedBy): Promise<FullExportResult<FullExportPage>>;
  contents(by: AskedBy): Promise<FullExportResult<FullExportContents>>;
  /**
   * Starts the export that follows `after`, the newest one the person saw, or
   * null for none. Once another follows it, only answers with the page.
   */
  start(
    siteId: string,
    after: string | null,
  ): Promise<FullExportResult<FullExportPage>>;
}

export function createFullExportApi(
  fetchImpl: Fetch = humFetch,
  timerFetch: Fetch = automaticFetch,
  limits = LIMITS_MS,
): FullExportApi {
  const call = {
    person: createCaller(fetchImpl, parseError),
    timer: createCaller(timerFetch, parseError),
  };
  const root = "/api/full-exports";
  const read = () => ({
    method: "GET" as const,
    signal: AbortSignal.timeout(limits.read),
  });
  return {
    page: (by) => call[by](root, read(), parsePage),
    contents: (by) => call[by](`${root}/contents`, read(), parseContents),
    start: (siteId, after) =>
      call.person(
        root,
        {
          method: "POST",
          body: { site_id: siteId, after },
          signal: AbortSignal.timeout(limits.start),
        },
        parsePage,
      ),
  };
}

/** What a restore leaves for an Admin to do, in the order the page lists it. */
export const RESTORED_KINDS = [
  "webhooks",
  "automations",
  "agents",
  "invitations",
  "mail",
  "passwords",
  "ai",
] as const;
export type RestoredKind = (typeof RESTORED_KINDS)[number];
/** What is settled on one site's own page. */
export type LeftAtSite = "mail" | "ai" | "webhooks" | "automations";

/** The restore whose list is still open (#1487, Import rules 8 and 31). */
export interface Restored {
  id: string;
  organisation: string;
  /** The moment the export was made, and Hum went back to. */
  made_at: string;
  finished_at: string;
  records: number;
  files: number;
  remaining: Record<RestoredKind, number>;
  /** The sites these are left at, by site code. */
  sites: Record<LeftAtSite, string[]>;
}

export function instant(v: unknown): string {
  const iso = text(v);
  if (Number.isNaN(Date.parse(iso))) throw new Error("expected a time");
  return iso;
}
export function whole(v: unknown): number {
  if (!Number.isSafeInteger(v) || (v as number) < 0)
    throw new Error("expected a count");
  return v as number;
}

/** Different sites, one for each thing counted. */
function siteIds(v: unknown, count: unknown): string[] {
  const ids = differentSites(v);
  if (ids.length !== count) throw new Error("expected the counted sites");
  return ids;
}
/** Where the counted ones are: a site can have several, but never none. */
function sitesHolding(v: unknown, count: unknown): string[] {
  const ids = differentSites(v);
  if (ids.length > whole(count) || (ids.length === 0) !== (count === 0))
    throw new Error("expected the sites of what is counted");
  return ids;
}
function differentSites(v: unknown): string[] {
  if (!Array.isArray(v) || new Set(v).size !== v.length)
    throw new Error("expected different sites");
  return v.map((id) => {
    if (text(id) === "") throw new Error("expected a site");
    return id;
  });
}

function parseRestored(v: unknown): Restored | null {
  if (!isObject(v)) throw new Error("bad restore");
  return orNull(v.restored, (restored) => {
    if (
      !isObject(restored) ||
      !isObject(restored.remaining) ||
      !isObject(restored.sites)
    )
      throw new Error("bad restore");
    const { remaining, sites } = restored;
    return {
      id: text(restored.id),
      organisation: text(restored.organisation),
      made_at: instant(restored.made_at),
      finished_at: instant(restored.finished_at),
      records: whole(restored.records),
      files: whole(restored.files),
      remaining: Object.fromEntries(
        RESTORED_KINDS.map((kind) => [kind, whole(remaining[kind])]),
      ) as Record<RestoredKind, number>,
      sites: {
        mail: siteIds(sites.mail, remaining.mail),
        ai: siteIds(sites.ai, remaining.ai),
        webhooks: sitesHolding(sites.webhooks, remaining.webhooks),
        automations: sitesHolding(sites.automations, remaining.automations),
      },
    };
  });
}

export interface RestoredApi {
  /** Null when no restore has a list still open. */
  read(by: AskedBy): Promise<FullExportResult<Restored | null>>;
  close(id: string): Promise<FullExportResult<null>>;
}

export function createRestoredApi(
  fetchImpl: Fetch = humFetch,
  timerFetch: Fetch = automaticFetch,
): RestoredApi {
  const call = {
    person: createCaller(fetchImpl, parseError),
    timer: createCaller(timerFetch, parseError),
  };
  const root = "/api/full-exports/restored";
  const signal = () => AbortSignal.timeout(LIMITS_MS.read);
  return {
    read: (by) =>
      call[by](root, { method: "GET", signal: signal() }, parseRestored),
    close: (id) =>
      call.person(
        `${root}/close`,
        { method: "POST", body: { id }, signal: signal() },
        (body) => {
          if (!isObject(body) || body.ok !== true) throw new Error("not ok");
          return null;
        },
      ),
  };
}

/** Where the browser downloads a file from, with the person's own sign-in. */
export const fullExportFile = (id: string): string =>
  `/api/full-exports/${encodeURIComponent(id)}/file`;
