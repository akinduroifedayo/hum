import type { ApprovalAsksOn, WorkType } from "../src/index.ts";

/**
 * Edits of a work order, and the rule each one asks (Approval rules 1, 3, 4
 * and 9). The server's tests save each on a real database, and the web's
 * read the line above its save, so the two can't come to differ (#1481).
 * Invented data.
 */

interface Work {
  work_type: WorkType;
  estimated_cost: number | null;
}

export interface ApprovalEditCase {
  name: string;
  origin: "made" | "imported";
  /** The rule it waits under already: the rules were there before the work. */
  waits: string | null;
  asks_on: ApprovalAsksOn;
  rules: (Pick<Work, "work_type"> | { cost_over: number })[];
  /** Places in `rules` that are switched off. */
  off?: number[];
  before: Work;
  edit: Partial<Work> & { title?: string };
  /** The name of the rule that asks (`ruleName`), or null for nobody. */
  asks: string | null;
}

export const BIG = { cost_over: 2500 };
export const HUGE = { cost_over: 9000 };
export const SAFETY = { work_type: "safety" } as const;

export const ruleName = (rule: ApprovalEditCase["rules"][number]) =>
  "cost_over" in rule ? `Over ${rule.cost_over}` : `Any ${rule.work_type}`;

const costs = (estimated_cost: number | null): Work => ({
  work_type: "corrective",
  estimated_cost,
});
const made = { origin: "made", waits: null, asks_on: "change" } as const;
const imported = {
  origin: "imported",
  waits: null,
  asks_on: "crossing",
} as const;
const waiting = {
  origin: "made",
  waits: "Over 2500",
  asks_on: "crossing",
} as const;

export const approvalEditCases: ApprovalEditCase[] = [
  {
    ...made,
    name: "a higher cost, over the limit already",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 4000 },
    asks: "Over 2500",
  },
  {
    ...made,
    name: "a lower cost, still over the limit",
    rules: [BIG],
    before: costs(4000),
    edit: { estimated_cost: 3000 },
    asks: "Over 2500",
  },
  {
    ...made,
    name: "a cost back under the limit",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 2500 },
    asks: null,
  },
  {
    ...made,
    name: "a cost taken away",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: null },
    asks: null,
  },
  {
    ...made,
    name: "a title and nothing else",
    rules: [BIG],
    before: costs(3000),
    edit: { title: "Replace the seal and gasket" },
    asks: null,
  },
  {
    ...made,
    name: "the same cost saved again",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 3000 },
    asks: null,
  },
  {
    ...made,
    name: "two rules that match",
    rules: [SAFETY, BIG],
    before: { work_type: "safety", estimated_cost: 3000 },
    edit: { estimated_cost: 4000 },
    asks: "Any safety",
  },
  {
    ...made,
    name: "two rules that match, the first one off",
    rules: [SAFETY, BIG],
    off: [0],
    before: { work_type: "safety", estimated_cost: 3000 },
    edit: { estimated_cost: 4000 },
    asks: "Over 2500",
  },
  {
    ...made,
    name: "a cost, under a rule that reads only the work type",
    rules: [SAFETY],
    before: { work_type: "safety", estimated_cost: 10 },
    edit: { estimated_cost: 20 },
    asks: "Any safety",
  },
  {
    ...imported,
    name: "an imported order over the limit already",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 4000 },
    asks: null,
  },
  {
    ...imported,
    name: "an imported order that crosses",
    rules: [BIG],
    before: costs(100),
    edit: { estimated_cost: 3000 },
    asks: "Over 2500",
  },
  {
    ...imported,
    name: "an imported order that crosses a second rule",
    rules: [BIG, SAFETY],
    before: costs(3000),
    edit: { work_type: "safety" },
    asks: "Over 2500",
  },
  {
    ...waiting,
    name: "a higher cost while it waits",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 4000 },
    asks: null,
  },
  {
    ...waiting,
    name: "a lower cost while it waits",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 100 },
    asks: null,
  },
  {
    ...waiting,
    name: "a crossing into a rule higher in the list while it waits",
    rules: [SAFETY, BIG],
    before: costs(3000),
    edit: { work_type: "safety" },
    asks: "Any safety",
  },
  {
    ...waiting,
    name: "a crossing into a rule lower in the list while it waits",
    rules: [BIG, HUGE],
    before: costs(3000),
    edit: { estimated_cost: 9500 },
    asks: null,
  },
];
