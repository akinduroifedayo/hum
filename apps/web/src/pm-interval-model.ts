import { t as sessionText } from "@hum/i18n/session";
import { t } from "@hum/i18n/web";
import {
  type IntervalDecisionRefusal,
  type IntervalNextDue,
  type IntervalProposalView,
  intervalNextDueOf,
  intervalNoLongerApplies,
  PM_DEFAULT_SHARE,
  siteToday,
} from "@hum/session";
import {
  pmContentsFailure,
  pmContentsProblemText,
} from "./pm-contents-model.ts";
import type {
  IntervalDecisionResult,
  PmAnswer,
  PmDetail,
  PmResult,
} from "./pms-api.ts";
import { pmDetailView } from "./pms-model.ts";

const SIGNED_OUT = ["signed_out", "session_ended", "access_ended"];
const NO_CARD = [...SIGNED_OUT, "role_refused", "not_found"];

export type IntervalCard =
  | { kind: "none" }
  | { kind: "failed" }
  | { kind: "offline"; proposal: IntervalProposalView; mayDecide: boolean }
  | { kind: "card"; proposal: IntervalProposalView; mayDecide: boolean };

export function intervalCard(at: {
  /** Undefined until a read answers; null when nothing waits. */
  saved: IntervalProposalView | null | undefined;
  failed: string | null;
  retrying: boolean;
  online: boolean;
  mayBuild: boolean;
  deniedId: string | null;
}): IntervalCard {
  const { saved: proposal, failed, online } = at;
  if (proposal === null) return { kind: "none" };
  if (proposal === undefined) {
    if (!online || (failed !== null && NO_CARD.includes(failed)))
      return { kind: "none" };
    return { kind: failed !== null || at.retrying ? "failed" : "none" };
  }
  return {
    kind: online ? "card" : "offline",
    proposal,
    mayDecide:
      proposal.may_decide && at.mayBuild && at.deniedId !== proposal.id,
  };
}

export function intervalNextDueAt(
  proposal: IntervalProposalView,
  detail: PmDetail,
  at: { now: Date; timeZone: string; siteShare: number | null },
): IntervalNextDue | null {
  const { pm, outcomes, open } = detail;
  return intervalNextDueOf(proposal, {
    // Detail resolves the actual order. A saved schedule may still carry the
    // due point of a closed order, which only the list needs as a hint.
    pm: open ? pm : { ...pm, open_due_on: null, open_due_reading: null },
    today: siteToday(at.now, at.timeZone),
    siteShare: at.siteShare ?? pm.effective_tolerance_share ?? PM_DEFAULT_SHARE,
    assetState: pm.asset_state ?? "in_service",
    state: pmDetailView(detail).state,
    open,
    meter: pm.meter ?? null,
    lastDue: outcomes.reduce<string | null>(
      (latest, { due_on }) =>
        due_on && (latest === null || due_on > latest) ? due_on : latest,
      null,
    ),
  });
}

export interface IntervalReads {
  detail: () => Promise<PmResult<PmAnswer>>;
  proposal: () => Promise<PmResult<IntervalProposalView | null>>;
}

export type IntervalDecision = "approve" | "dismiss";

export type IntervalDecided =
  /** The PM as it is now; null when a dismissal left it as it was. */
  | { kind: "done"; detail: PmAnswer | null }
  | { kind: "refused"; refusal: IntervalDecisionRefusal }
  | { kind: "signed_out" }
  /** The answer never came. `read` is false when the proposal couldn't be read again. */
  | { kind: "lost"; read: boolean }
  | { kind: "failed" };

function approved(
  proposal: IntervalProposalView,
  { pm, version }: PmAnswer,
): boolean {
  return (
    version !== null &&
    version.number >= proposal.next_version &&
    (proposal.to_interval_days === null ||
      pm.interval_days === proposal.to_interval_days) &&
    (proposal.to_meter_interval === null ||
      pm.meter_interval === proposal.to_meter_interval)
  );
}

async function readAgain(
  decision: IntervalDecision,
  proposal: IntervalProposalView,
  reads: IntervalReads,
): Promise<IntervalDecided> {
  const [detail, waiting] = await Promise.all([
    reads.detail(),
    reads.proposal(),
  ]);
  for (const result of [detail, waiting]) {
    if (result.ok) continue;
    const { error } = result.error;
    if (SIGNED_OUT.includes(error)) return { kind: "signed_out" };
    if (NO_CARD.includes(error))
      return { kind: "refused", refusal: { kind: "gone" } };
  }
  if (!detail.ok || !waiting.ok) return { kind: "lost", read: false };
  if (waiting.value?.id === proposal.id) return { kind: "lost", read: true };
  const happened =
    decision === "approve"
      ? approved(proposal, detail.value)
      : detail.value.version?.number === proposal.version;
  return happened
    ? { kind: "done", detail: detail.value }
    : { kind: "refused", refusal: { kind: "gone" } };
}

const LOST_STATUS = [408, 502, 504];

/**
 * Never resends by itself: a decision whose answer was lost may have gone
 * through. After one, the next try reads the proposal before it sends.
 */
export async function runIntervalDecision({
  decision,
  proposal,
  unread,
  send,
  reads,
}: {
  decision: IntervalDecision;
  proposal: IntervalProposalView;
  /** The last try was lost and the proposal wasn't read since. */
  unread: boolean;
  send: () => Promise<IntervalDecisionResult<PmDetail | null>>;
  reads: IntervalReads;
}): Promise<IntervalDecided> {
  if (unread) {
    const now = await readAgain(decision, proposal, reads);
    if (now.kind !== "lost" || !now.read) return now;
  }
  const result = await send();
  if (result.ok) return { kind: "done", detail: result.value };
  const { error } = result;
  switch (error.error) {
    case "refused":
      return { kind: "refused", refusal: error.refusal };
    case "signed_out":
      return { kind: "signed_out" };
    case "no_connection":
      return readAgain(decision, proposal, reads);
    case "server_error":
      return error.status < 300 || LOST_STATUS.includes(error.status)
        ? readAgain(decision, proposal, reads)
        : { kind: "failed" };
  }
}

export interface IntervalNotice {
  title: string;
  body: string | null;
}

export function intervalNotice(
  refusal: Extract<
    IntervalDecisionRefusal,
    { kind: "pm_changed" | "decided" | "gone" }
  >,
  timeZone: string,
): IntervalNotice {
  if (refusal.kind !== "gone")
    return intervalNoLongerApplies(refusal, timeZone);
  return {
    title: sessionText("session.pm-interval-proposal.noLongerApplies.title"),
    body: null,
  };
}

export function intervalRefusedText(
  refusal: Extract<IntervalDecisionRefusal, { kind: "pm_refused" }>,
): string {
  if (refusal.error === "pm_asset_retired")
    return t("web.pms.assetRetiredSave");
  const contents = pmContentsFailure(refusal);
  return contents
    ? pmContentsProblemText(contents)
    : t("web.pms.saveFailedTitle");
}
