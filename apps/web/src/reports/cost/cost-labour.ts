import type { CostAccess, LabourView } from "@hum/session";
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
    : a.stamp !== null && b.stamp !== null
      ? a.stamp === b.stamp && a.labour === b.labour
      : a.labour === b.labour;

interface Known {
  /** `unsure` once answers disagreed and nothing says which came last. */
  access: CostAccess | "unsure";
  /** When this access was first heard: a question asked later is answered later. */
  since: number;
  /** When a conflict was last heard: nothing asked before it is of use. */
  conflict: number;
  /** Every stamp heard. One never comes back once another has followed it. */
  stamps: ReadonlySet<string>;
  round: number;
  refusals: number;
}
const NOTHING: Known = {
  access: "unsure",
  since: 0,
  conflict: 0,
  stamps: new Set(),
  round: 0,
  refusals: 0,
};

/**
 * The access each reader is known to have to each site's cost. Two questions
 * on their way at once can be answered in either order, so only one order is
 * ever known: a question asked after an answer arrived was answered after it.
 * An answer that disagrees and can't be put after what is known leaves the
 * tab unsure, and everything asked before that is void.
 */
export function costAccessKnown() {
  const readers = new Map<string, Known>();
  const of = (reader: string) => readers.get(reader) ?? NOTHING;
  return {
    /** Figures belong to the round they were read in. */
    round: (reader: string) => of(reader).round,
    refused: (reader: string) => of(reader).access === "refused",
    unsure: (reader: string) => of(reader).access === "unsure",
    /** How often Hum has refused them, so a file can tell it was while it waited. */
    refusals: (reader: string) => of(reader).refusals,
    /**
     * Takes what Hum said to a question asked at `asked`, and says whether
     * figures that came with it may be kept. `settles` is false for what can
     * only raise a doubt: a reading of the site's labour setting.
     */
    hear(
      reader: string,
      said: CostAccess,
      asked: number,
      settles = true,
    ): boolean {
      const was = of(reader);
      const now = labourTick();
      if (said === "refused") {
        readers.set(reader, {
          ...was,
          access: said,
          since: now,
          conflict: now,
          round: was.round + (was.access === said ? 0 : 1),
          refusals: was.refusals + 1,
        });
        return false;
      }
      const { stamp } = said;
      const heard = stamp !== null && was.stamps.has(stamp);
      const stamps =
        stamp === null ? was.stamps : new Set(was.stamps).add(stamp);
      const held = was.access !== "unsure" && was.access !== "refused";
      if (was.access !== "unsure" && sameAccess(said, was.access)) {
        const usable = settles && asked > was.conflict;
        readers.set(reader, {
          ...was,
          access: usable && stamp !== null ? said : was.access,
          since: heard ? was.since : now,
          stamps,
        });
        return usable;
      }
      const after = asked > (held ? was.since : was.conflict);
      if (settles && after) {
        readers.set(reader, {
          ...was,
          access: said,
          since: now,
          conflict: was.access === "unsure" ? was.conflict : now,
          stamps,
          round: was.round + (was.access === "unsure" ? 0 : 1),
        });
        return true;
      }
      // A late copy of an access that is known to be over says nothing new.
      if (heard) return false;
      readers.set(reader, {
        ...was,
        access: held ? "unsure" : was.access,
        conflict: now,
        stamps,
        round: was.round + (held ? 1 : 0),
      });
      return false;
    },
  };
}
