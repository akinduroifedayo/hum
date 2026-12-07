import { t } from "@hum/i18n/session";
import {
  type CriticalityAnswers,
  type CriticalityQuestion,
  criticalityLabels,
  criticalityLevel,
  criticalityQuestions,
  isCriticalityAnswers,
} from "./asset-types.ts";
import { isObject } from "./parse.ts";

/** Where an asset's answers started, named as it was then. Null: neither. */
export type CriticalitySource = {
  kind: "parent" | "type";
  id: string;
  name: string;
} | null;

/** Who changed an answer, by their name then. */
export interface CriticalityChanger {
  person_id: string;
  name: string;
  changed_at?: string;
}

/** The answers a person changed, by question; the rest are the source's. */
export type CriticalityBy = Partial<
  Record<CriticalityQuestion, CriticalityChanger>
>;

export interface AssetCriticality {
  criticality: CriticalityAnswers | null;
  criticality_source: CriticalitySource;
  criticality_by: CriticalityBy;
}

/**
 * Where a new asset's answers start: a child asset takes its parent's (even
 * with a type, and even when the parent is Not scored); an asset with no
 * parent takes its type's defaults; otherwise it starts Not scored.
 */
export function startingCriticality(
  parent: {
    id: string;
    name: string;
    criticality?: CriticalityAnswers | null;
  } | null,
  type: {
    id: string;
    name: string;
    defaults: CriticalityAnswers | null;
  } | null,
): Pick<AssetCriticality, "criticality" | "criticality_source"> {
  if (parent)
    return {
      criticality: parent.criticality ?? null,
      criticality_source: { kind: "parent", id: parent.id, name: parent.name },
    };
  if (type?.defaults)
    return {
      criticality: { ...type.defaults },
      criticality_source: { kind: "type", id: type.id, name: type.name },
    };
  return { criticality: null, criticality_source: null };
}

/** Where one answer came from. */
export type AnswerOrigin =
  | { kind: "changed"; name: string }
  | { kind: "parent"; name: string }
  | { kind: "type"; name: string };

export function answerOrigin(
  question: CriticalityQuestion,
  asset: AssetCriticality,
): AnswerOrigin | null {
  if (!asset.criticality) return null;
  const by = asset.criticality_by[question];
  if (by) return { kind: "changed", name: by.name };
  const source = asset.criticality_source;
  return source ? { kind: source.kind, name: source.name } : null;
}

/** Whether two sets of answers are the same (both Not scored counts). */
export function sameAnswers(
  a: CriticalityAnswers | null,
  b: CriticalityAnswers | null,
): boolean {
  if (a === null || b === null) return a === b;
  return criticalityQuestions.every((q) => a[q] === b[q]);
}

/**
 * The provenance after a score: each answer that changed is the person's;
 * every other answer keeps who it had.
 */
export function scoredBy(
  before: Pick<AssetCriticality, "criticality" | "criticality_by">,
  to: CriticalityAnswers,
  changer: CriticalityChanger,
): CriticalityBy {
  const by: CriticalityBy = { ...before.criticality_by };
  for (const q of criticalityQuestions)
    if (before.criticality?.[q] !== to[q]) by[q] = { ...changer };
  return by;
}

/**
 * `Crit A: Safety 3, Production 5, Quality 2, Repair cost 1`: the level and
 * every answer, never a sum. The audit trail's Was and Now.
 */
export function criticalityText(answers: CriticalityAnswers): string {
  return t("session.asset-criticality.criticalityText", {
    criticalityLevel: String(criticalityLevel(answers)),
    join: criticalityQuestions
      .map((q) => `${criticalityLabels[q]} ${answers[q]}`)
      .join(", "),
  });
}

/** Answers from JSON, or null when they aren't four answers 1 to 5. */
export function criticalityOf(value: unknown): CriticalityAnswers | null {
  if (!isCriticalityAnswers(value)) return null;
  const { safety, production, quality, repairCost } = value;
  return { safety, production, quality, repairCost };
}

/** A source from JSON, or null when it isn't one. */
export function criticalitySourceOf(value: unknown): CriticalitySource {
  if (
    !isObject(value) ||
    (value.kind !== "parent" && value.kind !== "type") ||
    typeof value.id !== "string" ||
    typeof value.name !== "string"
  )
    return null;
  return { kind: value.kind, id: value.id, name: value.name };
}

/** Provenance from JSON; anything that isn't a changer is left out. */
export function criticalityByOf(value: unknown): CriticalityBy {
  if (!isObject(value)) return {};
  const by: CriticalityBy = {};
  for (const q of criticalityQuestions) {
    const entry = value[q];
    if (
      isObject(entry) &&
      typeof entry.person_id === "string" &&
      typeof entry.name === "string"
    )
      by[q] = {
        person_id: entry.person_id,
        name: entry.name,
        ...(typeof entry.changed_at === "string" &&
        Number.isFinite(Date.parse(entry.changed_at))
          ? { changed_at: entry.changed_at }
          : {}),
      };
  }
  return by;
}
