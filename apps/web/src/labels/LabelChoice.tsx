import { t } from "@hum/i18n/web";
import type { LabelRef } from "@hum/session";
import { labelsCopy as words } from "../labels-copy.ts";

export interface LabelSelection {
  active: boolean;
  has: (record: LabelRef) => boolean;
  toggle: (record: LabelRef) => void;
  setMany: (records: readonly LabelRef[], on: boolean) => void;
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
    <input
      type="checkbox"
      className={selection.active ? "lbl-choice is-visible" : "lbl-choice"}
      aria-label={words.choose(record.name)}
      tabIndex={inTree ? -1 : undefined}
      checked={selection.has(record)}
      onClick={(event) => event.stopPropagation()}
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
    <input
      type="checkbox"
      className="lbl-choice lbl-select-all"
      aria-label={t("web.labels.LabelChoice.SelectAllLabels.aria-label")}
      checked={records.length > 0 && selected === records.length}
      disabled={records.length === 0}
      ref={(input) => {
        if (input)
          input.indeterminate = selected > 0 && selected !== records.length;
      }}
      onChange={(event) => selection.setMany(records, event.target.checked)}
    />
  );
}
