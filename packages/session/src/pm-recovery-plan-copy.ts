import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { capacityRatioText, overCapacityText } from "./planner-week.ts";
import type {
  PmRecoveryLoad,
  PmRecoveryPlan,
  PmRecoveryReviewRow,
} from "./pm-recovery-plan.ts";
import {
  dayLabel,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
} from "./schedule.ts";
import { workOrderStatusLabels } from "./work-order-lifecycle.ts";

/** The words of recovering PM work by hand, the same on web and phone. */
export const pmRecoveryPlanCopy = perLanguage(() => ({
  choose: t("session.pm-recovery-plan.choose"),
  chooseAll: t("session.pm-recovery-plan.chooseAll"),
  clear: t("session.pm-recovery-plan.clear"),
  lead: t("session.pm-recovery-plan.lead"),
  crew: t("session.pm-recovery-plan.crew"),
  day: t("session.pm-recovery-plan.day"),
  shift: t("session.pm-recovery-plan.shift"),
  start: t("session.pm-recovery-plan.start"),
  status: t("session.pm-recovery-plan.status"),
  keep: t("session.pm-recovery-plan.keep"),
  noLead: t("session.pm-recovery-plan.noLead"),
  noCrew: t("session.pm-recovery-plan.noCrew"),
  pickShift: t("session.pm-recovery-plan.pickShift"),
  noShifts: t("session.pm-recovery-plan.noShifts"),
  startHelper: t("session.pm-recovery-plan.startHelper"),
  clearPlace: t("session.pm-recovery-plan.clearPlace"),
  notSet: t("session.pm-recovery-plan.notSet"),
  unlisted: t("session.pm-recovery-plan.unlisted"),
  formNote: t("session.pm-recovery-plan.formNote"),
  scoreNote: t("session.pm-recovery-plan.scoreNote"),
  review: t("session.pm-recovery-plan.review"),
  reviewAgain: t("session.pm-recovery-plan.reviewAgain"),
  back: t("session.pm-recovery-plan.back"),
  cancel: t("session.pm-recovery-plan.cancel"),
  checking: t("session.pm-recovery-plan.checking"),
  saving: t("session.pm-recovery-plan.saving"),
  loads: t("session.pm-recovery-plan.loads"),
  unchanged: t("session.pm-recovery-plan.unchanged"),
  changedSince: t("session.pm-recovery-plan.changedSince"),
  afterWindow: t("session.pm-recovery-plan.afterWindow"),
  outsideBaseline: t("session.pm-recovery-plan.outsideBaseline"),
  reason: t("session.pm-recovery-plan.reason"),
  reasonHelper: t("session.pm-recovery-plan.reasonHelper"),
  offline: t("session.pm-recovery-plan.offline"),
  setupFailed: t("session.pm-recovery-plan.setupFailed"),
  retry: t("session.pm-recovery-plan.retry"),
}));

export const pmRecoveryNotices = perLanguage(() => ({
  nothing_set: t("session.pm-recovery-plan.notice.nothing_set"),
  place_incomplete: t("session.pm-recovery-plan.notice.place_incomplete"),
  start_invalid: t("session.pm-recovery-plan.notice.start_invalid"),
  nothing_changes: t("session.pm-recovery-plan.notice.nothing_changes"),
  changed: t("session.pm-recovery-plan.notice.changed"),
  invalid: t("session.pm-recovery-plan.notice.invalid"),
  reason_required: t("session.pm-recovery-plan.notice.reason_required"),
  reason_blank: t("session.pm-recovery-plan.notice.reason_blank"),
  reason_too_long: t("session.pm-recovery-plan.notice.reason_too_long"),
  review_failed: t("session.pm-recovery-plan.notice.review_failed"),
  save_unknown: t("session.pm-recovery-plan.notice.save_unknown"),
}));
export type PmRecoveryNotice = keyof typeof pmRecoveryNotices;

export const pmRecoveryChooseText = (number: string | null) =>
  t("session.pm-recovery-plan.chooseOne", {
    number: number ?? pmRecoveryPlanCopy.unlisted,
  });
export const pmRecoverySelectedText = (count: number) =>
  t("session.pm-recovery-plan.selected", { count });
export const pmRecoveryTitle = (count: number) =>
  t("session.pm-recovery-plan.title", { count });
export const pmRecoverySaveText = (count: number) =>
  t("session.pm-recovery-plan.save", { count });
export const pmRecoverySavedText = (count: number) =>
  t("session.pm-recovery-plan.saved", { count });
export const pmRecoveryBlockedText = (count: number) =>
  t("session.pm-recovery-plan.blocked", { count });
export const pmRecoveryLeaveOutText = (count: number) =>
  t("session.pm-recovery-plan.leaveOut", { count });
export const pmRecoveryPlanFirstText = (count: number) =>
  t("session.pm-recovery-plan.planFirst", { count });

/** The site's shifts, crews and people, to name what a plan holds. */
export interface PmRecoveryNames {
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
  people: readonly SitePerson[];
}

export interface PmRecoveryChangeLine {
  field: string;
  /** `Crew: No crew → Crew A` */
  text: string;
  /** The same change for a screen reader, with no arrow. */
  spoken: string;
}

const named = (
  id: string | null,
  list: readonly { id: string; name: string }[],
  none: string,
) =>
  id === null
    ? none
    : (list.find((item) => item.id === id)?.name ??
      pmRecoveryPlanCopy.unlisted);

function valuesOf(plan: PmRecoveryPlan, names: PmRecoveryNames) {
  const words = pmRecoveryPlanCopy;
  return [
    [words.status, workOrderStatusLabels[plan.status]],
    [words.lead, named(plan.lead_id, names.people, words.noLead)],
    [words.crew, named(plan.crew_id, names.crews, words.noCrew)],
    [
      words.day,
      plan.scheduled_day === null ? words.notSet : dayLabel(plan.scheduled_day),
    ],
    [words.shift, named(plan.scheduled_shift_id, names.shifts, words.notSet)],
    [words.start, plan.scheduled_start_time ?? words.notSet],
  ] as const;
}

/** Each field the change alters, before and after. */
export function pmRecoveryChangeLines(
  { before, after }: Pick<PmRecoveryReviewRow, "before" | "after">,
  names: PmRecoveryNames,
): PmRecoveryChangeLine[] {
  if (!before || !after) return [];
  const next = valuesOf(after, names);
  return valuesOf(before, names).flatMap(([field, was], i) => {
    const now = next[i]?.[1] ?? was;
    return now === was
      ? []
      : [
          {
            field,
            text: t("session.pm-recovery-plan.change", {
              field,
              before: was,
              after: now,
            }),
            spoken: t("session.pm-recovery-plan.changeSpoken", {
              field,
              before: was,
              after: now,
            }),
          },
        ];
  });
}

/** What the Planner should know before saving; none of it stops the save. */
export function pmRecoveryWarnings(row: PmRecoveryReviewRow): string[] {
  return [
    ...(row.after_window ? [pmRecoveryPlanCopy.afterWindow] : []),
    ...(row.outside_baseline ? [pmRecoveryPlanCopy.outsideBaseline] : []),
    ...(row.unmet.length > 0
      ? [
          t("session.pm-recovery-plan.unmet", {
            checks: row.unmet.join(", "),
          }),
        ]
      : []),
  ];
}

/** `Crew A · Thu 16 Oct · Day shift: 4 / 8 h to 10 / 8 h`, and by how much it is over. */
export function pmRecoveryLoadLine(
  load: PmRecoveryLoad,
  names: PmRecoveryNames,
): { text: string; over: string | null } {
  return {
    text: t("session.pm-recovery-plan.load", {
      crew: named(load.crew_id, names.crews, pmRecoveryPlanCopy.noCrew),
      day: dayLabel(load.day),
      shift: named(load.shift_id, names.shifts, pmRecoveryPlanCopy.notSet),
      before: capacityRatioText(load.before, load.available),
      after: capacityRatioText(load.after, load.available),
    }),
    over:
      load.after > load.available
        ? overCapacityText(load.after - load.available)
        : null,
  };
}
