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
    now: (reader: string) => seen.get(reader)?.labour ?? null,
    round: (reader: string) => seen.get(reader)?.round ?? 0,
    /** Takes what Hum said to a question asked at `asked`. True on a change. */
    hear(reader: string, labour: CostLabour, asked: number): boolean {
      const was = seen.get(reader);
      if (was?.labour === labour) return false;
      // Hum may have answered this before it gave the answer that took labour away.
      if (
        was &&
        asked < was.since &&
        VIEWS.indexOf(labour) > VIEWS.indexOf(was.labour)
      )
        return false;
      seen.set(reader, {
        labour,
        since: labourTick(),
        round: was ? was.round + 1 : 0,
      });
      return was !== undefined;
    },
  };
}
