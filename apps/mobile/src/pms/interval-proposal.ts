import { t } from "@hum/i18n/mobile";
import {
  type IntervalDecisionRefusal,
  type IntervalEvidence,
  type IntervalNextDue,
  type IntervalProposalView,
  type IntervalShortRow,
  intervalNextDueOf,
  intervalNoLongerApplies,
  PM_DEFAULT_SHARE,
  pmControlText,
  type ReasonProblem,
} from "@hum/session";
import type { SheetOption } from "../asset-types/ui";
import type {
  PmDetail,
  PmIntervalAnswer,
  PmIntervalWaiting,
  PmsApi,
} from "./api.ts";
import type { PmReadCache, RemoteView } from "./contents.ts";
import { pmCopy } from "./copy.ts";
import {
  lastRecordedDue,
  type PmEntry,
  type PmFacts,
  pmSaveFailure,
} from "./model.ts";

export const intervalKey = (pm: { id: string; version: number }) =>
  `interval:${pm.id}:${pm.version}`;

export type IntervalCardView =
  | { kind: "none" }
  | { kind: "failed" }
  | { kind: "offline"; proposal: IntervalProposalView }
  | { kind: "waiting"; proposal: IntervalProposalView };

export function intervalCardView(
  view: RemoteView<PmIntervalWaiting>,
  online: boolean,
): IntervalCardView {
  if (view.kind === "failed") return { kind: "failed" };
  if (view.kind !== "ready" && view.kind !== "cached") return { kind: "none" };
  if (view.kind === "cached" && online) return { kind: "failed" };
  const { proposal } = view.value;
  if (!proposal) return { kind: "none" };
  return { kind: online ? "waiting" : "offline", proposal };
}

export function intervalNextDue(
  proposal: IntervalProposalView,
  entry: PmEntry,
  data: { today: string; facts: Pick<PmFacts, "siteShare"> },
): IntervalNextDue | null {
  return intervalNextDueOf(proposal, {
    pm: entry.view.pm,
    today: data.today,
    siteShare: data.facts.siteShare ?? PM_DEFAULT_SHARE,
    assetState: entry.asset.state,
    state: entry.view.state,
    open: entry.open,
    meter: entry.view.pm.meter ?? null,
    lastDue: lastRecordedDue(entry.history),
  });
}

/** `Checklist results · 4`; no count on a row with nothing to open. */
export const intervalRowLabel = ({ label, count }: IntervalShortRow) =>
  count > 0 ? `${label} · ${count.toLocaleString("en-US")}` : label;

export function intervalRecordOptions(
  row: IntervalShortRow,
  evidence: Pick<IntervalEvidence, "work_orders">,
): SheetOption[] {
  return row.records.map(({ id, code }) => {
    const order =
      row.kind === "work_orders"
        ? evidence.work_orders.find((o) => o.id === id)
        : undefined;
    return {
      id,
      label: code ?? pmCopy.openWorkOrder,
      ...(order && { detail: order.title }),
    };
  });
}

export const intervalFoot = (
  proposal: Pick<IntervalProposalView, "next_version">,
) => t("mobile.pms.interval.foot", { version: proposal.next_version });

export type IntervalMove =
  | { kind: "approve" }
  | { kind: "dismiss"; reason: string };

export type IntervalDecided =
  | { kind: "approved"; detail: PmDetail }
  | { kind: "dismissed" }
  /** Nothing was saved and the card goes: its reason, when Hum gave one. */
  | { kind: "no_longer"; title: string; body: string | null }
  /** The card stays without its buttons. */
  | { kind: "not_allowed" }
  | { kind: "reason"; problem: ReasonProblem }
  /** The sheet stays open with this note. */
  | { kind: "note"; text: string }
  | { kind: "signed_out"; error: "signed_out" | "session_ended" };

function refusedText(
  refusal: Extract<IntervalDecisionRefusal, { kind: "pm_refused" }>,
): string {
  const failure = pmSaveFailure({ kind: "refused", error: refusal });
  switch (failure.kind) {
    case "retired":
      return pmCopy.retired;
    case "field":
      return pmCopy.fieldRefused;
    case "contents":
      return failure.refusal.field === "checklist"
        ? pmCopy.checklistProblem
        : pmCopy.partsProblem;
    default:
      return pmControlText.failed();
  }
}

function noLonger(
  refusal: Extract<IntervalDecisionRefusal, { kind: "pm_changed" | "decided" }>,
  timeZone: string,
): IntervalDecided {
  return { kind: "no_longer", ...intervalNoLongerApplies(refusal, timeZone) };
}

const goneWords = () =>
  intervalNoLongerApplies(
    { kind: "decided", state: "dismissed", by: null, at: null },
    "UTC",
  ).title;

/** Never resends: a decision whose answer was lost may have gone through. */
export async function decideInterval({
  api,
  proposal,
  move,
  timeZone,
}: {
  api: Pick<
    PmsApi,
    "approveInterval" | "dismissInterval" | "intervalProposal" | "detail"
  >;
  proposal: IntervalProposalView;
  move: IntervalMove;
  timeZone: string;
}): Promise<IntervalDecided> {
  const { id, pm_id } = proposal;
  let answer: PmIntervalAnswer<unknown>;
  if (move.kind === "approve") {
    const approved = await api.approveInterval(pm_id, id);
    if (approved.kind === "ok")
      return { kind: "approved", detail: approved.value };
    answer = approved;
  } else {
    answer = await api.dismissInterval(pm_id, id, move.reason);
    if (answer.kind === "ok") return { kind: "dismissed" };
  }
  if (answer.kind === "refused") {
    const { error, refusal } = answer.error;
    if (error === "signed_out" || error === "session_ended")
      return { kind: "signed_out", error };
    switch (refusal?.kind) {
      case "pm_changed":
      case "decided":
        return noLonger(refusal, timeZone);
      case "gone":
        return { kind: "no_longer", title: goneWords(), body: null };
      case "not_allowed":
      case "reason":
        return refusal;
      case "pm_refused":
        return { kind: "note", text: refusedText(refusal) };
      default:
        return { kind: "note", text: pmControlText.failed() };
    }
  }

  const [waiting, detail] = await Promise.all([
    api.intervalProposal(pm_id),
    api.detail(pm_id),
  ]);
  if (waiting.kind !== "ok" || detail.kind !== "ok")
    return { kind: "note", text: pmCopy.uncertainUnread };
  if (waiting.value.proposal?.id === id)
    return { kind: "note", text: pmControlText.failed() };
  const version = detail.value.version;
  if (move.kind === "approve")
    return version?.number === proposal.next_version &&
      version.interval_proposal
      ? { kind: "approved", detail: detail.value }
      : { kind: "no_longer", title: goneWords(), body: null };
  return version?.number === proposal.version
    ? { kind: "dismissed" }
    : { kind: "no_longer", title: goneWords(), body: null };
}

export function keepDecided(
  reads: PmReadCache,
  key: string,
  decided: IntervalDecided,
  proposal: IntervalProposalView,
): void {
  switch (decided.kind) {
    case "approved":
    case "dismissed":
    case "no_longer":
      reads.put<PmIntervalWaiting>(key, { proposal: null }, new Date());
      break;
    case "not_allowed":
      reads.put<PmIntervalWaiting>(
        key,
        { proposal: { ...proposal, may_decide: false } },
        new Date(),
      );
  }
}

/** Reads the PM and its versions again after a decision; null when the PM didn't come. */
export async function rereadPm(
  data: { api: Pick<PmsApi, "detail" | "versions">; reads: PmReadCache },
  pmId: string,
): Promise<PmDetail | null> {
  const [detail, versions] = await Promise.all([
    data.api.detail(pmId),
    data.api.versions(pmId),
  ]);
  if (versions.kind === "ok")
    data.reads.put(`versions:${pmId}`, versions.value, new Date());
  return detail.kind === "ok" ? detail.value : null;
}
