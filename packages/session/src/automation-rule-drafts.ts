import {
  type AutomationRule,
  type AutomationRuleInput,
  type AutomationRulesError,
  parseAutomationRules,
  parseRulePreview,
  type RuleAction,
  type RuleCondition,
  type RulePreviewView,
  type RuleRefKind,
  readRuleActions,
  readRuleConditions,
  ruleEventConditions,
  ruleRefKinds,
  type UnavailableRule,
} from "./automation-rules.ts";
import {
  isObject,
  isUuid,
  list,
  object,
  SessionViewError,
  str,
  strOrNull,
} from "./parse.ts";

/**
 * Describing an automation rule in plain words (#1505, Automation rule 11), as
 * the server and the rule editor share it.
 *
 * Whether to show `Describe a rule`: `can_describe` on the rules list
 * (`AutomationRulesView`). Reading it sends nothing.
 *
 * 1. `POST /api/sites/:siteId/automation-rules/draft` with `RuleDraftRequest`
 *    answers `RuleDraftReply`, always 200. It is the only call that sends
 *    anything to the site's provider, once. It saves nothing.
 * 2. The person changes what they like. When the event, a condition or an
 *    action isn't what `preview` was run for, when there is no `preview`, or when the last
 *    one is over an hour old, run `POST …/automation-rules/preview` again.
 * 3. `POST …/automation-rules/draft/decision` with `RuleDraftDecisionRequest`
 *    answers `RuleDraftDecided`. A confirmed rule is saved off, last in the
 *    list. Switching it on is its own step with its own preview, as for any
 *    rule.
 *
 * Either may answer `RuleDraftError`.
 *
 * A lost answer: send the same decision again, with the same `rule.id`. It
 * answers as the first did and adds nothing, even when the rule was changed or
 * removed since. Choose the `id` once per draft and keep it for each retry.
 */
export interface RuleDraftRequest {
  /** The person's words, up to `MAX_RULE_REQUEST` characters. */
  request: string;
}
export const MAX_RULE_REQUEST = 1000;

export interface RuleDraftDecisionRequest {
  /** From the draft, as it came. Good for a day, for this person and site. */
  proof: string;
  /**
   * The whole rule as confirmed, under an id the page chose, or null to reject
   * the draft. The server works out whether it was edited.
   */
  rule: (AutomationRuleInput & { id: string }) | null;
  /**
   * The `key` of a preview this person ran in the last hour, the draft's own
   * included, for exactly this event, these conditions and these actions. Not needed to reject.
   */
  preview_key?: string | null;
}

/** What a rule never does (Automation rule 4, AI rule 5), and why a request is declined. */
export const ruleDraftRefusals = [
  "stock",
  "purchasing",
  "request_decision",
  "status",
  "priority",
  "readiness_met",
  "safety",
  "delete",
  "overwrite",
] as const;
export type RuleDraftRefusal =
  | (typeof ruleDraftRefusals)[number]
  /** A link or a key, which Hum doesn't send to the provider. */
  | "secret"
  /** Nothing in the words could be used. */
  | "not_a_rule";

/** Everything a rule may do (Automation rule 3), by the name a draft gives it. */
export const ruleDraftActionKinds = [
  "notify",
  "fill_blanks",
  "choose_readiness",
  "use_checklist",
  "raise_work_order",
  "suggest_purchase",
  "call_webhook",
] as const;
export type RuleDraftActionKind = (typeof ruleDraftActionKinds)[number];

const conditionKinds: readonly RuleCondition["kind"][] = [
  ...new Set(Object.values(ruleEventConditions).flat()),
];

/**
 * Why something the person asked for is left to them. An edit can clear the
 * first group; `draft_unsettled` lists what is still open.
 *
 * - `missing`, `not_found`, `ambiguous`, `unconfirmed`, `does_not_fit_event`,
 *   `more_than_one`: cleared by supplying that part. A name or an event: any.
 *   A condition: a new one of the same `kind`. An action: a new recipient of
 *   the same `kind`, or any new recipient when `kind` isn't one. Without a
 *   `kind`, any other action too. Each new part
 *   clears one item; the clashing values of `more_than_one` need one between
 *   them.
 * - `any_status`, `not_used`: no edit clears these. The words need changing and
 *   drafting again, or the draft is rejected.
 * - `not_available`, `by_hand`: shown, but never stop a confirmation.
 */
export const ruleDraftReasons = [
  "missing",
  /** No usable record here has the name. */
  "not_found",
  /** More than one record has it. */
  "ambiguous",
  /** The words don't clearly say the value the provider gave. */
  "unconfirmed",
  "does_not_fit_event",
  /** Two values for one condition: "or" is a second rule (rule 2). */
  "more_than_one",
  /** The event is any move of the status; a rule can't name one. */
  "any_status",
  "not_available",
  "by_hand",
  /** Words no part of the draft rests on. */
  "not_used",
] as const;

const fields = ["name", "event", "conditions", "actions"] as const;

/** Something the person asked for that the draft leaves to them. */
export interface RuleDraftUnsettled {
  /** The part of the rule it belongs under; `request` for words left over. */
  field: keyof AutomationRuleInput | "request";
  /** The condition, action or kind of recipient, when there is one. */
  kind:
    | RuleCondition["kind"]
    | RuleDraftActionKind
    | RuleRefKind
    | "role"
    | null;
  /** The person's own words. */
  said: string | null;
  reason: (typeof ruleDraftReasons)[number];
}

/** The three groups and the name; what isn't settled is null or absent. */
export interface RuleDraftFields {
  name: string | null;
  event: AutomationRuleInput["event"] | null;
  conditions: RuleCondition[];
  actions: RuleAction[];
}

export type RuleDraftReply =
  | {
      kind: "draft";
      /** Goes back with the person's decision. It proves what was drafted, and for whom and where. */
      proof: string;
      /** Every value in it is Hum's draft, to be marked AI. */
      draft: RuleDraftFields;
      unsettled: RuleDraftUnsettled[];
      /** Null while the event, a condition or any of the words is unsettled: it would count too much. */
      preview: RulePreviewView | null;
    }
  /** What was asked can't be a rule. Keep the words in the box. */
  | { kind: "declined"; reason: RuleDraftRefusal }
  /** `unavailable`: the provider is down, slow or gave no usable answer. */
  | { kind: "none"; reason: "ai_off" | "unavailable" };

export interface RuleDraftDecided {
  decision: "accepted" | "edited" | "rejected";
  /** What the person set or changed. Empty unless `edited`. */
  edited: (keyof AutomationRuleInput)[];
  /** The rule it made, also when it was removed since; null when rejected. */
  rule_id: string | null;
  /** The site's rules as they are now, in the order they run. */
  rules: AutomationRule[];
  /** The rules Hum couldn't read, as in `AutomationRulesView`. */
  unavailable?: UnavailableRule[];
}

/**
 * Both calls also give a rule's own errors: `not_found` 404, `role_refused`
 * 403, `bad_request` 400 (a decision with no `rule`), `invalid` 400 with the
 * first `field` of the rule that can't be used, and `preview_needed` 409.
 */
export type RuleDraftError =
  | AutomationRulesError
  /** 400. Not words Hum can read: none, or too many. */
  | { error: "invalid"; field: "request" }
  /** 409. This server cannot verify the draft. Another server may still accept it. */
  | { error: "draft_not_found" }
  /** 409. Verified, expired and still undecided. */
  | { error: "draft_expired" }
  /** 409. Read the list for the rule actually saved, even from another tab. */
  | { error: "draft_decided"; rule_id: string | null }
  /** 409. The rule doesn't supply these yet. */
  | { error: "draft_unsettled"; open: RuleDraftUnsettled[] };

function oneOf<T extends string>(
  value: unknown,
  known: readonly T[],
  path: string,
): T {
  const found = known.find((k) => k === value);
  if (!found) throw new SessionViewError(path);
  return found;
}
const orNull = <T>(value: unknown, read: (value: unknown) => T) =>
  value === null ? null : read(value);

const unsettledKinds = [
  ...conditionKinds,
  ...ruleDraftActionKinds,
  ...ruleRefKinds,
  "role",
] as const;

function parseUnsettled(value: unknown): RuleDraftUnsettled {
  const item = object(value, "unsettled");
  return {
    field: oneOf(item.field, [...fields, "request"], "unsettled.field"),
    kind: orNull(item.kind, (kind) =>
      oneOf(kind, unsettledKinds, "unsettled.kind"),
    ),
    said: strOrNull(item.said, "unsettled.said"),
    reason: oneOf(item.reason, ruleDraftReasons, "unsettled.reason"),
  };
}

function parseFields(value: unknown): RuleDraftFields {
  const draft = object(value, "draft");
  const conditions = readRuleConditions(draft.conditions);
  const actions = readRuleActions(draft.actions);
  if (!conditions) throw new SessionViewError("draft.conditions");
  if (!actions) throw new SessionViewError("draft.actions");
  const events = Object.keys(
    ruleEventConditions,
  ) as (keyof typeof ruleEventConditions)[];
  return {
    name: strOrNull(draft.name, "draft.name"),
    event: orNull(draft.event, (event) => oneOf(event, events, "draft.event")),
    conditions,
    actions,
  };
}

export function parseRuleDraftReply(body: unknown): RuleDraftReply {
  const reply = object(body, "rule_draft");
  switch (reply.kind) {
    case "draft":
      return {
        kind: reply.kind,
        proof: str(reply.proof, "rule_draft.proof"),
        draft: parseFields(reply.draft),
        unsettled: list(reply.unsettled, "unsettled").map(parseUnsettled),
        preview: orNull(reply.preview, parseRulePreview),
      };
    case "declined":
      return {
        kind: reply.kind,
        reason: oneOf(
          reply.reason,
          [...ruleDraftRefusals, "secret", "not_a_rule"],
          "rule_draft.reason",
        ),
      };
    case "none":
      return {
        kind: reply.kind,
        reason: oneOf(
          reply.reason,
          ["ai_off", "unavailable"],
          "rule_draft.reason",
        ),
      };
  }
  throw new SessionViewError("rule_draft.kind");
}

export function parseRuleDraftDecided(body: unknown): RuleDraftDecided {
  const raw = object(body, "rule_draft_decided");
  const decision = oneOf(
    raw.decision,
    ["accepted", "edited", "rejected"],
    "rule_draft_decided.decision",
  );
  const { rule_id } = raw;
  if (decision === "rejected" ? rule_id !== null : !isUuid(rule_id))
    throw new SessionViewError("rule_draft_decided.rule_id");
  const edited = list(raw.edited, "edited").map((field) =>
    oneOf(field, fields, "edited"),
  );
  const hasEdits = edited.length > 0;
  if ((decision === "edited") !== hasEdits)
    throw new SessionViewError("rule_draft_decided.edited");
  return {
    decision,
    edited,
    rule_id: strOrNull(rule_id, "rule_draft_decided.rule_id"),
    ...parseAutomationRules({
      rules: raw.rules,
      unavailable: raw.unavailable,
    }),
  };
}

/** The errors only drafting and deciding give. Anything else is null, for the rules' own reader. */
export function parseRuleDraftError(
  body: unknown,
): Exclude<RuleDraftError, AutomationRulesError> | null {
  if (!isObject(body)) return null;
  switch (body.error) {
    case "draft_not_found":
    case "draft_expired":
      return { error: body.error };
    case "draft_decided":
      return body.rule_id === null || isUuid(body.rule_id)
        ? { error: body.error, rule_id: body.rule_id }
        : null;
    case "invalid":
      return body.field === "request"
        ? { error: body.error, field: body.field }
        : null;
    case "draft_unsettled":
      try {
        return {
          error: body.error,
          open: list(body.open, "open").map(parseUnsettled),
        };
      } catch (err) {
        if (err instanceof SessionViewError) return null;
        throw err;
      }
    default:
      return null;
  }
}
