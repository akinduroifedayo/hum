import {
  type LabelOptions,
  type LabelRecord,
  labelCount,
  MAX_LABEL_ENTRIES,
  MAX_LABELS,
} from "@hum/session";
import type { Json } from "@hum/sync";

export type PhoneHandoff = "print" | "share";

export interface PhonePrint {
  records: ReadonlyArray<LabelRecord & { copies: number }>;
  options: LabelOptions;
  handoff: PhoneHandoff;
}

/**
 * The `label_print` row this phone queues when it hands a PDF to the print
 * dialog or the share sheet. It goes up with the outbox, so a print made
 * with no signal is recorded once, when the phone syncs. It says what left
 * the phone, never that a printer printed it.
 */
export function printRecord(print: PhonePrint): Record<string, Json> {
  return {
    handoff: print.handoff,
    size: print.options.size,
    stock: print.options.stock,
    cut_guides: print.options.cut_guides,
    label_count: labelCount(print.records),
    entries: print.records.map(({ kind, id, code, name, copies }) => ({
      kind,
      id,
      code,
      name,
      copies,
    })),
  };
}

export function mayHandOff(records: readonly { copies: number }[]): boolean {
  const labels = labelCount(records);
  return (
    labels > 0 && labels <= MAX_LABELS && records.length <= MAX_LABEL_ENTRIES
  );
}

/**
 * Queued records first (DESIGN.md 55-44), then the rest in the order chosen.
 * A queued record has no code yet; its label prints QR code and name.
 */
export function printOrder<T extends LabelRecord>(records: readonly T[]): T[] {
  return [
    ...records.filter((r) => r.code === null),
    ...records.filter((r) => r.code !== null),
  ];
}
