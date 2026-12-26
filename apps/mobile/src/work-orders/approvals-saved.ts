import { type WorkOrderApproval, workOrderApprovalOf } from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { automaticReads, humFetch } from "../auth/server.ts";
import { storeFileName } from "../sync/person-store.ts";
import type { KnownApproval, KnownApprovals } from "./store.ts";
import { parseWeekError, type WeekError as ReadError } from "./week-api.ts";
import type { WeekPmsFile, WeekPmsScope } from "./week-pms-saved.ts";

/**
 * The approvals that wait at a site, as Hum last gave them (#1521). They are
 * not in sync, so the phone reads them with the site's work orders and keeps
 * them to hold a start with no signal (Approval rule 7).
 */

/** What one read says: an approval, or null where Hum says there is none. */
export type ApprovalRead = ReadonlyMap<string, WorkOrderApproval | null>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isTime = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) &&
  !Number.isNaN(Date.parse(value));

/** Omit malformed answers so they cannot replace a known stop. */
function approvalIn(value: unknown, orderId: string): WorkOrderApproval | null {
  if (!isObject(value)) return null;
  const approval = workOrderApprovalOf(value);
  if (!approval || approval.state !== value.state) return null;
  switch (approval.state) {
    case "held":
      return approval;
    case "waiting":
      return isTime(approval.asked_at) &&
        isObject(value.waits_for) &&
        value.waits_for.kind === approval.waits_for.kind
        ? approval
        : null;
    default: {
      const d = approval.decided;
      return d.approval_id === approval.id &&
        d.work_order_id === orderId &&
        isTime(d.at) &&
        d.started_before === approval.started_before &&
        (d.decision === "approved" ? d.reason === null : !!d.reason?.trim())
        ? approval
        : null;
    }
  }
}

/**
 * Reads the raw answer: `workOrderOf` turns an approval it can't read into
 * null, the same as Hum's own null. Here a missing or unreadable one is left
 * out, so it never clears a start the phone already holds.
 */
export function approvalsRead(body: unknown): ApprovalRead {
  if (!isObject(body) || !Array.isArray(body.work_orders))
    throw new Error("not the site's work orders");
  const read = new Map<string, WorkOrderApproval | null>();
  for (const order of body.work_orders) {
    if (!isObject(order) || typeof order.id !== "string") continue;
    const approval = approvalIn(order.approval, order.id);
    if (approval || order.approval === null) read.set(order.id, approval);
  }
  return read;
}

export function withRead(
  known: KnownApprovals,
  read: ApprovalRead,
  read_at: string,
): KnownApprovals {
  const next = new Map(known);
  for (const [id, approval] of read)
    if (approval) next.set(id, { approval, read_at });
    else next.delete(id);
  return next;
}

export interface ApprovalsCache {
  read(): KnownApprovals;
  save(known: KnownApprovals): void;
}

export function approvalsFileName(server: string, personId: string): string {
  return storeFileName(server, personId).replace(
    /^hum-sync-/,
    "hum-approvals-",
  );
}

/**
 * One file per server and person. `clear` deletes it on sign-out; a cache made
 * before that saves nothing more, so a late answer can't bring it back.
 */
export function approvalsShelf(open: (fileName: string) => WeekPmsFile | null) {
  const cleared = new Map<string, number>();
  return {
    cache({ server, personId, siteId }: WeekPmsScope): ApprovalsCache {
      const name = approvalsFileName(server, personId);
      const since = cleared.get(name) ?? 0;
      const key = `approvals:${siteId}`;
      return {
        read() {
          const known = new Map<string, KnownApproval>();
          let saved: unknown;
          try {
            saved = JSON.parse(open(name)?.get(key) ?? "null");
          } catch {
            return known;
          }
          if (
            !isObject(saved) ||
            saved.server !== server ||
            saved.personId !== personId ||
            saved.siteId !== siteId ||
            !Array.isArray(saved.approvals)
          )
            return known;
          for (const row of saved.approvals) {
            if (!isObject(row) || typeof row.id !== "string") continue;
            const approval = approvalIn(row.approval, row.id);
            // Without a time it can use, the hold stands and shows none.
            if (approval)
              known.set(row.id, {
                approval,
                read_at: isTime(row.read_at) ? row.read_at : null,
              });
          }
          return known;
        },
        save(known) {
          if ((cleared.get(name) ?? 0) !== since) return;
          const approvals = [...known].map(([id, row]) => ({ id, ...row }));
          open(name)?.set(
            key,
            JSON.stringify({ server, personId, siteId, approvals }),
          );
        },
      };
    },
    clear(server: string, personId: string) {
      const name = approvalsFileName(server, personId);
      cleared.set(name, (cleared.get(name) ?? 0) + 1);
      open(name)?.clear();
    },
  };
}

export interface ApprovalsReader {
  known(): KnownApprovals;
  /** Reads them again. A call during a read asks once more after it. */
  load(): void;
  /** On another site, person or session: a late answer changes nothing. */
  close(): void;
}

export function approvalsReader({
  read,
  cache,
  now,
  onChange,
}: {
  read: () => Promise<Answer<ApprovalRead, unknown>>;
  cache: ApprovalsCache;
  now: () => Date;
  onChange: () => void;
}): ApprovalsReader {
  let known = cache.read();
  let reading = false;
  let again = false;
  let closed = false;
  const load = async () => {
    if (closed) return;
    if (reading) {
      again = true;
      return;
    }
    reading = true;
    // When it was asked: what changed since may not be in the answer.
    const asked = now().toISOString();
    const answer = await read();
    reading = false;
    if (closed) return;
    if (answer.kind === "ok") {
      known = withRead(known, answer.value, asked);
      cache.save(known);
      onChange();
    }
    if (again) {
      again = false;
      void load();
    }
  };
  return {
    known: () => known,
    load: () => void load(),
    close() {
      closed = true;
    },
  };
}

/** The site's work orders, read only for their approvals. */
export function approvalsApi(
  server: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): () => Promise<Answer<ApprovalRead, ReadError>> {
  // Each sync asks this, not a person, so it tells nobody of a rejection.
  const call = apiCaller(server, parseWeekError, {
    ...options,
    fetch: automaticReads(options.fetch ?? humFetch),
  });
  return () =>
    call(
      `/api/sites/${encodeURIComponent(siteId)}/work-orders`,
      { method: "GET", secret: true, token },
      approvalsRead,
    );
}
