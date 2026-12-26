import {
  assetStates,
  assetTypeDrawings,
  type PmMode,
  urgencies,
  workOrderStatuses,
  workTypes,
} from "@hum/session";

/** Hum ships no list of these, so the type keeps this one whole. */
const PM_MODES = { fixed: true, floating: true } satisfies Record<PmMode, true>;

/**
 * Every answer the AI may be sent or give, under the question it answers. A
 * field that isn't here is for a person alone, and so is a value a site wrote:
 * a starter type it renamed keeps its key but not its place here (Import rule
 * 24).
 */
const SHIPPED: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries({
    "asset.state": assetStates,
    "asset.type": assetTypeDrawings.map(({ name }) => name),
    "work_order.status": workOrderStatuses,
    // Safety work is a person's to name (Import rule 25).
    "work_order.work_type": workTypes.filter((type) => type !== "safety"),
    "work_order.urgency": urgencies,
    "pm.mode": Object.keys(PM_MODES),
    // Hum counts whole days, so a month or a year has no answer here.
    "pm.interval": ["1 day", "7 days"],
    dates: ["day", "month"],
    list: [";", ",", "/", "\n", "none"],
    parent: ["name", "number"],
  }).map(([field, values]) => [field, new Set<string>(values)]),
);

export const isShipped = (field: string, value: string): boolean =>
  SHIPPED.get(field)?.has(value) ?? false;
