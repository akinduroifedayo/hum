import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  arrivalOrder,
  type ChecklistResult,
  type ChecklistStep,
  MAX_CHECKLIST_NOTE,
  MAX_READING,
  mayRecordChecklist,
  orderedSteps,
  type ReadingCheck,
  readingCheck,
} from "./checklist.ts";
import { isObject, isUuid } from "./parse.ts";
import { can, type Role } from "./roles.ts";
import { siteDayTime } from "./sites.ts";
import type { WorkOrder } from "./work-orders.ts";

// Findings on an inspection (#1701, Hum M6.5 section B). A failed step or a
// reading outside its step's limits stays visible after the inspection is
// finished. The finding is the recorded result itself: nothing copies it, so
// its value, times and author, the sign-off and PM compliance never change.
// What people decide about it is kept beside it, add-only: a link to the work
// that fixes it, or for a failed step a reason why nothing is needed. A
// follow-up raised from the step (#171) is a link too. A reading stays open
// after that work is finished, until a recheck settles it (#1703): a normal
// reading taken after every repair linked to it, or after the finding when none
// ever was, or a waiver. Rechecks are add-only too.

export const MAX_FINDING_REASON = MAX_CHECKLIST_NOTE;

/** One decision about a finding, as Hum or this phone keeps it. */
export interface FindingResponse {
  id: string;
  site_id: string;
  /** The inspection the result is on. */
  work_order_id: string;
  result_id: string;
  kind: "link" | "no_action";
  linked_work_order_id: string | null;
  reason: string | null;
  /** When the person decided, by their device's clock. */
  decided_at: string;
  decided_by: string;
  decided_by_name: string;
  accepted_at?: string;
  made_offline: boolean;
  /** When it reached Hum; null while it is only on this phone. */
  created_at: string | null;
}

/** A later reading for an abnormal one, or the waiver of it, as Hum or this phone keeps it. */
export interface FindingRecheck {
  id: string;
  site_id: string;
  /** The inspection the original result is on. */
  work_order_id: string;
  result_id: string;
  kind: "reading" | "waiver";
  reading: number | null;
  /** Why a waiver skips the recheck. */
  reason: string | null;
  /** When the person read or waived it, by their device's clock. */
  recorded_at: string;
  recorded_by: string;
  recorded_by_name: string;
  made_offline: boolean;
  /** When it reached Hum; null while it is only on this phone. */
  created_at: string | null;
}

/** What a finding needs to know of the work that may answer it. */
export type ChecklistFindingWork = Pick<
  WorkOrder,
  "id" | "status" | "lead_id" | "follow_up_step_id"
> & {
  created_at: string | null;
  /**
   * Each status it moved to and when, in the order Hum stored them: a normal
   * reading counts only when taken while the work was finished.
   */
  moves?: readonly { to: string; at: string }[];
  /** Deleted, or undone with its import: it answers nothing, but it was linked. */
  removed?: boolean;
};

/**
 * `needs_action`: nobody answered it, or the work linked to it was cancelled.
 * `linked`: its work is still to be finished. `work_done`: it is finished,
 * and a reading waits for its recheck. `no_action`: a person gave the reason a
 * failed step needs none. `verified`: a normal reading settled an abnormal one,
 * taken after every repair linked to it, whenever that was, or after it when none
 * ever was. `waived`: a
 * person who may Close gave a reason to skip that.
 */
export const FINDING_STATUSES = [
  "needs_action",
  "linked",
  "work_done",
  "no_action",
  "verified",
  "waived",
] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

export interface ChecklistFinding {
  /** The result that found it, so a finding keeps one id for good. */
  id: string;
  /** The inspection. */
  inspection_id: string;
  step_id: string;
  checkpoint_id: string | null;
  kind: "failed_step" | "reading";
  recorded_at: string;
  /** For a reading: the limit it passed when it was recorded, and by how much. */
  outside: Extract<ReadingCheck, { within: false }> | null;
  status: FindingStatus;
  /**
   * Someone still has to act. A reading stays open after its work is
   * finished: only a recheck or a waiver settles it (#1703).
   */
  open: boolean;
  /** The work that answers it. */
  work_order_id: string | null;
  /** The lead of that work; null is Unassigned. */
  responsible_id: string | null;
  /** The no-action decision in force. */
  decision: FindingResponse | null;
  /**
   * The response that answers it now, by the id its sender gave it, so a
   * sender whose reply was lost knows its own. Null for a follow-up raised
   * from the step, or with no answer.
   */
  answer_id: string | null;
  /** Every recheck of a reading, by when it was made, oldest first. */
  rechecks: CheckedRecheck[];
  /** A failed recheck after finished work allows another repair. */
  another_repair?: boolean;
  repairs?: {
    id: string | null;
    at: string | null;
    by: string;
    offline: boolean;
    accepted?: string | null;
    finished: string | null;
    cancelled: string | null;
  }[];
  /** The recheck that makes it `verified` or `waived`, by its id. */
  settled_by: string | null;
}

export interface CheckedRecheck extends FindingRecheck {
  /** For a reading: the original step's limit it passed, and by how much. */
  outside: ChecklistFinding["outside"];
}

/** What makes a recorded result a finding, or null when it is none. */
export function findingIn(
  step: Pick<ChecklistStep, "reading_min" | "reading_max">,
  result: Pick<ChecklistResult, "value">,
): Pick<ChecklistFinding, "kind" | "outside"> | null {
  const { value } = result;
  if (value.kind === "pass_fail")
    return value.outcome === "fail"
      ? { kind: "failed_step", outside: null }
      : null;
  if (value.kind !== "reading") return null;
  const check = readingCheck(step, value.reading);
  return check.within ? null : { kind: "reading", outside: check };
}

/**
 * A time in microseconds, as the database keeps it: two answers can share a
 * millisecond, and `Date` drops the rest. One still on this phone is last.
 */
export function microseconds(time: string | null): number {
  if (time === null) return Number.POSITIVE_INFINITY;
  const finer = /\.\d{3}(\d{1,3})/.exec(time)?.[1] ?? "";
  return (
    Date.parse(time.replace(/(\.\d{3})\d+/, "$1")) * 1000 +
    Number(finer.padEnd(3, "0"))
  );
}

/**
 * An inspection's findings in step order: one per step, from the first failed
 * or out-of-range result to reach Hum. A Fail beside another person's Pass
 * still shows. `orders` are the work orders the reader holds: those raised
 * from its steps and those its responses link. `responses` come in the order Hum stored them;
 * `rechecks` in any.
 *
 * A phone may not hold every follow-up, so it can't tell alone that an abnormal
 * reading has no repair. `noRepair` holds the rechecks sent while Hum knew of
 * none, or "known" where `orders` holds every one there is. A repair this
 * device holds counts whatever Hum said before.
 */
export function checklistFindings({
  steps,
  results,
  responses,
  rechecks = [],
  orders,
  noRepair = new Set(),
}: {
  steps: readonly ChecklistStep[];
  results: readonly ChecklistResult[];
  responses: readonly FindingResponse[];
  rechecks?: readonly FindingRecheck[];
  orders: readonly ChecklistFindingWork[];
  noRepair?: ReadonlySet<string> | "known";
}): ChecklistFinding[] {
  const arrived = arrivalOrder(results);
  const stepOf = new Map(arrived.map((r) => [r.id, r.step_id]));
  const works = new Map(orders.map((w) => [w.id, w]));
  return orderedSteps(steps).flatMap((step) => {
    for (const result of arrived) {
      if (result.step_id !== step.id) continue;
      const found = findingIn(step, result);
      if (!found) continue;
      const answer = answerTo(
        found.kind,
        responses.filter((r) => stepOf.get(r.result_id) === step.id),
        orders.filter((w) => w.follow_up_step_id === step.id),
        works,
      );
      const checked =
        found.kind === "reading"
          ? rechecks
              .filter((r) => stepOf.get(r.result_id) === step.id)
              .map((r) => ({ ...r, outside: outsideOf(step, r.reading) }))
              .sort(byTimeMade)
          : [];
      const settled = settledBy(result, checked, answer.links, noRepair);
      const { links: _, ...shown } = answer;
      const outside = checked.findLast((r) => r.outside);
      // Only a fresh abnormal reading, strictly after every standing repair,
      // earns one more link. An unknown move never authorizes another job.
      const another =
        outside &&
        !settled &&
        answer.status === "work_done" &&
        answer.links.every((link) => {
          if (!link.standing) return true;
          const read = microseconds(outside.recorded_at);
          const last = link.work?.moves?.findLast(
            (m) => microseconds(m.at) < read,
          );
          return (
            link.made < read &&
            (last?.to === "complete" || last?.to === "closed")
          );
        });
      return [
        {
          id: result.id,
          inspection_id: result.work_order_id,
          step_id: step.id,
          checkpoint_id: step.checkpoint_id ?? null,
          recorded_at: result.recorded_at,
          ...found,
          ...shown,
          ...(another ? { another_repair: true } : {}),
          ...(settled && {
            status:
              settled.kind === "waiver"
                ? ("waived" as const)
                : ("verified" as const),
            open: false,
          }),
          ...(found.kind === "reading" && answer.links.length
            ? {
                repairs: answer.links.map(({ id, response, work }) => {
                  const link = responses.find((r) => r.id === response);
                  return {
                    id: work?.removed ? null : id,
                    at: link?.decided_at ?? work?.created_at ?? null,
                    by: link?.decided_by_name ?? "",
                    offline: link?.made_offline ?? false,
                    accepted: link?.accepted_at ?? null,
                    finished:
                      work?.moves?.findLast((m) => m.to === "complete")?.at ??
                      null,
                    cancelled:
                      work?.moves?.findLast((m) => m.to === "cancelled")?.at ??
                      null,
                  };
                }),
              }
            : {}),
          rechecks: checked,
          settled_by: settled?.id ?? null,
        },
      ];
    }
    return [];
  });
}

function outsideOf(
  step: Pick<ChecklistStep, "reading_min" | "reading_max">,
  reading: number | null,
): ChecklistFinding["outside"] {
  const check = reading === null ? null : readingCheck(step, reading);
  return check && !check.within ? check : null;
}

/** By when each was made, then the one outside its limits last, so it decides. */
function byTimeMade(a: CheckedRecheck, b: CheckedRecheck): number {
  return (
    microseconds(a.recorded_at) - microseconds(b.recorded_at) ||
    Number(a.outside !== null) - Number(b.outside !== null) ||
    b.kind.localeCompare(a.kind) ||
    (a.id < b.id ? -1 : 1)
  );
}

/** Work linked to a finding at any time, and whether it still answers it. */
interface FindingLink {
  id: string;
  /** The response that links it; null for a follow-up raised from the step. */
  response: string | null;
  made: number;
  standing: boolean;
  /** Nothing where this reader doesn't hold it. */
  work: ChecklistFindingWork | undefined;
}

/**
 * The recheck that settles an abnormal reading, as
 * `hum_checklist_finding_settled_by` does: the latest made of its waivers, its
 * readings outside the limits and the normal readings that count. One counts
 * when taken after the finding, and no work was ever linked, or some of it
 * stands and all of that was finished before the reading. So work linked after
 * a normal reading opens the finding again, and that reading never counts
 * again, also once that work is cancelled. Another abnormal reading opens it
 * too. Work reopened since leaves what was read while it was finished.
 */
function settledBy(
  found: Pick<ChecklistResult, "recorded_at">,
  rechecks: readonly CheckedRecheck[],
  links: readonly FindingLink[],
  noRepair: ReadonlySet<string> | "known",
): CheckedRecheck | null {
  const counts = (r: CheckedRecheck) => {
    const read = microseconds(r.recorded_at);
    if (read <= microseconds(found.recorded_at)) return false;
    if (links.length === 0) return noRepair === "known" || noRepair.has(r.id);
    return (
      links.some((l) => l.standing) &&
      links.every(({ id, standing, work }) => {
        // Linked twice, it counts from the first.
        if (!standing) return links.some((l) => l.id === id && l.made <= read);
        const last = work?.moves?.findLast((m) => microseconds(m.at) < read);
        return last?.to === "complete" || last?.to === "closed";
      })
    );
  };
  const last = rechecks.findLast(
    (r) => r.kind === "waiver" || r.outside !== null || counts(r),
  );
  return last && last.outside === null ? last : null;
}

function answerTo(
  kind: ChecklistFinding["kind"],
  responses: readonly FindingResponse[],
  raised: readonly ChecklistFindingWork[],
  works: ReadonlyMap<string, ChecklistFindingWork>,
): Pick<
  ChecklistFinding,
  | "status"
  | "open"
  | "work_order_id"
  | "responsible_id"
  | "decision"
  | "answer_id"
> & { links: FindingLink[] } {
  const linked = (
    id: string,
    response: string | null,
    made: number,
  ): FindingLink => {
    const work = works.get(id);
    // Work this reader doesn't hold still answers it: only a known Cancelled doesn't.
    return { id, response, made, work, standing: work?.status !== "cancelled" };
  };
  const links = [
    ...raised.map((w) =>
      linked(
        w.id,
        null,
        Math.min(
          microseconds(w.created_at),
          microseconds(w.moves?.[0]?.at ?? null),
        ),
      ),
    ),
    ...responses.flatMap((r) =>
      r.linked_work_order_id === null
        ? []
        : [linked(r.linked_work_order_id, r.id, microseconds(r.decided_at))],
    ),
  ];
  const standing = links.filter((l) => l.standing);
  const finished = ({ id }: { id: string }) => {
    const status = works.get(id)?.status;
    return status === "complete" || status === "closed";
  };
  const link = standing.find((l) => !finished(l)) ?? standing.at(-1);
  if (link) {
    const done = finished(link);
    return {
      status: done ? "work_done" : "linked",
      open: !done || kind === "reading",
      work_order_id: link.id,
      responsible_id: works.get(link.id)?.lead_id ?? null,
      decision: null,
      answer_id: link.response,
      links,
    };
  }
  // The last response, unless a link: as `hum_checklist_finding_decision` does.
  const last = kind === "failed_step" ? responses.at(-1) : undefined;
  const decision =
    last?.kind === "no_action" &&
    raised.every(
      (w) =>
        w.removed ||
        microseconds(w.created_at) <= microseconds(last.created_at),
    )
      ? last
      : undefined;
  return {
    status: decision ? "no_action" : "needs_action",
    open: !decision,
    work_order_id: null,
    responsible_id: null,
    decision: decision ?? null,
    answer_id: decision?.id ?? null,
    links,
  };
}

/**
 * What a finding says under its step, the same words on web and phone: why a
 * failed step needs no action and who decided, or, once the inspection is
 * finished, who has it. `nameOf` finds a person the reader's device knows.
 */
export function findingLines(
  finding: Pick<ChecklistFinding, "open" | "decision" | "responsible_id">,
  {
    finished,
    timeZone,
    nameOf,
  }: {
    finished: boolean;
    timeZone: string;
    nameOf: (personId: string) => string | null | undefined;
  },
): string[] {
  const { decision, responsible_id } = finding;
  if (decision)
    return [
      t("session.findings.noAction", { reason: decision.reason ?? "" }),
      [decision.decided_by_name, siteDayTime(decision.decided_at, timeZone)]
        .filter(Boolean)
        .join(" · "),
    ];
  if (!finished || !finding.open) return [];
  if (responsible_id === null) return [t("session.findings.unassigned")];
  const name = nameOf(responsible_id);
  return [
    name
      ? t("session.findings.responsible", { name })
      : t("session.findings.assigned"),
  ];
}

const text = (v: unknown) => (typeof v === "string" ? v : null);
const timeOf = (v: unknown) => (v instanceof Date ? v.toISOString() : text(v));

/** A finding from Hum's answer to `GET /api/work-orders/:id/checklist`. */
export function checklistFindingOf(row: unknown): ChecklistFinding | null {
  if (!isObject(row)) return null;
  const { id, inspection_id, step_id, kind, status, open, recorded_at } = row;
  const decision =
    row.decision === null
      ? null
      : isObject(row.decision)
        ? findingResponseOf({
            ...row.decision,
            created_by: row.decision.decided_by,
          })
        : undefined;
  if (
    typeof id !== "string" ||
    typeof inspection_id !== "string" ||
    typeof step_id !== "string" ||
    typeof recorded_at !== "string" ||
    typeof open !== "boolean" ||
    (kind !== "failed_step" && kind !== "reading") ||
    !FINDING_STATUSES.includes(status as FindingStatus) ||
    decision === undefined ||
    (decision === null && row.decision !== null)
  )
    return null;
  return {
    id,
    inspection_id,
    step_id,
    checkpoint_id: text(row.checkpoint_id),
    kind,
    recorded_at,
    outside: isObject(row.outside)
      ? (row.outside as unknown as ChecklistFinding["outside"])
      : null,
    status: status as FindingStatus,
    open,
    work_order_id: text(row.work_order_id),
    responsible_id: text(row.responsible_id),
    decision,
    answer_id: text(row.answer_id),
    ...(row.another_repair === true ? { another_repair: true } : {}),
    repairs: Array.isArray(row.repairs)
      ? row.repairs.filter(isObject).map((r) => ({
          id: text(r.id),
          at: text(r.at),
          by: text(r.by) ?? "",
          offline: r.offline === true,
          accepted: text(r.accepted),
          finished: text(r.finished),
          cancelled: text(r.cancelled),
        }))
      : [],
    rechecks: (Array.isArray(row.rechecks) ? row.rechecks : []).flatMap((r) => {
      const recheck = findingRecheckOf(
        isObject(r) ? { ...r, created_by: r.recorded_by } : r,
      );
      return recheck
        ? [
            {
              ...recheck,
              outside: isObject(r.outside)
                ? (r.outside as unknown as ChecklistFinding["outside"])
                : null,
            },
          ]
        : [];
    }),
    settled_by: text(row.settled_by),
  };
}

/** A recheck from a row: Hum's, a pulled one or one queued on this phone. */
export function findingRecheckOf(row: unknown): FindingRecheck | null {
  if (!isObject(row)) return null;
  const { id, site_id, work_order_id, result_id, kind } = row;
  const reason = text(row.reason);
  // `pg` gives a numeric column as text.
  const reading =
    row.reading === null || row.reading === undefined
      ? null
      : Number(row.reading);
  const recorded = timeOf(row.recorded_at);
  if (
    typeof id !== "string" ||
    typeof site_id !== "string" ||
    typeof work_order_id !== "string" ||
    typeof result_id !== "string" ||
    recorded === null ||
    !(
      (kind === "reading" && reading !== null && Number.isFinite(reading)) ||
      (kind === "waiver" && reason !== null)
    )
  )
    return null;
  return {
    id,
    site_id,
    work_order_id,
    result_id,
    kind,
    reading: kind === "reading" ? reading : null,
    reason: kind === "waiver" ? reason : null,
    recorded_at: recorded,
    recorded_by: text(row.created_by) ?? "",
    recorded_by_name: text(row.recorded_by_name) ?? "",
    made_offline: row.made_offline === true,
    created_at: timeOf(row.created_at),
  };
}

/** A response from a row: Hum's, a pulled one or one queued on this phone. */
export function findingResponseOf(row: unknown): FindingResponse | null {
  if (!isObject(row)) return null;
  const { id, site_id, work_order_id, result_id, kind } = row;
  const linked = text(row.linked_work_order_id);
  const reason = text(row.reason);
  const decided = timeOf(row.decided_at);
  if (
    typeof id !== "string" ||
    typeof site_id !== "string" ||
    typeof work_order_id !== "string" ||
    typeof result_id !== "string" ||
    decided === null ||
    !(
      (kind === "link" && linked !== null) ||
      (kind === "no_action" && reason !== null)
    )
  )
    return null;
  return {
    id,
    site_id,
    work_order_id,
    result_id,
    kind,
    linked_work_order_id: kind === "link" ? linked : null,
    reason: kind === "no_action" ? reason : null,
    ...(typeof row.accepted_at === "string"
      ? { accepted_at: row.accepted_at }
      : {}),
    decided_at: decided,
    decided_by: text(row.created_by) ?? "",
    decided_by_name: text(row.decided_by_name) ?? "",
    made_offline: row.made_offline === true,
    created_at: timeOf(row.created_at),
  };
}

export type FindingResponseInput = (
  | { kind: "link"; linked_work_order_id: string }
  | { kind: "no_action"; reason: string }
) & {
  /** When the person decided; Hum's now when not given. */
  decided_at?: string;
};

/** A response body or a sync change's fields: one link or one reason, never both. */
export function parseFindingResponseInput(
  value: unknown,
): FindingResponseInput | null {
  if (!isObject(value)) return null;
  const { kind, linked_work_order_id, reason, decided_at, ...rest } = value;
  if (Object.keys(rest).length > 0) return null;
  if (
    decided_at !== undefined &&
    (typeof decided_at !== "string" || Number.isNaN(Date.parse(decided_at)))
  )
    return null;
  const when = decided_at === undefined ? {} : { decided_at };
  if (kind === "link" && isUuid(linked_work_order_id) && reason === undefined)
    return {
      kind,
      linked_work_order_id: linked_work_order_id.toLowerCase(),
      ...when,
    };
  if (
    kind !== "no_action" ||
    typeof reason !== "string" ||
    linked_work_order_id !== undefined
  )
    return null;
  const why = reason.trim();
  return why === "" || why.length > MAX_FINDING_REASON
    ? null
    : { kind, reason: why, ...when };
}

export type FindingRecheckInput = (
  | { kind: "reading"; reading: number }
  | { kind: "waiver"; reason: string }
) & {
  /** When the person read or waived it; Hum's now when not given. */
  recorded_at?: string;
};

/** A recheck body or a sync change's fields: one reading or one reason, never both. */
export function parseFindingRecheckInput(
  value: unknown,
): FindingRecheckInput | null {
  if (!isObject(value)) return null;
  const { kind, reading, reason, recorded_at, ...rest } = value;
  if (Object.keys(rest).length > 0) return null;
  if (
    recorded_at !== undefined &&
    (typeof recorded_at !== "string" || Number.isNaN(Date.parse(recorded_at)))
  )
    return null;
  const when = recorded_at === undefined ? {} : { recorded_at };
  if (kind === "reading")
    return typeof reading === "number" &&
      Number.isFinite(reading) &&
      Math.abs(reading) <= MAX_READING &&
      reason === undefined
      ? { kind, reading, ...when }
      : null;
  if (kind !== "waiver" || typeof reason !== "string" || reading !== undefined)
    return null;
  const why = reason.trim();
  return why === "" || why.length > MAX_FINDING_REASON
    ? null
    : { kind, reason: why, ...when };
}

/** The two answers beside `Raise a follow-up`, in the same words on web and phone. */
export const findingWords = perLanguage(() => ({
  link: t("session.findings.words.link"),
  linkTitle: (number: number) =>
    t("session.findings.words.linkTitle", { number }),
  linkIntro: t("session.findings.words.linkIntro"),
  work: t("session.findings.words.work"),
  noWork: t("session.findings.words.noWork"),
  linkSaved: t("session.findings.words.linkSaved"),
  noAction: t("session.findings.words.noAction"),
  noActionTitle: (number: number) =>
    t("session.findings.words.noActionTitle", { number }),
  noActionIntro: t("session.findings.words.noActionIntro"),
  reason: t("session.findings.reason"),
  workGone: (work: string) => t("session.findings.words.workGone", { work }),
  mayNotAnswer: t("session.findings.words.mayNotAnswer"),
  replyLost: t("session.findings.words.replyLost"),
  earlierSaved: t("session.findings.words.earlierSaved"),
  saveReason: t("session.findings.words.saveReason"),
  reasonSaved: t("session.findings.words.reasonSaved"),
  refused: {
    checklist_finding_linked: t("session.findings.words.refused.linked"),
    checklist_finding_decided: t("session.findings.words.refused.decided"),
    checklist_finding_needs_recheck: t(
      "session.findings.words.refused.needs_recheck",
    ),
    checklist_finding_work_missing: t(
      "session.findings.words.refused.work_unlinkable",
    ),
    checklist_finding_invalid: t("session.findings.words.refused.invalid"),
    checklist_finding_settled: t("session.findings.words.refused.settled"),
    checklist_finding_person_required: t(
      "session.findings.words.refused.person_required",
    ),
  },
}));

/** Who may answer a finding: a Planner, or someone who may record on the inspection. */
export function mayAnswerFinding(
  plan: Parameters<typeof mayRecordChecklist>[0],
  personId: string,
  crews: Parameters<typeof mayRecordChecklist>[2],
  roles: readonly Role[],
): boolean {
  return (
    roles.some((r) => can(r, "planWorkOrders")) ||
    mayRecordChecklist(plan, personId, crews, roles)
  );
}

/** Who may record a recheck reading: whoever may record on the inspection, also once it is finished. */
export const mayRecheckFinding = mayRecordChecklist;

/** Who may waive a recheck: a person who may Close, never one who may only Complete. */
export const mayWaiveRecheck = (roles: readonly Role[]): boolean =>
  roles.some((r) => can(r, "closeWorkOrders"));

/** The answers a finding offers: only a recheck settles a reading (#1703). */
export const findingAnswers = (
  kind: ChecklistFinding["kind"],
): readonly FindingResponseInput["kind"][] =>
  kind === "failed_step" ? ["link", "no_action"] : ["link"];

/** What stops an answer from being saved, in the words beside its field. */
export function findingAnswerProblem(
  answer:
    | { kind: "link"; linked_work_order_id: string | null }
    | { kind: "no_action"; reason: string },
): string | null {
  if (answer.kind === "link")
    return answer.linked_work_order_id === null
      ? t("session.findings.words.workBlank")
      : null;
  const { length } = answer.reason.trim();
  return length === 0
    ? t("session.findings.words.reasonBlank")
    : length > MAX_FINDING_REASON
      ? t("session.findings.words.reasonLong", { max: MAX_FINDING_REASON })
      : null;
}

/** Whether a finding may be linked to work in this status: open or Complete. */
export const mayLinkTo = (status: WorkOrder["status"]) =>
  status !== "cancelled" && status !== "closed";

/**
 * The work orders a finding can be linked to: open or Complete ones at the
 * inspection's site that the person's device holds and Hum has numbered. Work
 * on the same asset or place comes first, then the newest.
 */
export function linkableWork<
  W extends Pick<
    WorkOrder,
    | "id"
    | "site_id"
    | "code"
    | "status"
    | "asset_id"
    | "location_id"
    | "created_at"
  >,
>(
  orders: readonly W[],
  inspection: Pick<WorkOrder, "id" | "site_id" | "location_id">,
  assetId: string | null,
): W[] {
  const near = (w: W) =>
    assetId !== null && w.asset_id === assetId
      ? 0
      : w.location_id === inspection.location_id
        ? 1
        : 2;
  return orders
    .filter(
      (w) =>
        w.id !== inspection.id &&
        w.site_id === inspection.site_id &&
        w.code !== null &&
        mayLinkTo(w.status),
    )
    .sort(
      (a, b) =>
        near(a) - near(b) ||
        String(b.created_at).localeCompare(String(a.created_at)),
    );
}
