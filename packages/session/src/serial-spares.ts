export type SerialSpareOutcome = "pass" | "fail";

export interface SerialSpare {
  cycle: {
    id: string;
    serial_number: string;
  };
  state:
    | { kind: "awaiting_inspection" }
    | {
        kind: "passed" | "failed" | "released";
        inspection: { id: string };
      };
  eligibility: { inspect: boolean; release: boolean };
  inspection_pending: boolean;
  inspector: { name: string; at: string } | null;
  repair_order: { id: string; code: string } | null;
  return_bin: string;
  projected_available: number;
}

export interface SerialSpares {
  tracked: boolean;
  spares: SerialSpare[];
}

export type SerialSpareCommand =
  | { id: string; kind: "inspect"; outcome: SerialSpareOutcome }
  | { id: string; kind: "release"; inspection_id: string };

export const serialSparesPath = (site: string, part: string) =>
  `/api/sites/${encodeURIComponent(site)}/parts/${encodeURIComponent(part)}/serial-spares`;

export const serialSpareActionPath = (site: string, cycle: string) =>
  `/api/sites/${encodeURIComponent(site)}/serial-spare-cycles/${encodeURIComponent(cycle)}/actions`;

export function serialSpareState(spare: SerialSpare, pending = false) {
  if (pending || spare.inspection_pending) return "pending";
  return spare.state.kind;
}

export function serialSpareCommand(
  spare: SerialSpare,
  id: string,
  selection: SerialSpareOutcome | null,
  online: boolean,
): SerialSpareCommand | null {
  if (spare.inspection_pending) return null;
  if (spare.eligibility.inspect && spare.state.kind === "awaiting_inspection")
    return selection ? { id, kind: "inspect", outcome: selection } : null;
  if (online && spare.eligibility.release && spare.state.kind === "passed")
    return { id, kind: "release", inspection_id: spare.state.inspection.id };
  return null;
}

export function parseSerialSpares(value: unknown): SerialSpares {
  const result = value as SerialSpares | null;
  if (
    typeof result?.tracked !== "boolean" ||
    !Array.isArray(result.spares) ||
    !result.spares.every(
      (spare) =>
        typeof spare?.cycle?.id === "string" &&
        typeof spare.cycle.serial_number === "string" &&
        typeof spare.eligibility?.inspect === "boolean" &&
        typeof spare.eligibility.release === "boolean" &&
        typeof spare.inspection_pending === "boolean" &&
        typeof spare.return_bin === "string" &&
        Number.isFinite(spare.projected_available) &&
        (spare.state?.kind === "awaiting_inspection" ||
          (["passed", "failed", "released"].includes(spare.state?.kind) &&
            "inspection" in spare.state &&
            typeof spare.state.inspection?.id === "string")),
    )
  )
    throw new Error("serial_spares");
  return result;
}

export function parseSerialSpareReceipt(value: unknown): "confirmed" {
  if (
    value &&
    typeof value === "object" &&
    "kind" in value &&
    (value.kind === "record" || value.kind === "replay")
  )
    return "confirmed";
  throw new Error("serial_spare_receipt");
}

/** Preserve a confirmed response if a subsequent refresh loses its connection. */
export function confirmSerialSpare(
  list: SerialSpares | null,
  cycle: string,
  command: SerialSpareCommand,
): SerialSpares | null {
  if (!list) return null;
  const state: SerialSpare["state"] =
    command.kind === "release"
      ? { kind: "released", inspection: { id: command.inspection_id } }
      : {
          kind: command.outcome === "pass" ? "passed" : "failed",
          inspection: { id: command.id },
        };
  return {
    ...list,
    spares: list.spares.map((spare) =>
      spare.cycle.id === cycle
        ? {
            ...spare,
            state,
            inspection_pending: false,
            eligibility: { inspect: false, release: false },
          }
        : spare,
    ),
  };
}

interface RepairSerial {
  id: string;
  serial: string;
  part: string;
}

export interface SerialRepairOrder {
  asset: string;
  installed: RepairSerial[];
  removed: (RepairSerial & { expense: string | null; can_link: boolean })[];
  expenses: { id: string; description: string }[];
}

const serialSitePath = (site: string) =>
  `/api/sites/${encodeURIComponent(site)}`;
export const availableSerialsPath = (site: string, bin: string) =>
  `${serialSitePath(site)}/part-bins/${encodeURIComponent(bin)}/available-serials`;
export const serialRepairOrderPath = (site: string, order: string) =>
  `${serialSitePath(site)}/work-orders/${encodeURIComponent(order)}/serial-repair`;

export type SerialRepairCommand =
  | { original_issue_id: string; repair_work_order_id: string }
  | { repair_cost_id: string };

export const serialRepairCommandPath = (
  site: string,
  id: string,
  body: SerialRepairCommand,
) =>
  `${serialSitePath(site)}/serial-spare-cycles/${encodeURIComponent(id)}/${"repair_cost_id" in body ? "repair-cost" : "removal"}`;

export function parseAvailableSerials(value: unknown): string[] {
  const result = value as { serials?: unknown } | null;
  if (
    !Array.isArray(result?.serials) ||
    !result.serials.every((serial) => typeof serial === "string")
  )
    throw new Error("available_serials");
  return result.serials;
}

export function parseSerialRepairOrder(value: unknown): SerialRepairOrder {
  const result = value as SerialRepairOrder | null;
  const serial = (row: RepairSerial) =>
    typeof row?.id === "string" &&
    typeof row.serial === "string" &&
    typeof row.part === "string";
  if (
    typeof result?.asset !== "string" ||
    !Array.isArray(result.installed) ||
    !result.installed.every(serial) ||
    !Array.isArray(result.removed) ||
    !result.removed.every(
      (row) =>
        serial(row) &&
        (row.expense === null || typeof row.expense === "string") &&
        typeof row.can_link === "boolean",
    ) ||
    !Array.isArray(result.expenses) ||
    !result.expenses.every(
      (row) =>
        typeof row?.id === "string" && typeof row.description === "string",
    )
  )
    throw new Error("serial_repair_order");
  return result;
}

export function parseSerialRepairReceipt(value: unknown, id: string): string {
  if (
    !value ||
    typeof value !== "object" ||
    !("id" in value) ||
    value.id !== id
  )
    throw new Error("serial_repair_receipt");
  return id;
}
