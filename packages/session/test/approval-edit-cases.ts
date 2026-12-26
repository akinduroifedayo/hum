import type { ApprovalAsksOn, WorkType } from "../src/index.ts";

/**
 * Edits of a work order, and the rule each one asks (Approval rules 1, 3, 4,
 * 8 and 9). The server's tests save each on a real database, and the web's
 * read the line above its save, so the two can't come to differ (#1481,
 * #1491). Invented data.
 */

interface Work {
  work_type: WorkType;
  estimated_cost: number | null;
}

/** How the latest approval stands. `rejected_started`: once the work had started. */
export type Standing =
  | "waiting"
  | "approved"
  | "rejected"
  | "rejected_started"
  | "ended";

export interface ApprovalEditCase {
  name: string;
  /** `refreshed`: made in Hum, and changed by an import since. */
  origin: "made" | "imported" | "refreshed";
  /** The rule that asked already, when the rules were there before the edit. */
  asked: { rule: string; stands: Standing } | null;
  asks_on: ApprovalAsksOn;
  rules: (Pick<Work, "work_type"> | { cost_over: number })[];
  /** Places in `rules` that are switched off. */
  off?: number[];
  before: Work;
  edit: Partial<Work> & { title?: string };
  /** The name of the rule that asks (`ruleName`), or null for nobody. */
  asks: string | null;
  /** The facts the new ask keeps as its reason, each before and after. */
  again?: {
    [F in keyof Work]?: { from: Work[F]; to: Work[F] };
  };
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
const made = { origin: "made", asked: null, asks_on: "change" } as const;
const imported = {
  origin: "imported",
  asked: null,
  asks_on: "crossing",
} as const;
const big = <S extends Standing>(stands: S) => ({ rule: "Over 2500", stands });
const waiting = {
  origin: "made",
  asked: big("waiting"),
  asks_on: "crossing",
} as const;
const approved = { ...waiting, asked: big("approved") } as const;
/** An edit asks nobody at all, whatever it crosses: the approval says so. */
const rejected = { ...waiting, asked: big("rejected") } as const;
const rejectedStarted = {
  ...waiting,
  asked: big("rejected_started"),
} as const;
const ended = { ...made, asked: big("ended") } as const;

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
  {
    ...waiting,
    name: "a title while it waits",
    rules: [BIG],
    before: costs(3000),
    edit: { title: "Replace the seal and gasket" },
    asks: null,
  },
  {
    ...approved,
    name: "a higher cost, approved over the limit already",
    rules: [BIG],
    before: costs(4850),
    edit: { estimated_cost: 5000 },
    asks: null,
  },
  {
    ...approved,
    name: "a cost back under the limit once approved",
    rules: [BIG],
    before: costs(4850),
    edit: { estimated_cost: 2000 },
    asks: null,
  },
  {
    ...approved,
    name: "a crossing into a higher rule once approved",
    rules: [SAFETY, BIG],
    before: costs(3000),
    edit: { work_type: "safety" },
    asks: "Any safety",
    again: { work_type: { from: "corrective", to: "safety" } },
  },
  {
    ...approved,
    asked: { rule: "Any safety", stands: "approved" },
    name: "a crossing into a lower rule once approved",
    rules: [SAFETY, BIG],
    before: { work_type: "safety", estimated_cost: 2400 },
    edit: { estimated_cost: 4850 },
    asks: "Any safety",
    again: { estimated_cost: { from: 2400, to: 4850 } },
  },
  {
    ...approved,
    asked: { rule: "Any safety", stands: "approved" },
    name: "a crossing into the first rule, approved under another",
    rules: [BIG, SAFETY],
    before: { work_type: "safety", estimated_cost: 2400 },
    edit: { estimated_cost: 4850 },
    asks: "Over 2500",
    again: { estimated_cost: { from: 2400, to: 4850 } },
  },
  {
    ...rejected,
    name: "a higher cost once rejected",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 4000 },
    asks: null,
  },
  {
    ...rejected,
    name: "a crossing once rejected",
    rules: [SAFETY, BIG],
    before: costs(3000),
    edit: { work_type: "safety" },
    asks: null,
  },
  {
    ...rejectedStarted,
    name: "a higher cost once rejected after the start",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 4000 },
    asks: null,
  },
  {
    ...rejectedStarted,
    name: "a crossing once rejected after the start",
    rules: [SAFETY, BIG],
    before: costs(3000),
    edit: { work_type: "safety" },
    asks: "Any safety",
    again: { work_type: { from: "corrective", to: "safety" } },
  },
  {
    ...ended,
    name: "a higher cost after an ended wait",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 4000 },
    asks: "Over 2500",
  },
  {
    ...ended,
    name: "a title after an ended wait",
    rules: [BIG],
    before: costs(3000),
    edit: { title: "Replace the seal and gasket" },
    asks: null,
  },
  {
    ...ended,
    name: "a crossing after an ended wait nobody decided",
    rules: [SAFETY, BIG],
    before: costs(3000),
    edit: { work_type: "safety" },
    asks: "Any safety",
  },
  {
    ...approved,
    origin: "imported",
    name: "an imported order approved over the limit already",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 4000 },
    asks: null,
  },
  {
    ...approved,
    origin: "imported",
    name: "an imported order that crosses once approved",
    rules: [SAFETY, BIG],
    before: costs(3000),
    edit: { work_type: "safety" },
    asks: "Any safety",
    again: { work_type: { from: "corrective", to: "safety" } },
  },
  {
    ...imported,
    asked: big("ended"),
    name: "an imported order after an ended wait",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 4000 },
    asks: null,
  },
  {
    ...imported,
    asked: big("ended"),
    name: "an imported order that crosses after an ended wait",
    rules: [SAFETY, BIG],
    before: costs(3000),
    edit: { work_type: "safety" },
    asks: "Any safety",
  },
  {
    ...made,
    origin: "refreshed",
    name: "an order an import only refreshed",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 4000 },
    asks: "Over 2500",
  },
  {
    ...approved,
    origin: "refreshed",
    name: "a refreshed order approved over the limit already",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 4000 },
    asks: null,
  },
  {
    ...ended,
    origin: "refreshed",
    name: "a refreshed order after an ended wait",
    rules: [BIG],
    before: costs(3000),
    edit: { estimated_cost: 4000 },
    asks: "Over 2500",
  },
];
