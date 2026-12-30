import { t } from "@hum/i18n/web";
import {
  type ChecklistStepFields,
  type InstructionRow,
  MAX_PARTS,
  MAX_TEMPLATE_STEPS,
  type PmApplyRefusal,
  type PmCarriesRefusal,
  type PmInstructionLine,
  type PmVersionEntry,
  pmDraftOf,
  siteClock,
  sitePhotoTime,
} from "@hum/session";
import { checklistCopy } from "./checklist-copy.ts";
import { closeOutCopy } from "./close-out-copy.ts";
import type { PmDetail } from "./pms-api.ts";
import { instructionRowView } from "./work-order-documents-model.ts";

/** Instruction writes can change the schedule independently of Save PM.
 * Keep the conflict check if someone also edited fields this draft would overwrite. */
export function pmAfterInstructionChange(original: PmDetail, latest: PmDetail) {
  const sameFields =
    JSON.stringify(pmDraftOf(original.pm)) ===
    JSON.stringify(pmDraftOf(latest.pm));
  return { snapshot: latest, saveBase: sameFields ? latest : original };
}

/** `Morgan Bell · 8 Dec 2026, 10:41`, in the site's zone. */
export function pmVersionStamp(
  entry: Pick<PmVersionEntry, "created_at" | "created_by_name">,
  timeZone: string,
) {
  const when = sitePhotoTime(entry.created_at, timeZone);
  return entry.created_by_name
    ? t("web.pm-contents.stamp", { name: entry.created_by_name, when })
    : when;
}

/** `8 Dec, 10:41`: when a saved copy was read. */
export function pmSavedAt(at: string, timeZone: string) {
  const date = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone,
  }).format(new Date(at));
  return t("web.pm-contents.when", { date, time: siteClock(at, timeZone) });
}

/** A save refusal about the checklist or parts, with where it is. */
export function pmContentsFailure(error: {
  error: string;
  field?: string;
  problem?: string;
  index?: number;
}): PmCarriesRefusal | null {
  if (error.error !== "bad_request") return null;
  if (error.field !== "checklist" && error.field !== "parts") return null;
  return {
    field: error.field,
    problem: error.problem ?? "invalid",
    ...(error.index === undefined ? {} : { index: error.index }),
  };
}

export function pmStepProblemText(problem: string): string {
  switch (problem) {
    case "blank":
      return checklistCopy.titleBlank;
    case "too_long":
      return checklistCopy.titleLong;
    case "out_of_range":
      return checklistCopy.outOfRange;
    case "limits_reversed":
      return checklistCopy.limitsReversed;
    case "too_many_steps":
      return t("web.pm-contents.tooManySteps", { max: MAX_TEMPLATE_STEPS });
    default:
      return t("web.pm-contents.stepRefused");
  }
}

export function pmPartProblemText(problem: string): string {
  switch (problem) {
    case "part_name_blank":
      return closeOutCopy.partBlank;
    case "too_long":
      return closeOutCopy.partLong;
    case "quantity":
      return closeOutCopy.quantity;
    case "too_many_parts":
      return t("web.pm-contents.tooManyParts", { max: MAX_PARTS });
    default:
      return t("web.pm-contents.partRefused");
  }
}

/** The contents problem a save stops on, as one line for the form's note. */
export function pmContentsProblemText(refusal: PmCarriesRefusal): string {
  if (refusal.field === "parts") {
    const text = pmPartProblemText(refusal.problem);
    return refusal.index === undefined
      ? text
      : t("web.pm-contents.partProblem", { n: refusal.index + 1, text });
  }
  const text = pmStepProblemText(refusal.problem);
  return refusal.index === undefined
    ? text
    : t("web.pm-contents.stepProblem", { n: refusal.index + 1, text });
}

/** The words beside the order when Hum refused `Update work order`. */
export function pmApplyRefusalText(
  refusal: PmApplyRefusal | null,
  code: string,
): string {
  switch (refusal) {
    case "started":
      return t("web.pm-contents.refusedStarted", { code });
    case "order_changed":
      return t("web.pm-contents.refusedOrderChanged", { code });
    case "pm_changed":
      return t("web.pm-contents.refusedPmChanged", { code });
    case "not_allowed":
      return t("web.pm-contents.refusedNotAllowed");
    default:
      return t("web.pm-contents.refusedFailed", { code });
  }
}

/** The instructions as the contents row sums them up: issued version or none yet. */
export function pmInstructionLines(
  rows: readonly InstructionRow[],
): PmInstructionLine[] {
  return rows.map((r) => ({
    title: r.title,
    safety: r.safety,
    number: r.state.kind === "issued" ? r.state.issued.number : null,
  }));
}

/**
 * `Save as template` saves the PM's saved checklist, so it is offered only
 * when the steps on screen are the saved ones.
 */
export function pmTemplateOffered(
  draft: readonly ChecklistStepFields[],
  saved: readonly ChecklistStepFields[] | null,
  may: { templates: boolean },
): boolean {
  return (
    may.templates &&
    saved !== null &&
    saved.length > 0 &&
    JSON.stringify(draft) === JSON.stringify(saved)
  );
}

// The detail snapshot already lists issued instructions. Only carry metadata
// for a procedure that has no issued revision into the PM summary.
export function pendingPmInstructions(
  mayBuild: boolean,
  rows: readonly InstructionRow[],
  online: boolean,
) {
  if (!mayBuild) return [];
  return rows.flatMap((row) => {
    if (row.state.kind !== "unapproved") return [];
    const { waiting } = instructionRowView(row, online);
    if (!waiting) return [];
    return [
      {
        id: row.id,
        title: row.title,
        status: waiting.text,
        review:
          online && row.state.waiting.approve && !waiting.needsPdf
            ? row.state.waiting.number
            : null,
      },
    ];
  });
}
