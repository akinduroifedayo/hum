import {
  type Pm,
  type PmOpenOrder,
  type PmOutcome,
  readPm,
  readPmOpenOrder,
  readPmOutcome,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { type PmApiError, parsePmApiError } from "./model.ts";

/**
 * PM setup over REST (#518): a save needs a connection, so it never goes
 * through the outbox. The phone's list and page read synced rows; `detail`
 * is only asked for after a refused save, to show Hum's current PM.
 */

export type PmAnswer<T> = Answer<T, PmApiError>;

export interface PmDetail {
  pm: Pm;
  outcomes: PmOutcome[];
  open: PmOpenOrder | null;
}

export interface PmsApi {
  detail(id: string): Promise<PmAnswer<PmDetail>>;
  create(body: Record<string, unknown>): Promise<PmAnswer<PmDetail>>;
  update(
    id: string,
    body: Record<string, unknown>,
  ): Promise<PmAnswer<PmDetail>>;
  /** The site default, read by anyone who may read PMs here. */
  readTolerance(): Promise<PmAnswer<number>>;
  /** The site default, Admin only (`Site settings`). */
  saveTolerance(share: number): Promise<PmAnswer<number>>;
}

export function parsePmDetail(body: unknown): PmDetail {
  const raw = (body ?? {}) as Record<string, unknown>;
  const pm = readPm(raw.pm);
  if (!pm) throw new Error("not a PM");
  return {
    pm,
    outcomes: Array.isArray(raw.outcomes)
      ? raw.outcomes.flatMap((row) => {
          const outcome = readPmOutcome(row);
          return outcome ? [outcome] : [];
        })
      : [],
    open: readPmOpenOrder(raw.open_work_order),
  };
}

function parseShare(body: unknown): number {
  const share = (body as { pm_tolerance_share?: unknown } | null)
    ?.pm_tolerance_share;
  if (typeof share !== "number") throw new Error("not a share");
  return share;
}

export function pmsApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): PmsApi {
  const call = apiCaller(baseUrl, parsePmApiError, options);
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  return {
    detail: (id) =>
      call(
        `${site}/pms/${encodeURIComponent(id)}`,
        { method: "GET", secret: true, token },
        parsePmDetail,
      ),
    create: (body) =>
      call(
        `${site}/pms`,
        { method: "POST", secret: true, token, body },
        parsePmDetail,
      ),
    update: (id, body) =>
      call(
        `${site}/pms/${encodeURIComponent(id)}`,
        { method: "PATCH", secret: true, token, body },
        parsePmDetail,
      ),
    readTolerance: () =>
      call(
        `${site}/pm-tolerance`,
        { method: "GET", secret: true, token },
        parseShare,
      ),
    saveTolerance: (share) =>
      call(
        `${site}/pm-tolerance`,
        {
          method: "PUT",
          secret: true,
          token,
          body: { pm_tolerance_share: share },
        },
        parseShare,
      ),
  };
}
