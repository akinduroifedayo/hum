import type { Installation } from "./installation.ts";
import { simulate } from "./simulate.ts";

/** One change to the small installation that shows something going wrong. */
export interface Case {
  key: string;
  what: string;
  edit: (installation: Installation) => void;
}

/** Every first try and retry of a simple question is turned away. */
function chatAlwaysBusy({ workloads }: Installation) {
  workloads.chat.busyRate = 1;
}

const fallback = {
  qualified: true,
  busyRate: 0.01,
  timeMultiplier: 1.5,
  costMultiplier: 2,
};

export const cases: Case[] = [
  { key: "ordinary", what: "the small installation as it is", edit: () => {} },
  {
    key: "retries-exhausted",
    what: "simple questions are always turned away, and no fallback is set up",
    edit(made) {
      chatAlwaysBusy(made);
      made.workloads.chat.fallback = null;
    },
  },
  {
    key: "fallback-succeeds",
    what: "simple questions are always turned away, and a qualified fallback answers",
    edit(made) {
      chatAlwaysBusy(made);
      made.workloads.chat.fallback = { ...fallback };
    },
  },
  {
    key: "fallback-refused",
    what: "simple questions are always turned away, and the only fallback isn't qualified",
    edit(made) {
      chatAlwaysBusy(made);
      made.workloads.chat.fallback = { ...fallback, qualified: false };
    },
  },
  {
    key: "limited-spending",
    what: "a monthly limit of 85% of what the month would cost",
    edit(made) {
      made.monthlyLimit = Math.ceil(simulate(made).cost.total * 0.85);
    },
  },
  {
    key: "ai-off",
    what: "AI is off for the whole month",
    edit(made) {
      made.aiEnabled = false;
    },
  },
];
