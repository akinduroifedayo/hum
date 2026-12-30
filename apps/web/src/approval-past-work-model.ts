import { t } from "@hum/i18n/web";
import {
  type ApprovalBrief,
  type ApprovalItem,
  type ApprovalPastWork,
  estimatedCostText,
  type PastWorkFix,
} from "@hum/session";
import {
  type ApprovalResult,
  type ApprovalsApi,
  accessGone,
} from "./approvals-api.ts";
import {
  type SimilarScope,
  SUMMARY_WAIT_MS,
  similarScopeOf,
} from "./similar-fixes-model.ts";
import { formatDuration } from "./work-order-hold-model.ts";

/** Similar past work and the brief on an approval (#1492, DESIGN.md "The item"). */

/**
 * What the past work was found for. The list goes at once when the approval,
 * what it is on or its work type is another.
 */
export const pastWorkOf = (item: ApprovalItem): string =>
  [
    item.approval_id,
    item.asset?.id ?? item.location?.id,
    item.facts.work_type,
  ].join("/");

export type PastLoad =
  | { kind: "loading" }
  | { kind: "loaded"; past: ApprovalPastWork }
  | { kind: "failed" };

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * The list after another read. One that says the same keeps its object, so
 * nothing written from it is asked for again. What was read stays when Hum
 * can't be reached, and goes when it isn't theirs to read any more.
 */
export function pastAfter(
  was: PastLoad,
  result: ApprovalResult<ApprovalPastWork>,
): PastLoad {
  if (result.ok)
    return was.kind === "loaded" && same(was.past, result.value)
      ? was
      : { kind: "loaded", past: result.value };
  return was.kind === "loaded" && !accessGone(result.error)
    ? was
    : { kind: "failed" };
}

export const pastScope = (
  item: ApprovalItem,
  past: ApprovalPastWork | null,
): SimilarScope =>
  similarScopeOf(
    { asset_id: item.asset?.id ?? null },
    past?.asset_type ?? undefined,
  );

/** `3 h 20 min, $412 in all`, or `…, $186 in parts` without labour cost. */
export function tookText(
  { worked_ms, cost }: PastWorkFix,
  {
    currency,
    excludes_labour,
  }: Pick<ApprovalPastWork, "currency" | "excludes_labour">,
): string | null {
  const time = worked_ms > 0 ? formatDuration(worked_ms) : null;
  if (cost === null) return time;
  const amount = estimatedCostText(currency, Number(cost));
  const text = excludes_labour
    ? t("web.approvals.costInParts", { amount })
    : t("web.approvals.costInAll", { amount });
  return time ? t("web.approvals.timeAndCost", { time, cost: text }) : text;
}

export type Brief = NonNullable<ApprovalBrief["brief"]>;
/** Nothing, bars while Hum writes, or the brief. */
export type BriefShown = null | "writing" | Brief;

/** The brief, only when it was written from what is on screen now. */
export function briefFor(
  { brief }: ApprovalBrief,
  factsVersion: string,
  past: ApprovalPastWork,
): Brief | null {
  return brief?.facts_version === factsVersion && same(brief.past, past)
    ? brief
    : null;
}

/** What an answer from before Hum refused says now: it was read under access since lost. */
const REFUSED = {
  ok: false,
  error: { error: "role_refused" },
} as const satisfies ApprovalResult<never>;

type PastApi = Pick<ApprovalsApi, "pastWork" | "brief" | "writeBrief">;

/**
 * The same reads, where a refusal of any one counts for them all, and so does
 * one `refuse` tells of: Hum may say it on the approval itself. `refused` hears
 * each, also when nobody waits for that answer any more. What was asked for
 * before it is refused too, so only a later read can show anything.
 */
export function heedRefusals(
  api: PastApi,
  refused: (approval: string) => void,
): PastApi & { refuse: (approval: string) => void } {
  const refusals = new Map<string, number>();
  const refuse = (approval: string) => {
    refusals.set(approval, (refusals.get(approval) ?? 0) + 1);
    refused(approval);
  };
  const heed =
    <T>(send: (approval: string) => Promise<ApprovalResult<T>>) =>
    async (approval: string): Promise<ApprovalResult<T>> => {
      const before = refusals.get(approval) ?? 0;
      const result = await send(approval);
      if ((refusals.get(approval) ?? 0) !== before) return REFUSED;
      if (!result.ok && accessGone(result.error)) refuse(approval);
      return result;
    };
  return {
    refuse,
    pastWork: heed((approval) => api.pastWork(approval)),
    brief: heed((approval) => api.brief(approval)),
    writeBrief: heed((approval) => api.writeBrief(approval)),
  };
}

/**
 * Follows the brief for the facts and the list on screen, until it is there or
 * three seconds pass. Returns what stops it, after which it shows nothing more.
 * It has one written only if `mayWrite` says so, and tells `aiOff` when Hum
 * answers that the AI is off.
 */
export function followBrief(
  api: Pick<ApprovalsApi, "brief" | "writeBrief">,
  approval: string,
  factsVersion: string,
  past: ApprovalPastWork,
  show: (shown: BriefShown) => void,
  mayWrite: () => boolean = () => true,
  aiOff: () => void = () => {},
): () => void {
  let live = true;
  const stop = () => {
    live = false;
    clearTimeout(timer);
  };
  const end = (result: ApprovalResult<ApprovalBrief> | null) => {
    stop();
    if (result?.ok && !result.value.ai_on) aiOff();
    show(result?.ok ? briefFor(result.value, factsVersion, past) : null);
  };
  const timer = setTimeout(() => end(null), SUMMARY_WAIT_MS);
  void (async () => {
    const found = await api.brief(approval);
    if (!live) return;
    if (!found.ok || !found.value.ready || found.value.brief || !mayWrite())
      return end(found);
    show("writing");
    const written = await api.writeBrief(approval);
    if (live) end(written);
  })();
  return stop;
}
