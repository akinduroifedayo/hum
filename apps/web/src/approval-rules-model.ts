import { t } from "@hum/i18n/web";
import {
  APPROVAL_RULE_NAME_MAX,
  type ApprovalChoices,
  type ApprovalRule,
  type ApprovalRuleField,
  type ApprovalRuleInput,
  type ApprovalRulesError,
  type ApprovalRulesView,
  type ApprovalWaiting,
  approvalOverlap,
  estimatedCostText,
  type Role,
  roleName,
  siteClock,
  type WorkType,
  workTypeLabels,
} from "@hum/session";
import type { Failure } from "./api-call.ts";
import { whoWaits } from "./work-order-approval-model.ts";
import { typedCost } from "./work-orders-model.ts";

type Conditions = Pick<ApprovalRule, "work_type" | "cost_over" | "place">;

export function matchesText(rule: Conditions, currency: string): string {
  const type = rule.work_type && workTypeLabels[rule.work_type];
  const place = rule.place?.name;
  const amount =
    rule.cost_over === null
      ? null
      : estimatedCostText(currency, rule.cost_over);
  if (type && place && amount)
    return t("web.approvalRules.matches.typePlaceCost", {
      type,
      place,
      amount,
    });
  if (type && place)
    return t("web.approvalRules.matches.typePlace", { type, place });
  if (type && amount)
    return t("web.approvalRules.matches.typeCost", { type, amount });
  if (place && amount)
    return t("web.approvalRules.matches.placeCost", { place, amount });
  if (type) return t("web.approvalRules.matches.type", { type });
  if (place) return t("web.approvalRules.matches.place", { place });
  if (amount) return t("web.approvalRules.matches.cost", { amount });
  return t("web.approvalRules.matches.every");
}

export function decidesText({ approver, backup }: ApprovalRule): string {
  return approver.kind === "role"
    ? t("web.approvalRules.decides.role", {
        role: roleName(approver.role),
        backup: backup.name,
      })
    : t("web.approvalRules.decides.person", {
        approver: approver.name,
        backup: backup.name,
      });
}

export function goneText({ approver, backup }: ApprovalRule): string | null {
  const decides =
    approver.kind === "role" ? approver.holders > 0 : approver.can_decide;
  if (decides)
    return backup.can_decide
      ? null
      : t("web.approvalRules.gone.backup", { backup: backup.name });
  if (!backup.can_decide) return t("web.approvalRules.gone.both");
  if (approver.kind === "person")
    return t("web.approvalRules.gone.approver", {
      approver: approver.name,
      backup: backup.name,
    });
  return approver.role === "Admin"
    ? t("web.approvalRules.gone.roleAdmin", { backup: backup.name })
    : t("web.approvalRules.gone.role", {
        role: roleName(approver.role),
        backup: backup.name,
      });
}

/**
 * The highest rule above `position` that is on and can match the same work,
 * so decides instead. Null for a rule that is off.
 */
export function overlapAbove(
  rules: readonly ApprovalRule[],
  rule: Conditions & { id?: string; enabled: boolean },
  position: number,
  places: ApprovalChoices["places"],
): ApprovalRule | null {
  if (!rule.enabled) return null;
  const overlaps = approvalOverlap(places);
  return (
    rules
      .slice(0, position)
      .find((r) => r.enabled && r.id !== rule.id && overlaps(r, rule)) ?? null
  );
}

export function movedTo(
  rules: readonly ApprovalRule[],
  id: string,
  index: number,
): { from: string[]; to: string[] } {
  const from = rules.map((r) => r.id);
  const to = from.filter((other) => other !== id);
  to.splice(index, 0, id);
  return { from, to };
}

type RuleBox = { getBoundingClientRect(): { top: number; bottom: number } };

/** Capture the keyboard move before sending it. Measure only after the
 * list reorders, and leave a new focus or scroll position alone. */
export function followRuleMove(
  more: RuleBox & { matches(selector: string): boolean },
  pane: RuleBox & Pick<Element, "scrollTop">,
) {
  const keyboard = more.matches(":focus-visible");
  const start = pane.scrollTop;
  return () => {
    if (
      !keyboard ||
      !more.matches(":focus-visible") ||
      pane.scrollTop !== start
    )
      return;
    const button = more.getBoundingClientRect();
    const view = pane.getBoundingClientRect();
    // The button's 2px outline has a 2px offset. Round fractional edges out.
    const ring = 4;
    if (button.top - ring < view.top)
      pane.scrollTop += Math.floor(button.top - ring - view.top);
    else if (button.bottom + ring > view.bottom)
      pane.scrollTop += Math.ceil(button.bottom + ring - view.bottom);
  };
}

export interface RuleDraft {
  name: string;
  work_type: WorkType | "";
  cost: string;
  /** Kept whole, so a place that leaves the list is still what was chosen. */
  place: ApprovalRule["place"];
  /** What is typed in the place field, or null while it shows `place`. */
  placeText: string | null;
  by: "person" | "role";
  person: string;
  role: Role | "";
  backup: string;
  forbid_own_request: boolean;
}

/** A person who can no longer decide is left out, so has to be chosen again. */
export function draftOfRule(rule: ApprovalRule | null): RuleDraft {
  const person = rule?.approver.kind === "person" ? rule.approver : null;
  return {
    name: rule?.name ?? "",
    work_type: rule?.work_type ?? "",
    cost: String(rule?.cost_over ?? ""),
    place: rule?.place ?? null,
    placeText: null,
    by: rule?.approver.kind ?? "person",
    person: person?.can_decide ? person.id : "",
    role: rule?.approver.kind === "role" ? rule.approver.role : "",
    backup: rule?.backup.can_decide ? rule.backup.id : "",
    forbid_own_request: rule?.forbid_own_request ?? false,
  };
}

/** Typing keeps the chosen place. Only emptying the field lets go of it. */
export const typedPlace = (text: string): Partial<RuleDraft> =>
  text.trim() ? { placeText: text } : { place: null, placeText: null };

/**
 * What the list reports: a place picked, or on leaving the field the one
 * already chosen, whose name comes back. With none chosen the text stays.
 */
export const pickedPlace = (
  place: ApprovalRule["place"],
): Partial<RuleDraft> => (place === null ? {} : { place, placeText: null });

const placeUnchosen = ({ place, placeText }: RuleDraft) =>
  place === null && placeText !== null;

/**
 * A typed limit, which may be written as the empty field shows it: $2,500.
 * Null only when nothing is typed: a currency sign alone is a mistake.
 */
function typedLimit(text: string): number | null | undefined {
  const typed = text.trim();
  if (typed === "") return null;
  const amount = typed
    .replace(/^[A-Z]{0,3}\p{Sc}\s*/u, "")
    .replace(/^\d{1,3}(?:,\d{3})+(?=\.|$)/, (n) => n.replaceAll(",", ""));
  return typedCost(amount) ?? undefined;
}

/** What the draft matches as typed so far, or null while part of that is wrong. */
export function draftConditions(draft: RuleDraft): Conditions | null {
  const cost_over = typedLimit(draft.cost);
  if (cost_over === undefined || placeUnchosen(draft)) return null;
  return {
    work_type: draft.work_type || null,
    cost_over,
    place: draft.place,
  };
}

export type RuleProblems = Partial<Record<ApprovalRuleField, string>>;

/** `places`: every place the site has now, retired ones too. */
export function ruleProblems(
  draft: RuleDraft,
  currency: string,
  places: ApprovalChoices["places"],
): RuleProblems {
  const problems: RuleProblems = {};
  const name = draft.name.trim();
  if (!name) problems.name = t("web.approvalRules.noName");
  else if (name.length > APPROVAL_RULE_NAME_MAX)
    problems.name = t("web.approvalRules.longName", {
      max: APPROVAL_RULE_NAME_MAX,
    });
  if (typedLimit(draft.cost) === undefined)
    problems.cost_over = t("web.estimatedCost.invalid", {
      limit: estimatedCostText(currency, 10_000_000_000),
    });
  const { place } = draft;
  if (placeUnchosen(draft)) problems.place = t("web.approvalRules.choosePlace");
  else if (place && !places.some((p) => p.id === place.id))
    problems.place = t("web.approvalRules.noPlace");
  if (!(draft.by === "role" ? draft.role : draft.person))
    problems.approver = t("web.approvalRules.noApprover");
  if (!draft.backup) problems.backup = t("web.approvalRules.noBackup");
  else if (draft.by === "person" && draft.backup === draft.person)
    problems.backup = t("web.approvalRules.sameBackup");
  return problems;
}

/** The rule to send, once `ruleProblems` finds nothing. */
export function ruleInput(draft: RuleDraft): ApprovalRuleInput {
  const { place } = draft;
  return {
    name: draft.name.trim(),
    work_type: draft.work_type || null,
    cost_over: typedLimit(draft.cost) ?? null,
    location_id: place?.kind === "location" ? place.id : null,
    asset_id: place?.kind === "asset" ? place.id : null,
    approver_person_id: draft.by === "person" ? draft.person : null,
    approver_role: draft.by === "role" ? draft.role || null : null,
    backup_person_id: draft.backup,
    forbid_own_request: draft.forbid_own_request,
  };
}

/** The answers only this page's writes give; anything else is `null`. */
export function parseApprovalRulesError(
  body: unknown,
): ApprovalRulesError | null {
  const error = (body as { error?: unknown } | null | undefined)?.error;
  return error === "not_found" ||
    error === "role_refused" ||
    error === "bad_request" ||
    error === "invalid" ||
    error === "id_taken" ||
    error === "approval_rule_changed" ||
    error === "approval_order_changed"
    ? (body as ApprovalRulesError)
    : null;
}

export function refusedText(field: ApprovalRuleField): RuleProblems {
  if (field === "place") return { place: t("web.approvalRules.noPlace") };
  if (field === "approver" || field === "backup")
    return { [field]: t("web.approvalRules.notHere") };
  return {};
}

export function failureText(
  failure: Failure<ApprovalRulesError>,
  timeZone: string,
): string {
  switch (failure.error) {
    case "no_connection":
      return t("web.approvalRules.noAnswer");
    case "not_found":
      return t("web.approvalRules.ruleGone");
    case "id_taken":
      return t("web.approvalRules.alreadyAdded");
    case "approval_order_changed":
      return t("web.approvalRules.orderChanged");
    case "approval_rule_changed": {
      const time = siteClock(failure.at, timeZone);
      return failure.by
        ? t("web.approvalRules.changedBy", { name: failure.by, time })
        : t("web.approvalRules.changed", { time });
    }
    default:
      return t("web.approvalRules.failed");
  }
}

/** What switching off or removing ends: a rule's approvals, or every rule's. */
export type Ending =
  | { kind: "site"; site: string }
  | { kind: "off" | "remove"; rule: ApprovalRule };

/** The work that waits under a rule, or under any, oldest first. */
export function waitingUnder(
  { waiting = [] }: ApprovalRulesView,
  rule: Pick<ApprovalRule, "id"> | null,
): ApprovalWaiting[] {
  return waiting.filter(({ rule_id }) => !rule || rule_id === rule.id);
}

/** The words of the dialog that comes first when approvals would end. */
export function endingWords(
  ending: Ending,
  waiting: readonly ApprovalWaiting[],
) {
  const count = waiting.length;
  const remove = ending.kind === "remove";
  const [first, ...rest] = new Set(waiting.map((work) => whoWaits(work)));
  const body =
    ending.kind === "site"
      ? t("web.approvalRules.endsSite", { count })
      : first && rest.length === 0
        ? t("web.approvalRules.endsFor", { count, who: first })
        : t("web.approvalRules.ends", { count });
  return {
    title:
      ending.kind === "site"
        ? t("web.approvalRules.offSiteTitle", { site: ending.site })
        : t(
            remove
              ? "web.approvalRules.removeTitle"
              : "web.approvalRules.offTitle",
            { name: ending.rule.name },
          ),
    body,
    keeps: t(
      remove
        ? "web.approvalRules.endsKeeps"
        : ending.kind === "site"
          ? "web.approvalRules.endsKeepsSite"
          : "web.approvalRules.endsKeepsRule",
    ),
    cancel: t(remove ? "web.approvalRules.keep" : "web.approvalRules.keepOn"),
    confirm: t(
      remove ? "web.approvalRules.removeEnds" : "web.approvalRules.offEnds",
      { count },
    ),
    busy: t(
      remove ? "web.approvalRules.removing" : "web.approvalRules.switchingOff",
    ),
  };
}
