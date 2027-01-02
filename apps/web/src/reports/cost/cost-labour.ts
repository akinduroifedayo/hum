import type { CostPageAnswer } from "@hum/session/cost-page";
import { labourTick } from "../../labour-open.ts";

/** What an answer let its reader see of labour, least first. */
const VIEWS = ["none", "cost", "missing_rates"] as const;
export type CostLabour = (typeof VIEWS)[number];

export const costLabourOf = ({ current }: CostPageAnswer): CostLabour =>
  current.excludes_labour
    ? "none"
    : current.states_missing_rates
      ? "missing_rates"
      : "cost";

const rank = (labour: CostLabour) => VIEWS.indexOf(labour);

/**
 * The labour each reader was last known to see at each site. Every change
 * starts a new round, and figures belong to the round they were read in, so
 * nothing from before a change is drawn or saved after it.
 */
export function costLabourSeen() {
  const seen = new Map<
    string,
    { labour: CostLabour; since: number; round: number }
  >();
  return {
    /** Whether figures with this much labour are no more than the reader may see. */
    allows: (reader: string, labour: CostLabour) =>
      rank(labour) <= rank(seen.get(reader)?.labour ?? "none"),
    round: (reader: string) => seen.get(reader)?.round ?? 0,
    /**
     * Takes what Hum said to a question asked at `asked`. True on a change.
     *
     * Less labour, or the same, is always taken. More is taken only from a
     * question asked after the last answer arrived: of two on their way at
     * once, nothing says which Hum answered last.
     */
    hear(reader: string, labour: CostLabour, asked: number): boolean {
      const was = seen.get(reader);
      if (was && asked < was.since && rank(labour) > rank(was.labour))
        return false;
      const changed = was !== undefined && was.labour !== labour;
      seen.set(reader, {
        labour,
        since: labourTick(),
        round: (was?.round ?? 0) + (changed ? 1 : 0),
      });
      return changed;
    },
  };
}
