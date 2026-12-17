import { t } from "@hum/i18n/session";
import {
  type DraftPartSuggestion,
  type PmDraftKey,
  unlinkedDraftPartKeys,
} from "./pm-ai-draft.ts";
import {
  isLinkedPlannedPart,
  isPmCarriesRefusal,
  type LinkedPlannedPart,
  readPlannedPartInputs,
} from "./pm-carries.ts";
import type { PmDraftView } from "./pm-draft-review.ts";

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
  get quantity() {
    return t("session.pm-part-choice.quantity");
  },
  get invalidQuantity() {
    return t("session.pm-part-choice.invalidQuantity");
  },
  remaining: (count: number) =>
    t("session.pm-part-choice.remaining", { count }),
};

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
    const match = view.part_matches[field.key];
    return match?.status === "matched" &&
      match.matched_by === "linked" &&
      match.part_id === field.value.part_id
      ? []
      : [field.key];
  });
}
