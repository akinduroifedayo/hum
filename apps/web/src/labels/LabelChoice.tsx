import { t } from "@hum/i18n/web";
import type { LabelRef } from "@hum/session";
import { Checkbox } from "@/checkbox.tsx";
import { labelsCopy as words } from "../labels-copy.ts";

export interface LabelSelection {
  active: boolean;
  has: (record: LabelRef) => boolean;
  toggle: (record: LabelRef) => void;
  setMany: (records: readonly LabelRef[], on: boolean) => void;
}

/**
 * A click that began on a label box: the row behind the box opens its record,
 * so a row's own click handler returns early for it.
 */
export function isChoiceClick(event: { target: EventTarget }): boolean {
  return (
    event.target instanceof Element && !!event.target.closest(".lbl-choice")
  );
}

export function LabelChoice({
  record,
  selection,
  inTree = false,
}: {
  record: LabelRef & { name: string };
  selection: LabelSelection;
  inTree?: boolean;
}) {
  return (
    <Checkbox
      className={selection.active ? "lbl-choice is-visible" : "lbl-choice"}
      aria-label={words.choose(record.name)}
      excludeFromTabOrder={inTree}
      isSelected={selection.has(record)}
      onChange={() => selection.toggle(record)}
    />
  );
}

export function SelectAllLabels({
  records,
  selection,
}: {
  records: readonly LabelRef[];
  selection: LabelSelection;
}) {
  const selected = records.filter(selection.has).length;
  return (
    <Checkbox
      className="lbl-choice lbl-select-all"
      aria-label={t("web.labels.LabelChoice.SelectAllLabels.aria-label")}
      isSelected={records.length > 0 && selected === records.length}
      isIndeterminate={selected > 0 && selected !== records.length}
      isDisabled={records.length === 0}
      onChange={(on) => selection.setMany(records, on)}
    />
  );
}
