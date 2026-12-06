import {
  criticalityLevels,
  type Priority,
  type PrioritySetting,
  type PriorityTable,
  priorities,
  type TargetFinish,
  type TargetUnit,
  targetMinutes,
  targetParts,
  targetProblem,
  targetText,
  urgencies,
} from "@hum/session";
import { priorityCopy as words } from "./priority-copy.ts";
import type { WorkOrdersFailure } from "./work-orders-api.ts";

/** A target as typed: kept exactly, even when Hum can't read it yet. */
export interface TargetDraft {
  typed: string;
  unit: TargetUnit;
}

/** Both settings pages edit one draft, so moving between them keeps it. */
export interface PriorityDraft {
  table: PriorityTable;
  targets: Record<Priority, TargetDraft>;
}

function targetDraft(minutes: number): TargetDraft {
  const { value, unit } = targetParts(minutes);
  return { typed: String(value), unit };
}

export function draftOfSetting(setting: PrioritySetting): PriorityDraft {
  return {
    table: setting.priority_table,
    targets: {
      1: targetDraft(setting.targets[1]),
      2: targetDraft(setting.targets[2]),
      3: targetDraft(setting.targets[3]),
      4: targetDraft(setting.targets[4]),
    },
  };
}

export function withCell(
  draft: PriorityDraft,
  urgency: (typeof urgencies)[number],
  level: (typeof criticalityLevels)[number],
  priority: Priority,
): PriorityDraft {
  return {
    ...draft,
    table: {
      ...draft.table,
      [urgency]: { ...draft.table[urgency], [level]: priority },
    },
  };
}

export function withTarget(
  draft: PriorityDraft,
  priority: Priority,
  patch: Partial<TargetDraft>,
): PriorityDraft {
  return {
    ...draft,
    targets: {
      ...draft.targets,
      [priority]: { ...draft.targets[priority], ...patch },
    },
  };
}

/** The field error beside each target Hum can't read. */
export function targetErrors(
  draft: PriorityDraft,
): Partial<Record<Priority, string>> {
  const errors: Partial<Record<Priority, string>> = {};
  for (const p of priorities) {
    const { typed, unit } = draft.targets[p];
    const problem = targetProblem(typed, unit);
    if (problem)
      errors[p] = problem === "too_long" ? words.tooLong : words.notWhole;
  }
  return errors;
}

function minutesOf(target: TargetDraft): number | null {
  return targetProblem(target.typed, target.unit) === null
    ? targetMinutes(target.typed, target.unit)
    : null;
}

/** What `Save changes` sends, or null while a target is unreadable. */
export function settingOfDraft(
  draft: PriorityDraft,
  version: number,
): PrioritySetting | null {
  const targets = {} as TargetFinish;
  for (const p of priorities) {
    const minutes = minutesOf(draft.targets[p]);
    if (minutes === null) return null;
    targets[p] = minutes;
  }
  return { priority_table: draft.table, targets, version };
}

function sameCell(
  a: PriorityTable,
  b: PriorityTable,
  urgency: (typeof urgencies)[number],
  level: (typeof criticalityLevels)[number],
) {
  return a[urgency][level] === b[urgency][level];
}

function sameTarget(draft: TargetDraft, minutes: number) {
  return minutesOf(draft) === minutes;
}

/** Anything typed that Hum doesn't hold yet; `24 hours` typed as `1 day` is no change. */
export function isDirty(draft: PriorityDraft, saved: PrioritySetting): boolean {
  return (
    urgencies.some((u) =>
      criticalityLevels.some(
        (l) => !sameCell(draft.table, saved.priority_table, u, l),
      ),
    ) || priorities.some((p) => !sameTarget(draft.targets[p], saved.targets[p]))
  );
}

/**
 * Another Admin saved first: their values, with this person's own changes
 * (what differs from the setting they started from) on top.
 */
export function rebase(
  draft: PriorityDraft,
  was: PrioritySetting,
  latest: PrioritySetting,
): PriorityDraft {
  let next = draftOfSetting(latest);
  for (const u of urgencies)
    for (const l of criticalityLevels)
      if (!sameCell(draft.table, was.priority_table, u, l))
        next = withCell(next, u, l, draft.table[u][l]);
  for (const p of priorities)
    if (!sameTarget(draft.targets[p], was.targets[p]))
      next = withTarget(next, p, draft.targets[p]);
  return next;
}

/** `4 hours · 24 hours · 7 days · 30 days`, under the `Target finish times` row. */
export function targetsSummary(draft: PriorityDraft): string {
  return priorities
    .map((p) => {
      const minutes = minutesOf(draft.targets[p]);
      return minutes === null ? "–" : targetText(minutes);
    })
    .join(" · ");
}

export type PriorityFailureEffect =
  | "refused"
  | "stale"
  | "no_connection"
  | "error";

export function priorityFailureEffect(
  failure: WorkOrdersFailure,
): PriorityFailureEffect {
  switch (failure.error) {
    case "role_refused":
    case "not_found":
      return "refused";
    case "priority_setting_changed":
      return "stale";
    case "no_connection":
      return "no_connection";
    default:
      return "error";
  }
}
