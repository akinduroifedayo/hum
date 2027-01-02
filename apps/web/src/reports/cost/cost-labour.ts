import { type CostAccess, givesMoreCost, type LabourView } from "@hum/session";
import type { CostPageAnswer } from "@hum/session/cost-page";
import { labourTick } from "../../labour-open.ts";

/** What an answer let its reader see of labour. */
export const costLabourOf = ({ current }: CostPageAnswer): LabourView =>
  current.excludes_labour
    ? "none"
    : current.states_missing_rates
      ? "missing_rates"
      : "cost";

/** Two answers given under one access, as far as both say. */
const sameAccess = (a: CostAccess, b: CostAccess) =>
  a === "refused" || b === "refused"
    ? a === b
    : a.labour === b.labour &&
      (a.stamp === null || b.stamp === null || a.stamp === b.stamp);

interface Known {
  access: CostAccess;
  /** When the last answer that was taken arrived. */
  since: number;
  /** When the access last changed: nothing asked before it is of use. */
  changed: number;
  round: number;
  refusals: number;
}

/**
 * The access each reader was last known to have to each site's cost. Every
 * change starts a new round, and figures belong to the round they were read
 * in, so nothing from before a change is drawn or saved after it: not when
 * labour closes, not when Hum refuses, and not once access is given back.
 */
export function costAccessKnown() {
  const known = new Map<string, Known>();
  return {
    round: (reader: string) => known.get(reader)?.round ?? 0,
    refused: (reader: string) => known.get(reader)?.access === "refused",
    /** How often Hum has refused them, so a file can tell it was while it waited. */
    refusals: (reader: string) => known.get(reader)?.refusals ?? 0,
    /**
     * Takes what Hum said to a question asked at `asked`. `changed` starts a
     * new round; `usable` says whether figures that came with it may be kept.
     *
     * The same access, or less, is always taken. Any other is taken only from
     * a question asked after the last answer arrived: of two on their way at
     * once, nothing says which Hum answered last.
     */
    hear(
      reader: string,
      said: CostAccess,
      asked: number,
    ): { changed: boolean; usable: boolean } {
      const was = known.get(reader);
      const usable = said !== "refused" && asked > (was?.changed ?? 0);
      if (was && sameAccess(said, was.access)) {
        known.set(reader, {
          ...was,
          // An answer that gave no stamp learns it from one that did.
          access: usable && said.stamp !== null ? said : was.access,
          since: labourTick(),
        });
        return { changed: false, usable };
      }
      if (was && asked < was.since && !givesMoreCost(was.access, said))
        return { changed: false, usable: false };
      const changed = was !== undefined || said === "refused";
      const at = labourTick();
      known.set(reader, {
        access: said,
        since: at,
        changed: changed ? at : 0,
        round: (was?.round ?? 0) + (changed ? 1 : 0),
        refusals: (was?.refusals ?? 0) + (said === "refused" ? 1 : 0),
      });
      return { changed, usable };
    },
  };
}
