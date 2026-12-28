import {
  dayLabel,
  dayWithYear,
  moveReasonProblem,
  type PmControlRefusal,
  type PmPausedBy,
  type PmRow,
  type PmRowOpenOrder,
  type PmStaleRow,
  type PmSwitchMove,
  type PmView,
  type PmWords,
  pmControlRefusal,
  pmControlRefusalText,
  pmControlText,
  pmOrderFlagText,
  pmPointsText,
  pmRowOpenOrderOf,
  pmStaleText,
  pmSwitchConfirm,
  pmSwitchedText,
  type ReasonProblem,
  type WorkOrder,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { PmDetail } from "./api.ts";
import { pmCopy } from "./copy.ts";
import { pointFormat } from "./meter-page.ts";
import type { PmApiError, PmFacts } from "./model.ts";
import type { PmNode } from "./store.ts";

/** Keep attention rows and links to existing orders, but never offer
 * Raise from an older copy after an approval or switch. */
export function withCurrentStatus(
  rows: readonly PmStaleRow[],
  nodes: readonly PmNode[],
): (PmStaleRow & { statusPending?: boolean })[] {
  const current = new Map(nodes.map((node) => [node.pm.id, node]));
  return rows.map((row) => {
    const node = current.get(row.pm.id);
    if (node?.statusPending)
      return {
        ...row,
        statusPending: true,
        action:
          row.action.kind === "raise" ? { kind: "none" as const } : row.action,
      };
    const latest = node?.status ?? node?.pm;
    if (!latest || latest.version <= row.pm.version) return row;
    return {
      ...row,
      state:
        row.state === "on" || row.state === "switched_off"
          ? latest.switched_off
            ? "switched_off"
            : "on"
          : row.state,
      action: row.action.kind === "raise" ? { kind: "none" } : row.action,
    };
  });
}

export const staleKey = (siteId: string) => `pms:${siteId}`;

type SignedOut = "signed_out" | "session_ended";
type ControlAnswer<T> = Answer<T, PmApiError>;

export type PmControlOutcome<T, F> =
  | { kind: "done"; value: T }
  | { kind: "happened"; fresh: F }
  | { kind: "refused"; refusal: PmControlRefusal; fresh: F | null }
  | { kind: "uncertain"; fresh: F | null }
  | { kind: "reason"; problem: ReasonProblem }
  | { kind: "access"; fresh: F | null }
  | { kind: "signed_out"; error: SignedOut }
  | { kind: "failed" };

function signedOut(answer: ControlAnswer<unknown>) {
  if (answer.kind !== "refused") return null;
  const { error } = answer.error;
  return error === "signed_out" || error === "session_ended"
    ? { kind: "signed_out" as const, error: error as SignedOut }
    : null;
}

/** Never resends: a write whose answer was lost may have gone through. */
export async function runPmControl<T, F>(write: {
  send: () => Promise<ControlAnswer<T>>;
  reread: () => Promise<ControlAnswer<F>>;
  happened: (fresh: F) => boolean;
}): Promise<PmControlOutcome<T, F>> {
  const answer = await write.send();
  if (answer.kind === "ok") return { kind: "done", value: answer.value };
  const out = signedOut(answer);
  if (out) return out;

  const code = answer.kind === "refused" ? answer.error.error : null;
  const refusal = code === null ? null : pmControlRefusal(code);
  const access = code === "role_refused" || code === "not_found";
  if (answer.kind === "refused" && !refusal && !access) {
    const { field, problem } = answer.error;
    return field === "reason" && (problem === "blank" || problem === "too_long")
      ? { kind: "reason", problem }
      : { kind: "failed" };
  }

  const again = await write.reread();
  const lost = signedOut(again);
  if (lost) return lost;
  const fresh = again.kind === "ok" ? again.value : null;
  if (refusal) return { kind: "refused", refusal, fresh };
  if (access) return { kind: "access", fresh };
  return fresh !== null && write.happened(fresh)
    ? { kind: "happened", fresh }
    : { kind: "uncertain", fresh };
}

export interface PmOrderLink {
  id: string;
  code: string | null;
}

export interface PmControlNotice {
  text: string;
  order: PmOrderLink | null;
  closeOnly: boolean;
}

export function pmControlNotice<F>(
  outcome: PmControlOutcome<unknown, F>,
  orderOf: (fresh: F) => PmOrderLink | null,
): PmControlNotice | null {
  switch (outcome.kind) {
    case "refused":
      return {
        text: pmControlRefusalText(outcome.refusal),
        order: outcome.fresh === null ? null : orderOf(outcome.fresh),
        closeOnly: true,
      };
    case "uncertain":
      return {
        text:
          outcome.fresh === null
            ? pmCopy.uncertainUnread
            : pmControlText.uncertain(),
        order: outcome.fresh === null ? null : orderOf(outcome.fresh),
        closeOnly: false,
      };
    case "failed":
      return { text: pmControlText.failed(), order: null, closeOnly: false };
    default:
      return null;
  }
}

export function switchReason(
  typed: string,
): { ok: true; reason: string } | { ok: false; problem: ReasonProblem } {
  const problem = moveReasonProblem(typed);
  return problem ? { ok: false, problem } : { ok: true, reason: typed.trim() };
}

export const reasonProblemText = (problem: ReasonProblem) =>
  problem === "blank"
    ? pmControlText.reasonBlank()
    : pmControlText.reasonTooLong();

export function switchConfirm(
  move: PmSwitchMove,
  view: PmView<PmRow>,
): { title: string; body: string[] } {
  const { open } = view;
  return pmSwitchConfirm(move, {
    order: open
      ? {
          code: open.code,
          status: open.status,
          due:
            pmPointsText(open, pointFormat(view.pm.meter?.unit ?? null)) ?? "",
        }
      : null,
    pausedBy: view.pausedBy,
    startsToday: view.pm.start_on_chosen === false,
  });
}

const pausedBy = (state: string | undefined): PmPausedBy | null =>
  state === "out_of_service" || state === "in_storage" ? state : null;

export const switchedText = (move: PmSwitchMove, pm: PmRow) =>
  pmSwitchedText(move, {
    pausedBy: pausedBy(pm.asset_state),
    next: pmPointsText(
      { due_on: pm.next_due_on, due_reading: pm.next_due_reading },
      pointFormat(pm.meter?.unit ?? null),
    ),
  });

/**
 * The server's newer copies over the synced rows, until the pull brings the
 * same version. The asset's state stays the synced one: it changes without
 * the PM's version moving.
 */
export function withAnswers(
  nodes: readonly PmNode[],
  answers: ReadonlyMap<string, PmRow>,
): readonly PmNode[] {
  if (answers.size === 0) return nodes;
  return nodes.map((node) => {
    const answer = answers.get(node.pm.id);
    if (!answer || answer.version <= node.pm.version) return node;
    const { state: _, ...pm } = answer;
    return { ...node, pm };
  });
}

/** A late read never takes the place of a newer answer, such as a switch-on since. */
export const keepNewest = (
  answers: ReadonlyMap<string, PmRow>,
  pm: PmRow,
): ReadonlyMap<string, PmRow> =>
  (answers.get(pm.id)?.version ?? 0) > pm.version
    ? answers
    : new Map(answers).set(pm.id, pm);

export const syncMark = ({
  nodes,
  orders,
}: Pick<PmFacts, "nodes" | "orders">) =>
  [
    "held",
    ...nodes.map(({ pm }) => `${pm.id}:${pm.version}`),
    ...orders.flatMap((o) =>
      o.pm || o.pm_meter ? [`${o.id}:${o.status}`] : [],
    ),
  ].join();

export function mergePm(
  rows: readonly PmRow[],
  pm: PmRow,
  open?: PmRowOpenOrder | null,
): PmRow[] {
  return rows.map((row) =>
    row.id === pm.id && row.version <= pm.version
      ? { ...row, ...pm, ...(open !== undefined && { open_work_order: open }) }
      : row,
  );
}

export const openOrderIn = (
  rows: readonly PmRow[],
  pmId: string,
): PmOrderLink | null =>
  rows.find((row) => row.id === pmId)?.open_work_order ?? null;

export const openOrderOf = (detail: PmDetail): PmOrderLink | null =>
  detail.open;

export function staleLine({ pm }: PmStaleRow, today: string): string {
  const day = pm.last_completed_on;
  return [
    pm.code,
    pm.asset_name,
    day
      ? pmStaleText.lastDone(
          day.slice(0, 4) === today.slice(0, 4)
            ? dayLabel(day)
            : dayWithYear(day),
        )
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function orderFlag(
  order: WorkOrder,
  pms: readonly PmRow[],
  assetState: string | undefined,
): PmWords | null {
  const by = pausedBy(assetState);
  const pm = pms.find((p) => p.id === (order.pm?.id ?? order.pm_meter?.pm_id));
  return by && pm && pmRowOpenOrderOf(pm, [order]) ? pmOrderFlagText(by) : null;
}
