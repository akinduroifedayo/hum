import {
  type AnswerOrigin,
  type AssetCriticality,
  answerOrigin,
  type CriticalityAnswers,
  type CriticalityLevel,
  type CriticalityQuestion,
  type CriticalitySource,
  criticalityLabels,
  criticalityLevel,
  criticalityQuestions,
  criticalitySetBy,
} from "@hum/session";
import { criticalityCopy as words } from "./assets-copy.ts";

export function critChip(answers: CriticalityAnswers | null | undefined): {
  text: string;
  label: string;
  level: CriticalityLevel | null;
} {
  const level = criticalityLevel(answers ?? null);
  return level
    ? { text: words.crit(level), label: words.critLabel(level), level }
    : { text: words.notScored, label: words.notScored, level: null };
}

export function setsLevelText(
  answers: CriticalityAnswers | null | undefined,
): string | null {
  const top = criticalitySetBy(answers ?? null);
  return answers && top
    ? words.setsLevel(criticalityLabels[top], answers[top])
    : null;
}

export function originText(origin: AnswerOrigin | null): string | null {
  if (!origin) return null;
  switch (origin.kind) {
    case "changed":
      return words.tagChanged(origin.name);
    case "parent":
      return words.tagParent(origin.name);
    case "type":
      return words.tagType(origin.name);
  }
}

export function sourcesText(asset: AssetCriticality): string | null {
  const seen: string[] = [];
  for (const q of criticalityQuestions) {
    const text = originText(answerOrigin(q, asset));
    if (text && !seen.includes(text)) seen.push(text);
  }
  return seen.length > 0 ? seen.join(" · ") : null;
}

export function startLine(
  name: string,
  source: CriticalitySource,
): string | null {
  if (!source) return null;
  return source.kind === "parent"
    ? words.fromParent(name, source.name)
    : words.fromType(name, source.name);
}

export function previewLine(source: CriticalitySource): string {
  if (!source) return words.previewNone;
  return source.kind === "parent"
    ? words.previewFromParent(source.name)
    : words.previewFromType(source.name);
}

export function draftOrigin(
  asset: AssetCriticality,
  draft: Partial<CriticalityAnswers>,
  question: CriticalityQuestion,
  me: string,
): string | null {
  const answer = draft[question];
  if (answer === undefined) return null;
  if (asset.criticality?.[question] !== answer) return words.tagChanged(me);
  return originText(answerOrigin(question, asset));
}
