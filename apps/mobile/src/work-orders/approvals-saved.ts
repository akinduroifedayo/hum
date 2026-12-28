import { type WorkOrderApproval, workOrderApprovalOf } from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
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
    if (approval) {
      const prior = known.get(id);
      const same =
        approval.state === "rejected" &&
        !approval.started_before &&
        prior?.approval.state === "rejected" &&
        approval.id === prior.approval.id;
      next.set(id, {
        approval,
        read_at,
        ...(same && prior.seen && { seen: prior.seen }),
      });
    } else next.delete(id);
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
                ...(approval.state === "rejected" &&
                  !approval.started_before &&
                  (row.seen === "done" ||
                    (Array.isArray(row.seen) &&
                      row.seen.every((id) => typeof id === "string"))) && {
                    seen: row.seen,
                  }),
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
  seen(order: string, approval: string): void;
  connect(online: boolean): Promise<void>;
  /** Reads them again. A call during a read asks once more after it. */
  load(): void;
  /** On another site, person or session: a late answer changes nothing. */
  close(): void;
}

export function approvalsReader({
  read,
  reports,
  cache,
  now,
  onChange,
}: {
  read: () => Promise<Answer<ApprovalRead, unknown>>;
  reports?: {
    store: () => DeviceStore | null;
    send: ReturnType<typeof seenApi>;
  };
  cache: ApprovalsCache;
  now: () => Date;
  onChange: () => void;
}): ApprovalsReader {
  let known = cache.read();
  let reading = false;
  let again = false;
  let closed = false;
  let online = false;
  const sending = new Set<string>();
  const session = new AbortController();
  function mark(
    order: string,
    row: KnownApproval,
    seen: NonNullable<KnownApproval["seen"]>,
  ) {
    known = new Map(known).set(order, { ...row, seen });
    cache.save(known);
  }
  async function flush() {
    if (closed || !online || !reports) return;
    const store = reports.store();
    if (!store) return;
    const pending = [...known].filter(([, row]) => Array.isArray(row.seen));
    if (!pending.length) return;
    const ahead = new Set(
      store
        .outbox()
        .filter((e) => !e.receipt)
        .map((e) => e.change.change_id),
    );
    await Promise.all(
      pending.map(async ([order, { approval, seen }]) => {
        if (
          approval.state !== "rejected" ||
          !Array.isArray(seen) ||
          seen.some((id) => ahead.has(id)) ||
          sending.has(approval.id)
        )
          return;
        sending.add(approval.id);
        const done = await reports.send(approval.id, session.signal);
        sending.delete(approval.id);
        const row = known.get(order);
        if (
          !closed &&
          done &&
          row?.approval.state === "rejected" &&
          row.approval.id === approval.id
        )
          mark(order, row, "done");
      }),
    );
  }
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
    seen(order, id) {
      const row = known.get(order);
      if (
        closed ||
        row?.seen ||
        row?.approval.state !== "rejected" ||
        row.approval.id !== id ||
        row.approval.started_before
      )
        return;
      const store = reports?.store();
      if (!store) return;
      // Freeze the queue boundary now. Later edits mustn't delay this report.
      const before = store
        .outbox()
        .filter(
          ({ change, receipt }) =>
            !receipt &&
            (change.table === "work_order"
              ? change.record_id === order
              : (change.fields.work_order_id ??
                  store.record(change.table, change.record_id)?.data
                    .work_order_id) === order),
        );
      mark(
        order,
        row,
        before.map((e) => e.change.change_id),
      );
      void flush();
    },
    connect(value) {
      online = value;
      return flush();
    },
    load: () => void load(),
    close() {
      closed = true;
      session.abort();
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

/** Only a definitive answer retires a look. An expired session may recover. */
export function seenApi(
  { server, personId, siteId }: WeekPmsScope,
  token: string,
  options: ApiOptions = {},
) {
  const call = apiCaller(server, parseWeekError, options);
  return async (approval: string, signal: AbortSignal) => {
    const answer = await call(
      `/api/work-order-approvals/${encodeURIComponent(approval)}/seen`,
      {
        method: "POST",
        secret: true,
        token,
        signal,
        body: { person_id: personId, site_id: siteId },
      },
      (body) => isObject(body) && body.ok === true,
    );
    return answer.kind === "ok"
      ? answer.value
      : answer.kind === "refused" &&
          ["not_found", "role_refused"].includes(answer.error.error);
  };
}
