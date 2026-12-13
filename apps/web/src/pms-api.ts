import {
  type Pm,
  type PmOpenOrder,
  type PmOutcome,
  pmHistory,
  readPm,
  readPmOpenOrder,
  readPmOutcome,
} from "@hum/session";
import { createCaller, type Fetch, humFetch, type Result } from "./api-call.ts";

/** A refusal from the PM routes; a field refusal names its field. */
export interface PmError {
  error: string;
  field?: string;
}

export type PmResult<T> = Result<T, PmError>;

/** The PM version an open order and the page name (#521 adds its history). */
export interface PmVersion {
  number: number;
  created_at: string | null;
  created_by_name: string | null;
}

/** `GET /pms/:id`, and what a save or skip answers. */
export interface PmDetail {
  pm: Pm;
  version: PmVersion | null;
  /** Newest cycle first. */
  outcomes: PmOutcome[];
  open: PmOpenOrder | null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function versionOf(value: unknown): PmVersion | null {
  if (!isObject(value) || typeof value.number !== "number") return null;
  return {
    number: value.number,
    created_at: typeof value.created_at === "string" ? value.created_at : null,
    created_by_name:
      typeof value.created_by_name === "string" ? value.created_by_name : null,
  };
}

export function readPmDetail(body: unknown): PmDetail {
  if (!isObject(body)) throw new Error("pm");
  const pm = readPm(body.pm);
  if (!pm || !Array.isArray(body.outcomes)) throw new Error("pm");
  const outcomes = body.outcomes.map(readPmOutcome);
  if (outcomes.some((o) => o === null)) throw new Error("pm outcome");
  return {
    pm,
    version: versionOf(body.version),
    outcomes: pmHistory(outcomes as PmOutcome[]),
    open:
      body.open_work_order == null
        ? null
        : readPmOpenOrder(body.open_work_order),
  };
}

export function readPmList(body: unknown): Pm[] {
  if (!isObject(body) || !Array.isArray(body.pms)) throw new Error("pms");
  const pms = body.pms.map(readPm);
  if (pms.some((p) => p === null)) throw new Error("pm row");
  return pms as Pm[];
}

function shareOf(body: unknown): number {
  const share = isObject(body) ? Number(body.pm_tolerance_share) : Number.NaN;
  if (!Number.isFinite(share)) throw new Error("pm tolerance");
  return share;
}

export function createPmsApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, (body) =>
    isObject(body) && typeof body.error === "string"
      ? {
          error: body.error,
          ...(typeof body.field === "string" && { field: body.field }),
        }
      : null,
  );
  const pms = (site: string) => `/api/sites/${encodeURIComponent(site)}/pms`;
  const pm = (site: string, id: string) =>
    `${pms(site)}/${encodeURIComponent(id)}`;
  const tolerance = (site: string) =>
    `/api/sites/${encodeURIComponent(site)}/pm-tolerance`;
  return {
    list: (site: string) => call(pms(site), { method: "GET" }, readPmList),
    detail: (site: string, id: string) =>
      call(pm(site, id), { method: "GET" }, readPmDetail),
    /** Creates a PM (`id` null) or saves an edit; answers the saved PM. */
    save: (site: string, id: string | null, body: Record<string, unknown>) =>
      call(
        id ? pm(site, id) : pms(site),
        { method: id ? "PATCH" : "POST", body },
        readPmDetail,
      ),
    skip: (site: string, id: string, body: Record<string, unknown>) =>
      call(`${pm(site, id)}/skip`, { method: "POST", body }, readPmDetail),
    tolerance: (site: string) =>
      call(tolerance(site), { method: "GET" }, shareOf),
    saveTolerance: (site: string, share: number) =>
      call(
        tolerance(site),
        { method: "PUT", body: { pm_tolerance_share: share } },
        shareOf,
      ),
  };
}

export type PmsApi = ReturnType<typeof createPmsApi>;
