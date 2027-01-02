/**
 * What an installation spends AI on (#1825). The words are what an admin would
 * read. The targets are the provisional ones in `specs/hum-ai-roadmap.md`,
 * Release evidence, 4. The priorities are the budget decision in #1796.
 */

export const tierNames = {
  activeWork: "active requests and field work",
  investigations: "investigations and alerts that need action",
  proactive: "looking for problems ahead of time",
  background: "background reading and research",
  evaluation: "evaluations",
} as const;
export type Tier = keyof typeof tierNames;
export const tiers = Object.keys(tierNames) as Tier[];

interface Workload {
  /** What the spending was for, in words that need no knowledge of AI. */
  purpose: string;
  tier: Tier;
  /** Provisional target in seconds, or null where the roadmap sets none. */
  targetSeconds: number | null;
  /** IDs and tasks from `specs/hum-ai-register.csv`. */
  operations: Record<string, string>;
}

export const workloads = {
  chat: {
    purpose: "Answering simple questions",
    tier: "activeWork",
    targetSeconds: 3,
    operations: { "OP-088": "ask question", "OP-089": "narrow selection" },
  },
  documentAnswers: {
    purpose: "Answering from manuals and documents",
    tier: "activeWork",
    targetSeconds: 8,
    operations: { "OP-022": "search manual", "OP-024": "compare revisions" },
  },
  voice: {
    purpose: "Turning recordings into close-out drafts",
    tier: "activeWork",
    targetSeconds: null,
    operations: {
      "OP-041": "record voice",
      "OP-037": "read transcript",
      "OP-038": "draft close-out",
    },
  },
  retrieval: {
    purpose: "Looking up records for an answer",
    tier: "activeWork",
    targetSeconds: 1,
    operations: {
      "OP-091": "inspect sources",
      "OP-116": "search hierarchy",
    },
  },
  investigations: {
    purpose: "Investigating repeat failures",
    tier: "investigations",
    targetSeconds: null,
    operations: { "OP-019": "inspect causes", "OP-020": "compare repairs" },
  },
  monitoring: {
    purpose: "Watching for problems nobody asked about",
    tier: "proactive",
    targetSeconds: null,
    operations: { "OP-095": "start watch", "OP-193": "dismiss finding" },
  },
  documentReading: {
    purpose: "Reading newly added documents",
    tier: "background",
    targetSeconds: null,
    operations: {
      "OP-027": "upload technical document",
      "OP-251": "generate PM draft",
    },
  },
  classification: {
    purpose: "Suggesting causes and categories",
    tier: "background",
    targetSeconds: null,
    operations: { "OP-111": "classify cause", "OP-014": "triage" },
  },
  evaluation: {
    purpose: "Evaluations of AI answers",
    tier: "evaluation",
    targetSeconds: null,
    // The register has no operation for running an evaluation.
    operations: {},
  },
} as const satisfies Record<string, Workload>;

export type WorkloadKey = keyof typeof workloads;
export const workloadKeys = Object.keys(workloads) as WorkloadKey[];

/** Work a person does by hand, and the admin's own AI controls. */
export const MANUAL_OPERATIONS = {
  "OP-142": "create work order",
  "OP-117": "inspect asset",
  "OP-044": "close",
  "OP-223": "inspect usage",
  "OP-229": "set budget",
  "OP-230": "suspend AI",
};
