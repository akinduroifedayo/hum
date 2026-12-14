import { t } from "@hum/i18n/mobile";
import {
  type AssetType,
  type AssetTypeActivity,
  type AssetTypeField,
  type CriticalityAnswers,
  type CriticalityLevel,
  type CriticalityQuestion,
  criticalityLabels,
  criticalityLevel,
  criticalitySetBy,
  drawingName,
  fieldKindLabels,
  isFieldKind,
} from "@hum/session";
import { activity, criticality, removeField, typePage } from "./copy.ts";

/** `Number (mm) · Required` */
export function fieldLine(field: AssetTypeField): string {
  return typePage.fieldLine(
    fieldKindLabels[field.kind],
    field.kind === "number" ? field.unit : undefined,
    field.required,
  );
}

export interface CritSummary {
  level: CriticalityLevel;
  question: CriticalityQuestion;
  /** `Production 4` */
  setter: string;
  /** `Set by the highest answer: Production 4. 5 is A, …` */
  body: string;
}

/** The level and the one answer that sets it; null when not scored. */
export function critSummary(
  answers: CriticalityAnswers | null,
): CritSummary | null {
  const level = criticalityLevel(answers);
  const question = criticalitySetBy(answers);
  if (!answers || !level || !question) return null;
  const label = criticalityLabels[question];
  return {
    level,
    question,
    setter: criticality.setter(label, answers[question]),
    body: criticality.levelBody(label, answers[question]),
  };
}

/**
 * What `Archive` does on this type: hidden on starter and archived types and
 * for anyone who may not edit; blocked while any asset in the organisation
 * uses it; otherwise a confirm.
 */
export function archiveAction(
  type: AssetType,
  mayEdit: boolean,
): "hidden" | "blocked" | "confirm" {
  if (!mayEdit || type.starter || type.archivedAt !== null) return "hidden";
  return type.totalCount > 0 ? "blocked" : "confirm";
}

/** The row menu's reorder choices for the field at `index`. */
export function moves(
  fields: readonly AssetTypeField[],
  index: number,
): ("up" | "down")[] {
  const out: ("up" | "down")[] = [];
  if (index > 0) out.push("up");
  if (index < fields.length - 1) out.push("down");
  return out;
}

export interface RemoveImpact {
  heading: string;
  /** null: no asset has a value, so nothing is kept read-only. */
  impact: string | null;
  samples: { code: string; value: string }[];
  /** `and 116 more Conveyor assets`, or null. */
  more: string | null;
  rules: string[];
}

/**
 * Exactly what removing a field does (Foundation rule 12): how many assets in
 * the organisation keep a value, a few of them, and the rules.
 */
export function removeImpact(
  type: AssetType,
  field: AssetTypeField,
  shown = 3,
): RemoveImpact {
  const samples = field.samples.slice(0, shown);
  const rest = field.usedOn - samples.length;
  const used = field.usedOn > 0;
  return {
    heading: removeField.heading(field.name, type.name),
    impact: used
      ? removeField.impact(field.usedOn, type.totalCount, type.name)
      : null,
    samples,
    more: used && rest > 0 ? removeField.more(rest, type.name) : null,
    rules: [
      removeField.ruleStops(field.name, type.name),
      ...(used ? [removeField.ruleKept(field.usedOn)] : []),
      removeField.ruleNothing,
      removeField.ruleReAdd,
    ],
  };
}

/** `2 Dec 2026` in the site's time zone (Foundation rule 13). */
export function dayLabel(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone,
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

/** `2 Dec 2026, 14:05` in the site's time zone. */
export function timeLabel(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone,
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

const actionLabels: Record<string, string> = {
  create: t("mobile.asset-types.page.actionLabels.create"),
  "edit-type": t("mobile.asset-types.page.actionLabels.edit-type"),
  "set-defaults": t("mobile.asset-types.page.actionLabels.set-defaults"),
  "add-field": t("mobile.asset-types.page.actionLabels.add-field"),
  "edit-field": t("mobile.asset-types.page.actionLabels.edit-field"),
  "move-field": t("mobile.asset-types.page.actionLabels.move-field"),
  "remove-field": t("mobile.asset-types.page.actionLabels.remove-field"),
  "add-default-pm": t("mobile.asset-types.page.actionLabels.add-default-pm"),
  "edit-default-pm": t("mobile.asset-types.page.actionLabels.edit-default-pm"),
  "move-default-pm": t("mobile.asset-types.page.actionLabels.move-default-pm"),
  "remove-default-pm": t(
    "mobile.asset-types.page.actionLabels.remove-default-pm",
  ),
  archive: t("mobile.asset-types.page.actionLabels.archive"),
  restore: t("mobile.asset-types.page.actionLabels.restore"),
  update: t("mobile.asset-types.page.actionLabels.update"),
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const critText = (value: unknown) => {
  const level = criticalityLevel(value as CriticalityAnswers | null);
  return level
    ? t("mobile.asset-types.page.critText", { level })
    : t("mobile.asset-types.page.critText.2");
};

const text = (value: unknown) => (typeof value === "string" ? value : null);

const drawingText = (value: unknown): string =>
  (typeof value === "string" ? drawingName(value) : undefined) ??
  t("mobile.asset-types.page.drawingText");

/** What changed on one field between two stored copies of it. */
function fieldEdits(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): string[] {
  const name = text(after.name) ?? "";
  const lines: string[] = [];
  if (text(before.name) !== null && before.name !== after.name)
    lines.push(activity.renamed(text(before.name) ?? "", name));
  if (before.required !== after.required)
    lines.push(activity.required(name, after.required === true));
  if ((text(before.unit) ?? "") !== (text(after.unit) ?? ""))
    lines.push(
      activity.unit(name, text(before.unit) ?? "", text(after.unit) ?? ""),
    );
  if (
    isFieldKind(before.kind) &&
    isFieldKind(after.kind) &&
    before.kind !== after.kind
  )
    lines.push(
      activity.kind(
        name,
        fieldKindLabels[before.kind],
        fieldKindLabels[after.kind],
      ),
    );
  if (
    lines.length === 0 &&
    JSON.stringify(before.options) !== JSON.stringify(after.options)
  )
    lines.push(activity.choices(name));
  return lines;
}

/**
 * Plain lines for what an Activity entry changed, read from the server's
 * before and after: the field added, edited or removed (its values kept), the
 * new field order, or the type's name, drawing and default level.
 */
export function activityChanges(entry: AssetTypeActivity): string[] {
  const before = isObject(entry.before) ? entry.before : {};
  const after = isObject(entry.after) ? entry.after : {};
  switch (entry.action) {
    case "create": {
      const n = Array.isArray(after.fields) ? after.fields.length : 0;
      return [activity.created(n)];
    }
    case "add-field":
      return text(after.name) ? [activity.added(text(after.name) ?? "")] : [];
    case "remove-field":
      return text(after.name) ? [activity.removed(text(after.name) ?? "")] : [];
    case "edit-field":
      return fieldEdits(before, after);
    case "move-field":
      return Array.isArray(entry.after) &&
        entry.after.every((n) => typeof n === "string")
        ? [activity.order(entry.after as string[])]
        : [];
    case "archive":
    case "restore":
    case "add-default-pm":
    case "edit-default-pm":
    case "move-default-pm":
    case "remove-default-pm":
      return [];
  }
  const lines: string[] = [];
  if ("name" in after && before.name !== after.name)
    lines.push(activity.name(text(before.name) ?? "", text(after.name) ?? ""));
  if ("drawing" in after && before.drawing !== after.drawing)
    lines.push(
      activity.drawing(drawingText(before.drawing), drawingText(after.drawing)),
    );
  if ("defaults" in after)
    lines.push(
      activity.defaults(critText(before.defaults), critText(after.defaults)),
    );
  return lines;
}

export function activityTitle(entry: AssetTypeActivity): string {
  return actionLabels[entry.action] ?? actionLabels.update ?? "";
}
