import { t } from "@hum/i18n/session";
import {
  type DraftPartMatch,
  type DraftPartSuggestion,
  type PmDraftKey,
  sameDraftPartChoice,
  unlinkedDraftPartKeys,
} from "./pm-ai-draft.ts";
import {
  isLinkedPlannedPart,
  isPmCarriesRefusal,
  type LinkedPlannedPart,
  readPlannedPartInputs,
  readPlannedParts,
} from "./pm-carries.ts";
import { pmPartLine } from "./pm-contents.ts";
import type { PmDraftError, PmDraftView } from "./pm-draft-review.ts";

export const pmPartChoiceCopy = {
  get choose() {
    return t("session.pm-part-choice.choose");
  },
  get link() {
    return t("session.pm-part-choice.link");
  },
  get change() {
    return t("session.pm-part-choice.change");
  },
  get confirm() {
    return t("session.pm-part-choice.confirm");
  },
  get cancel() {
    return t("session.pm-part-choice.cancel");
  },
  get search() {
    return t("session.pm-part-choice.search");
  },
  get clearSearch() {
    return t("session.pm-part-choice.clearSearch");
  },
  get noResults() {
    return t("session.pm-part-choice.noResults");
  },
  get noMatch() {
    return t("session.pm-part-choice.noMatch");
  },
  get suggested() {
    return t("session.pm-part-choice.suggested");
  },
  get original() {
    return t("session.pm-part-choice.original");
  },
  get loading() {
    return t("session.pm-part-choice.loading");
  },
  get retry() {
    return t("session.pm-part-choice.retry");
  },
  get offline() {
    return t("session.pm-part-choice.offline");
  },
  get unavailable() {
    return t("session.pm-part-choice.unavailable");
  },
  get stale() {
    return t("session.pm-part-choice.stale");
  },
  get changed() {
    return t("session.pm-part-choice.changed");
  },
  get quantity() {
    return t("session.pm-part-choice.quantity");
  },
  get invalidQuantity() {
    return t("session.pm-part-choice.invalidQuantity");
  },
  remaining: (count: number) =>
    t("session.pm-part-choice.remaining", { count }),
};

export function pmDraftPartRefusal(error: PmDraftError): string | null {
  if (error.error === "pm_draft_part_changed") return pmPartChoiceCopy.changed;
  if (error.problem === "part_not_found") return pmPartChoiceCopy.stale;
  return null;
}

export function pmPartChoice(
  item: DraftPartSuggestion,
  typed: string,
): LinkedPlannedPart | null {
  const quantity = Number(typed.trim().replace(",", "."));
  const result = readPlannedPartInputs([{ part_id: item.part_id, quantity }]);
  return isPmCarriesRefusal(result)
    ? null
    : {
        part_id: item.part_id,
        part_code: item.part_code,
        name: item.name,
        stock_unit: item.stock_unit,
        quantity,
      };
}

export function unresolvedPmPartChoices(view: PmDraftView): PmDraftKey[] {
  const unlinked = new Set([
    ...unlinkedDraftPartKeys(view.fields),
    ...(view.unlinked_parts ?? []),
  ]);
  return view.fields.flatMap((field) => {
    if (unlinked.has(field.key)) return [field.key];
    if (
      !field.key.startsWith("parts.") ||
      !view.part_matches ||
      !isLinkedPlannedPart(field.value)
    )
      return [];
    return staleDraftPartChoice(field.value, view.part_matches[field.key])
      ? [field.key]
      : [];
  });
}

function staleDraftPartChoice(
  value: LinkedPlannedPart,
  match: DraftPartMatch | undefined,
): "unavailable" | "changed" | null {
  if (
    match?.status !== "matched" ||
    match.matched_by !== "linked" ||
    match.part_id !== value.part_id
  )
    return "unavailable";
  return sameDraftPartChoice(value, match) ? null : "changed";
}

export function pmDraftPartChoice(view: PmDraftView, key: PmDraftKey) {
  const field = view.fields.find((field) => field.key === key);
  const raw = field?.value;
  const value = isLinkedPlannedPart(raw) ? raw : null;
  const needsDecision = field?.ai_value != null && field.state !== "edited";
  const match = view.part_matches?.[key];
  const stale =
    value && view.part_matches ? staleDraftPartChoice(value, match) : null;
  const original = readPlannedParts([field?.ai_value ?? (value ? null : raw)]);
  const saved = readPlannedParts([raw]);
  const originalLine = isPmCarriesRefusal(original) ? null : original[0];
  return {
    original: isLinkedPlannedPart(field?.ai_value)
      ? (field?.source?.quote ?? null)
      : originalLine
        ? pmPartLine(originalLine)
        : null,
    quantity: isPmCarriesRefusal(saved) ? "" : String(saved[0]?.quantity ?? ""),
    linked: stale || needsDecision ? null : value,
    previous: stale === "changed" ? value : null,
    suggestion:
      (needsDecision || stale === "changed") && match?.status === "matched"
        ? match
        : null,
    warning:
      stale === "changed"
        ? pmPartChoiceCopy.changed
        : stale === "unavailable"
          ? pmPartChoiceCopy.stale
          : null,
  };
}
