import type { LabelRef } from "@hum/session";
import { labelsCopy as words } from "../labels-copy.ts";

export interface LabelSelection {
  has: (record: LabelRef) => boolean;
  toggle: (record: LabelRef) => void;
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
      className="lbl-choice"
      aria-label={words.choose(record.name)}
      tabIndex={inTree ? -1 : undefined}
      checked={selection.has(record)}
      onClick={(event) => event.stopPropagation()}
      onChange={() => selection.toggle(record)}
    />
  );
}
