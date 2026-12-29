import {
  moveReasonProblem,
  type PmOutcome,
  type PmRow,
  type PmSkipTarget,
  type PmStatusReceipt,
  pmSkipBody,
  type ReasonProblem,
  readPmOutcome,
  readPmRow,
} from "@hum/session";
import type { Json, RefusalReason } from "@hum/sync";
import type { DeviceStore, SyncState } from "@hum/sync/device";
import type { DocumentsApi } from "../documents/api.ts";
import type { PmsApi } from "./api.ts";

/**
 * Asset PMs on the phone (#518). The phone reads the synced `pm` and
 * `pm_cycle_outcome` rows; setup saves through REST, and a skip is one
 * outbox command the server judges again when it arrives.
 */

const TABLE = "pm";
const OUTCOMES = "pm_cycle_outcome";

/** A skip this phone holds that Hum has not shown back in a pull yet. */
export interface PmPendingSkip {
  change_id: string;
  cycle_index: number;
  reason: string;
  paused: boolean;
}

export interface PmRefusal {
  change_id: string;
  reason: RefusalReason;
  detail: string | null;
}

/** What this phone holds of a PM's skip: a PM takes no other change from it. */
export interface PmSkipState {
  sync: SyncState;
  skip: PmPendingSkip | null;
  refusal: PmRefusal | null;
}

export interface PmNode extends PmSkipState {
  pm: PmRow;
  status?: PmStatusReceipt;
  /** Identity of the receiptless approval a new read can settle. */
  statusPending?: string;
  retryApproval?: string;
  /** It still has the meter it was made with, so every order's reading is on it. */
  firstMeter?: boolean;
}

function skipOf(
  changeId: string,
  fields: Record<string, Json>,
): PmPendingSkip | null {
  if (fields.kind !== "skip" || typeof fields.cycle_index !== "number")
    return null;
  return {
    change_id: changeId,
    cycle_index: fields.cycle_index,
    reason: typeof fields.reason === "string" ? fields.reason : "",
    paused: fields.because === "asset_not_in_service",
  };
}

/** A site's PM rows as `read` takes them, each with its skip's state. */
export function pmRecordsOf<P extends { id: string }>(
  store: DeviceStore,
  siteId: string,
  read: (row: Record<string, Json>) => P | null,
): (PmSkipState & { pm: P; ownFields: Readonly<Record<string, number>> })[] {
  const skips = new Map<string, PmPendingSkip>();
  for (const change of store.commandsShown(TABLE)) {
    if (change.site_id !== siteId) continue;
    const skip = skipOf(change.change_id, change.fields);
    if (skip) skips.set(change.record_id, skip);
  }
  return store.recordsWithSync(TABLE).flatMap(({ record, sync, refusal }) => {
    if (record.site_id !== siteId || record.data.deleted_at != null) return [];
    const pm = read({
      ...record.data,
      id: record.id,
      site_id: record.site_id,
      version: record.version,
    });
    if (!pm) return [];
    return [
      {
        pm,
        ownFields: record.field_versions,
        sync,
        skip:
          skips.get(pm.id) ??
          (refusal
            ? skipOf(refusal.change.change_id, refusal.change.fields)
            : null),
        refusal: refusal
          ? {
              change_id: refusal.change.change_id,
              reason: refusal.reason,
              detail: refusal.detail ?? null,
            }
          : null,
      },
    ];
  });
}

/** Bind a legacy read to the visible account and install at dispatch.
 * Only a request begun with this marker can retire it. Cached detail,
 * including detail shown again on reconnect, never passes through here. */
export function pmStatusReader(
  current: () => DeviceStore | null,
  site: string,
  origin: string | undefined,
  load: PmsApi["detail"],
  changed: () => void,
  loadDocument: DocumentsApi["detail"],
) {
  const active = () => {
    const store = current();
    return origin && store?.siteOrigin(site) === origin ? store : null;
  };
  return {
    beginApproval(
      id: string,
      seen?: number,
      target?: { document: string; id: string },
    ) {
      const store = active();
      if (!store || !origin) return;
      const finish = store.beginPmApproval(site, id, origin, seen, target);
      if (!finish) return;
      changed();
      return (
        result: "ambiguous" | "pending" | "unchanged" | PmStatusReceipt,
      ) => {
        if (active() !== store || !finish(result)) return false;
        changed();
        return true;
      };
    },
    async detail(id: string) {
      const store = active();
      const generation = store?.access().access;
      const pending = store
        ?.readablePmStatuses()
        .find((p) => p.site_id === site && p.id === id);
      let token = pending?.token;
      let answer = await load(id);
      if (pending?.file && store && answer.kind === "ok") {
        const { pm, instructions, install_id } = answer.value;
        if (
          pm.id !== id ||
          pm.site_id !== site ||
          (install_id !== undefined && install_id !== origin) ||
          active() !== store ||
          generation !== store.access().access
        )
          return answer;
        const issued = instructions.find(
          (row) =>
            row.document_id === pending.document &&
            row.safety &&
            row.approved_at,
        );
        if (!issued) return answer;
        if (issued.version_id !== pending.file) {
          // Verification fixes the number within this document. Under the
          // document lock Hum refuses older approvals once a newer one is
          // approved, and already-approved retries make no changes.
          const history = await loadDocument(issued.document_id);
          if (history.kind !== "ok") return answer;
          const document = history.value;
          const target = document.versions.find(
            (row) => row.id === pending.file,
          );
          if (
            document.id !== issued.document_id ||
            document.owner.kind !== "pm" ||
            document.owner.id !== id ||
            document.archived_at !== null ||
            !target ||
            target.number >= issued.number ||
            active() !== store ||
            generation !== store.access().access
          )
            return answer;
        }
        // Hum can read the PM before its issued instructions. Only a
        // subsequent request is guaranteed to see the committed switch.
        token = store.confirmPmApproval(pending.token);
        if (!token) return answer;
        changed();
        answer = await load(id);
      }
      if (origin && token && answer.kind === "ok") {
        const { pm, install_id } = answer.value;
        if (
          pm.id === id &&
          pm.site_id === site &&
          (install_id === undefined || install_id === origin) &&
          store &&
          active() === store &&
          generation === store.access().access &&
          store.settlePmStatus(
            {
              id,
              site_id: site,
              install_id: origin,
              version: pm.version,
              switched_off: pm.switched_off,
            },
            token,
          )
        )
          changed();
      }
      return answer;
    },
  };
}

export function pmNodesOf(store: DeviceStore, siteId: string): PmNode[] {
  const statuses = store.pmStatuses(siteId);
  const pending = new Map(
    store
      .pendingPmStatuses()
      .filter((p) => p.site_id === siteId)
      .map((p) => [p.id, p]),
  );
  return pmRecordsOf(store, siteId, readPmRow).map(({ ownFields, ...node }) => {
    const status = statuses.get(node.pm.id);
    return {
      ...node,
      ...(status && { status }),
      ...(pending.has(node.pm.id) && {
        statusPending: pending.get(node.pm.id)?.token,
        retryApproval: pending.get(node.pm.id)?.file ?? undefined,
      }),
      firstMeter: node.pm.meter_id !== null && ownFields.meter_id === undefined,
    };
  });
}

/** Ended cycles at a site, each naming its work order when the phone holds it. */
export function pmOutcomesOf(store: DeviceStore, siteId: string): PmOutcome[] {
  return store.records(OUTCOMES).flatMap((row) => {
    if (row.site_id !== siteId) return [];
    const orderId = row.data.work_order_id;
    const code =
      typeof orderId === "string"
        ? store.record("work_order", orderId)?.data.code
        : null;
    const outcome = readPmOutcome({
      ...row.data,
      id: row.id,
      work_order_code: typeof code === "string" ? code : null,
    });
    return outcome ? [outcome] : [];
  });
}

/** The site's default on-time share, or null before the site row arrives. */
export function sitePmShare(store: DeviceStore, siteId: string): number | null {
  const share = store.record("site", siteId)?.data.pm_tolerance_share;
  const n = typeof share === "string" ? Number(share) : share;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

export type PmSkipResult =
  | { ok: true; change_id: string }
  | { ok: false; problem: ReasonProblem | "pm_missing" };

export function skipPmCycle(
  store: DeviceStore,
  pmId: string,
  target: Pick<PmSkipTarget, "cycle_index" | "pausedBy">,
  reason: string,
  becausePaused: boolean,
): PmSkipResult {
  const problem = moveReasonProblem(reason);
  if (problem) return { ok: false, problem };
  if (!store.record(TABLE, pmId)) return { ok: false, problem: "pm_missing" };
  const change_id = store.command(TABLE, pmId, {
    kind: "skip",
    ...pmSkipBody(target, reason, becausePaused),
  });
  return { ok: true, change_id };
}

/** `Undo`: takes back a skip that hasn't started uploading. */
export function withdrawSkip(store: DeviceStore, changeId: string): boolean {
  return store.withdraw(changeId);
}

/** `Discard`: drops a skip Hum refused; the cycle stays as Hum has it. */
export function discardSkip(store: DeviceStore, changeId: string): void {
  store.discard(changeId);
}
