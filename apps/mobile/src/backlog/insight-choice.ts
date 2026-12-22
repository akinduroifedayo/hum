import type { BacklogChangeAnswer, BacklogInsight } from "@hum/session";
import type { BacklogChangeApi } from "./api.ts";

/** Dismissing is about one observation. Hiding covers every one. */
export type InsightChoice =
  | { kind: "dismiss"; as_of: string }
  | { kind: "hide"; hidden: boolean };

export type InsightChoiceApi = Pick<
  BacklogChangeApi,
  "dismiss" | "setInsights"
>;

/** What a saved choice changes in one answer, until a newer answer replaces it. */
export interface SettledInsight {
  answer: BacklogChangeAnswer;
  insight: Partial<BacklogInsight>;
}

export const sendInsightChoice = (
  api: InsightChoiceApi,
  choice: InsightChoice,
) =>
  choice.kind === "dismiss"
    ? api.dismiss(choice.as_of)
    : api.setInsights(choice.hidden);

export const settledFor = (
  settled: SettledInsight | null,
  answer: BacklogChangeAnswer | null,
): SettledInsight | null => (settled?.answer === answer ? settled : null);

export function settleInsight(
  settled: SettledInsight | null,
  answer: BacklogChangeAnswer | null,
  choice: InsightChoice,
): SettledInsight | null {
  if (!answer) return null;
  const kept = settledFor(settled, answer);
  if (choice.kind === "hide")
    return { answer, insight: { offered: false, hidden: choice.hidden } };
  return choice.as_of === answer.after.as_of
    ? { answer, insight: { ...kept?.insight, offered: false } }
    : kept;
}
