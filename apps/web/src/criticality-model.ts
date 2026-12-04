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

function answerChanges(asset: AssetCriticality, timeZone: string) {
  const date = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone,
  });
  const byScore = new Map<
    string,
    { name: string; day?: string; questions: string[] }
  >();
  for (const q of criticalityQuestions) {
    const change = asset.criticality_by[q];
    if (!change) continue;
    const key = JSON.stringify([change.person_id, change.changed_at]);
    const existing = byScore.get(key);
    if (existing) {
      existing.questions.push(criticalityLabels[q]);
    } else {
      byScore.set(key, {
        name: change.name,
        day: change.changed_at
          ? date.format(new Date(change.changed_at))
          : undefined,
        questions: [criticalityLabels[q]],
      });
    }
  }
  return [...byScore.values()];
}

export function sourcesText(
  asset: AssetCriticality,
  timeZone: string,
): string | null {
  const source = asset.criticality_source;
  const parts = answerChanges(asset, timeZone).map(({ name, day, questions }) =>
    words.changedCount(questions.length, name, day),
  );
  if (source) {
    parts.unshift(
      source.kind === "type"
        ? words.fromTypeDefaults(source.name)
        : words.tagParent(source.name),
    );
  }
  return parts.length ? parts.join(" · ") : null;
}

export function scoreInfo(
  name: string,
  asset: AssetCriticality,
  timeZone: string,
): string | null {
  const origin = startLine(name, asset.criticality_source);
  const list = new Intl.ListFormat("en", {
    style: "long",
    type: "conjunction",
  });
  const edited = answerChanges(asset, timeZone).map(
    ({ name, day, questions }) =>
      words.changedQuestions(name, list.format(questions), day),
  );
  return [origin, ...edited].filter(Boolean).join(" ") || null;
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
