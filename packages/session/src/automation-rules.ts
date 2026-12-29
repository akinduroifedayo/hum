import type { CriticalityLevel } from "./asset-types.ts";
import {
  isPlanningAction,
  type PlanningAction,
  planningTargets,
  readPlanningAction,
} from "./automation-planning.ts";
import {
  readSuggestPurchase,
  type SuggestPurchaseAction,
} from "./automation-purchase.ts";
import type { Meter } from "./meters.ts";
import { NOTIFICATION_EVENTS, type NotificationKind } from "./notifications.ts";
import {
  amount,
  bool,
  isObject,
  isUuid,
  list,
  object,
  SessionViewError,
  str,
  strOrNull,
} from "./parse.ts";
import { can, type Role, roles } from "./roles.ts";
import { isDay } from "./schedule.ts";
import {
  criticalityLevels,
  isPriority,
  isUrgency,
  type Priority,
  type Urgency,
} from "./work-order-priority.ts";
import { isWorkType, titleProblem, type WorkType } from "./work-orders.ts";

/**
 * A site's automation rules (#1494; Automation rules 1 to 8), as the server,
 * the web and the phone share them.
 */

/** Who builds, switches on, pauses and orders a site's rules (rule 1). */
export const ruleBuilderRoles: readonly Role[] = roles.filter((role) =>
  can(role, "buildAutomationRules"),
);

/** The roles a rule may tell: every one with an inbox (Notifications rule 1). */
export const ruleRecipientRoles: readonly Role[] = roles.filter(
  (r) => r !== "Requester",
);

/** Hum pauses a rule that runs more often than this in an hour (rule 9). */
export const MOST_RUNS_AN_HOUR = 100;

const AUTOMATION_RULE_NAME_MAX = 100;
const RULE_TITLE_WORDS_MAX = 200;
const METER_UNIT_MAX = 32;
/** The most conditions, actions, or people in one action. */
const LIST_MAX = 100;

const ANY_RECORD = ["location", "raised_by"] as const;
const ON_ASSET = [...ANY_RECORD, "asset", "asset_type", "criticality"] as const;
const WORK = [
  ...ON_ASSET,
  "work_type",
  "sub_type",
  "urgency",
  "title_words",
] as const;
const WORK_ORDER = [...WORK, "priority", "crew", "shift"] as const;

/** The events a rule can start from, each with the conditions that fit it. */
export const ruleEventConditions = {
  work_order_created: WORK_ORDER,
  work_order_status_moved: WORK_ORDER,
  asset_created: ON_ASSET,
  asset_changed: ON_ASSET,
  location_created: ANY_RECORD,
  location_changed: ANY_RECORD,
  pm_created: WORK,
  pm_changed: WORK,
  approval_waiting: WORK_ORDER,
  approval_approved: WORK_ORDER,
  approval_rejected: WORK_ORDER,
  approval_reassigned: WORK_ORDER,
  work_on_hold: WORK_ORDER,
  work_moved_back: WORK_ORDER,
  work_cancelled: WORK_ORDER,
  work_reopened: WORK_ORDER,
  breakdown_on_the_spot: WORK_ORDER,
  safety_on_the_spot: WORK_ORDER,
  priority_one_created: WORK_ORDER,
  work_commented: WORK_ORDER,
  pm_work_order_created: WORK_ORDER,
  work_assigned: WORK_ORDER,
  work_rescheduled: WORK_ORDER,
  /** Once for each of its lead's shifts, when Hum finds it due, and again when it turns overdue in one. */
  work_due: WORK_ORDER,
  /** On both work orders: the one that gave the parts up and the one that got them. */
  work_parts_moved: WORK_ORDER,
  work_parts_short: WORK_ORDER,
  work_parts_issued: WORK_ORDER,
  work_parts_returned: WORK_ORDER,
  work_parts_picked: WORK_ORDER,
  work_parts_kit_ready: WORK_ORDER,
  pm_cycle_outcome_recorded: WORK,
  /** Its asset is the meter's, and its `raised_by` is whoever took the reading. */
  meter_reading_confirmed: [...ON_ASSET, "reading"],
} satisfies Partial<Record<NotificationKind, readonly RuleCondition["kind"][]>>;
export type RuleEventKind = keyof typeof ruleEventConditions;

/** Who made a change an automation rule made: Hum, for the rule. */
export const AUTOMATION_ACTOR = "system:automation";

/** Whether a rule on the event may plan its work order: fill gaps, choose checks, use a checklist. */
export const isWorkOrderEvent = (event: RuleEventKind): boolean =>
  NOTIFICATION_EVENTS[event].record === "work_order";

/** Whether a rule on the event may raise a work order: its record is an asset, or can have one. */
export const mayRaiseWork = (event: RuleEventKind): boolean =>
  (ruleEventConditions[event] as readonly string[]).includes("asset");

/** A condition that names a record or a person, by id. */
const ID_CONDITIONS = [
  "sub_type",
  "asset",
  "asset_type",
  /** The location and anything under it. */
  "location",
  "crew",
  /** The shift the work is planned on. */
  "shift",
  /** Who made the record, as `created_by` has it, not who caused the event. */
  "raised_by",
] as const;
type IdCondition = (typeof ID_CONDITIONS)[number];

/**
 * A confirmed reading past a limit (Automation rule 2), of one meter or of
 * every meter of a kind and unit. A limit is never read against another unit:
 * a meter of the kind in another one isn't covered. A reading at the limit is
 * neither over nor under it.
 */
export type ReadingTest = (
  | { meter_id: string }
  | { meter_kind: Meter["kind"] }
) & {
  is: "over" | "under";
  limit: number;
  /** The meter's unit as the author saw it. The limit means nothing in another. */
  unit: string;
};

/** One condition. All of a rule's must match; "or" is a second rule (rule 2). */
export type RuleCondition =
  | { kind: "work_type"; value: WorkType }
  | { kind: "priority"; value: Priority }
  | { kind: "urgency"; value: Urgency }
  | { kind: "criticality"; value: CriticalityLevel }
  /** Every word, whole, in any order and letter case. */
  | { kind: "title_words"; value: string }
  | { kind: "reading"; value: ReadingTest }
  | { kind: IdCondition; value: string };

/**
 * Tells everyone it names, once each, in their inbox and as they have chosen.
 * Being named gives nobody a record: whether each may read it is checked when
 * the notice is sent (Notifications rule 7), and nothing here says so before.
 */
export interface NotifyAction {
  kind: "notify";
  people: string[];
  roles: Role[];
  crews: string[];
}

/**
 * Raises a work order To plan on the asset the event is about, unless this
 * rule already has one open there (Automation rule 3). The priority comes from
 * the site's table (WO rule 6).
 */
export interface RaiseWorkOrderAction {
  kind: "raise_work_order";
  title: string;
  work_type: WorkType;
  urgency: Urgency;
}

/**
 * Calls one of the site's webhooks (#1503, Automation rule 3), whatever events
 * the webhook itself asks for. Only a person picks it: an AI draft never does
 * (DESIGN.md, *Describing a rule*).
 */
export interface WebhookAction {
  kind: "webhook";
  webhook: string;
}
export type RuleAction =
  | NotifyAction
  | PlanningAction
  | RaiseWorkOrderAction
  | SuggestPurchaseAction
  | WebhookAction;

/** Whether a webhook sends now. `off` is after failures or since a restore. */
export type RuleWebhookState = "on" | "paused" | "off";

/** Why a rule's webhook call stopped, including calls with an unknown outcome. */
export const ruleCallSkips = [
  "paused",
  "off",
  "removed",
  /** The account it runs as has no role here, or may not see the record. */
  "no_access",
  /** The workspace may not send. */
  "workspace",
  "no_secret",
  "secret_unavailable",
  /** Its account or role changed while the call was being made. */
  "changed",
  /** Automatic dispatch started here, but no answer was recorded before it stopped. */
  "unconfirmed",
  /** It came from a package that doesn't say whether it had been sent, and this install won't send it. */
  "restore",
] as const;
export type RuleCallSkip = (typeof ruleCallSkips)[number];

export interface AutomationRuleInput {
  name: string;
  event: RuleEventKind;
  conditions: RuleCondition[];
  actions: RuleAction[];
}
export type AutomationRuleField = "id" | keyof AutomationRuleInput;

/** What a rule can name: a condition's kind, `person` for someone it tells, what an action fills in, a meter, a `part` it asks for, or a `webhook` it calls. */
const OTHER_REFS = [
  "person",
  "lead",
  "checklist_template",
  "meter",
  "part",
  "webhook",
] as const;
export type RuleRefKind = IdCondition | (typeof OTHER_REFS)[number];
export const ruleRefKinds: readonly RuleRefKind[] = [
  ...ID_CONDITIONS,
  ...OTHER_REFS,
];

export interface RuleChoice {
  id: string;
  code: string | null;
  name: string;
  /** Of a work sub-type; null for anything else. */
  work_type: WorkType | null;
  /** The location a location is in; null at the top, and for anything else. */
  parent_id: string | null;
  /** Of a meter, whose `code` is its asset's; null for anything else. */
  meter: Pick<Meter, "kind" | "unit"> | null;
  /** Of a webhook only. */
  state?: RuleWebhookState;
}
/** What someone who may build rules picks from. */
export type AutomationRuleChoices = Record<RuleRefKind, RuleChoice[]>;

/** Something a rule names, as it is now. */
export interface RuleRef {
  kind: RuleRefKind;
  id: string;
  code: string | null;
  name: string;
  /** Archived, removed or without access here: that part does nothing until it is changed. */
  gone: boolean;
  /** Of a webhook only. */
  state?: RuleWebhookState;
}

export type AutomationRuleState =
  /** Off, never switched on. */
  | { kind: "new" }
  | { kind: "on"; by: string; at: string }
  | { kind: "paused"; by: string; at: string }
  | {
      kind: "paused_by_hum";
      reason: "too_many_runs" | "author_gone";
      /** Null until Hum has recorded the pause. */
      at: string | null;
    }
  /**
   * Off since a restore or a copy: only an Admin switches it on (Import rule
   * 31). `at` is the site's day of the restore, `YYYY-MM-DD`; null when Hum
   * has no record of one.
   */
  | { kind: "restored"; at: string | null };

export interface AutomationRule extends Omit<AutomationRuleInput, "actions"> {
  /** `webhook` is null for a reader who may not build rules, such as an outside program. */
  actions: (
    | Exclude<RuleAction, WebhookAction>
    | { kind: "webhook"; webhook: string | null }
  )[];
  id: string;
  version: number;
  author: { id: string; name: string };
  state: AutomationRuleState;
  /** Switching it on needs the key of a preview of it as it is, what it does included. */
  needs_preview: boolean;
  refs: RuleRef[];
  /** Every run counts, also one with nothing to do. */
  runs: {
    /** Since the site's week began. */
    week: number;
    /** When it last ran; null when it never has. */
    last: string | null;
  };
}

export interface UnavailableRule {
  /** Present only while off since this restore. Null when its date is unknown. */
  restored_on?: string | null;
  id: string;
  version: number;
  name: string;
  /** One-based place in the full list. */
  position: number;
}

export interface AutomationRulesView {
  /** In position order, omitted when all rules read. */
  unavailable?: UnavailableRule[];
  /** In the order they run. */
  rules: AutomationRule[];
  /** With the list, for someone who may build rules. */
  choices?: AutomationRuleChoices;
  /** With `choices`, when the person can describe a rule here (#1505). Absent with AI or its switch off. */
  can_describe?: true;
}

/** A run that did something, on a record the reader may open now. */
export interface AutomationRuleRun {
  id: string;
  at: string;
  record_table: string;
  record_id: string;
  code: string | null;
  name: string;
  /** In words, `Notice raised`. */
  did: string;
}

export interface AutomationRuleRuns {
  /** Newest first. */
  runs: AutomationRuleRun[];
  /** Sent back as `before` for the page after this one; null on the last. */
  next: string | null;
}

/** What raising a work order did, or would have done. */
export type RaiseOutcome =
  | { did: "raised" | "matched_again" }
  | {
      did: "nothing";
      why: "no_asset" | "asset_retired" | "reading_not_confirmed";
    };

/** An event the rule would have matched, with its record as it was then. */
export interface RuleMatch {
  event_id: string;
  record_table: string;
  record_id: string;
  /** Of a reading, its asset's. */
  code: string | null;
  /** Of a reading, its meter's name. */
  title: string | null;
  /** Of a reading. */
  reading?: { value: number; unit: string };
  /** When the event reached Hum, which is when the rule would have run. */
  at: string;
  /**
   * What its planning actions would have done then, after the rules that are
   * on above it: each with only what it would have filled, and none that
   * would have left the work order as it was.
   */
  planning: PlanningAction[];
  /** With `RulePreview.raises`: what raising would have done here. */
  raise?: RaiseOutcome;
  /** The reading was voided after it matched. Work it raised would have stayed (PM rule 10). */
  voided_since?: true;
}

export interface RulePreview {
  /** The moment the preview starts from. */
  from: string;
  /** The site days it covers, today included: 30, or fewer while Hum has less history. */
  days: number;
  /** Newest first. */
  matches: RuleMatch[];
  /** Events whose recorded details can't settle a condition. They aren't matches. */
  unknown: number;
  /** For a rule that raises work orders; absent for any other. */
  raises?: {
    /**
     * The fewest work orders it would have raised. Nobody knows when work that
     * was never raised would have ended, so it counts as open from then on.
     * Work the rule did raise counts as open for as long as it was.
     */
    at_least: number;
  };
}

/** The reasons the preview can see: it asks what is so now, and sends nothing to learn the rest. */
export const rulePreviewSkips = [
  "paused",
  "off",
  "removed",
  "no_access",
] as const satisfies readonly RuleCallSkip[];

/** What a rule's calls to one webhook would have come to. */
export interface RulePreviewCall {
  webhook: string;
  name: string;
  /** How many it would have sent, with the webhook as it is now. */
  calls: number;
  /** Why it would have sent none; null when it sends. */
  skipped: (typeof rulePreviewSkips)[number] | null;
}

export interface RulePreviewView extends RulePreview {
  /** For a rule that calls webhooks, one for each in that order; absent for any other. Nothing is sent. */
  calls?: RulePreviewCall[];
  /**
   * Stands for the site, event, conditions and actions previewed. Switching on sends it
   * back, so a rule changed since is previewed again. It is no secret and
   * proves nothing about who looked.
   */
  key: string;
}

export type AutomationRulesError =
  | {
      error:
        | "not_found"
        | "role_refused"
        | "bad_request"
        /** Off since a restore, and the person isn't an Admin here. */
        | "admin_only"
        | "preview_needed"
        /** The list isn't in the order the move was made from. */
        | "automation_order_changed";
    }
  /** Nothing says which id was refused or why. */
  | { error: "invalid"; field: AutomationRuleField }
  /** Changed since the caller saw it; `by` is null when Hum changed it. */
  | { error: "automation_rule_changed"; by: string | null; at: string };

const UNSTORABLE = /[\p{Cc}\p{Cs}]/u;

function readText(value: unknown, max: number): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  return text === "" || text.length > max || UNSTORABLE.test(text)
    ? null
    : text;
}

/** Every item read, or null when one can't be, or there are too many. */
function readAll<T>(
  value: unknown,
  read: (item: unknown) => T | null,
): T[] | null {
  if (!Array.isArray(value) || value.length > LIST_MAX) return null;
  const items = value.map(read);
  return items.every((item) => item !== null) ? items : null;
}

const readId = (value: unknown) => (isUuid(value) ? value.toLowerCase() : null);
const isRuleEvent = (value: unknown): value is RuleEventKind =>
  typeof value === "string" && Object.hasOwn(ruleEventConditions, value);

function readReading(raw: unknown): RuleCondition | null {
  if (!isObject(raw)) return null;
  const { meter_kind, is, limit } = raw;
  const meter_id = readId(raw.meter_id);
  const unit = readText(raw.unit, METER_UNIT_MAX);
  if (!unit || (is !== "over" && is !== "under")) return null;
  if (typeof limit !== "number" || !Number.isFinite(limit)) return null;
  const rest = { is, limit, unit } as const;
  if (meter_kind === undefined)
    return meter_id ? { kind: "reading", value: { meter_id, ...rest } } : null;
  return raw.meter_id === undefined &&
    (meter_kind === "hours" || meter_kind === "counter")
    ? { kind: "reading", value: { meter_kind, ...rest } }
    : null;
}

function readCondition(raw: unknown): RuleCondition | null {
  if (!isObject(raw)) return null;
  const { kind, value } = raw;
  switch (kind) {
    case "work_type":
      return isWorkType(value) ? { kind, value } : null;
    case "priority":
      return isPriority(value) ? { kind, value } : null;
    case "urgency":
      return isUrgency(value) ? { kind, value } : null;
    case "criticality": {
      const level = criticalityLevels.find((l) => l === value);
      return level ? { kind, value: level } : null;
    }
    case "title_words": {
      const words = readText(value, RULE_TITLE_WORDS_MAX);
      return words && /[\p{L}\p{N}]/u.test(words)
        ? { kind, value: words }
        : null;
    }
    case "reading":
      return readReading(value);
  }
  const named = ID_CONDITIONS.find((k) => k === kind);
  const id = readId(value);
  return named && id ? { kind: named, value: id } : null;
}

/** The title limits are a work order's own. */
function readRaise(raw: Record<string, unknown>): RaiseWorkOrderAction | null {
  const { title, work_type, urgency } = raw;
  if (typeof title !== "string" || titleProblem(title) !== null) return null;
  // Neither can be stored as text.
  if (/[\0\p{Cs}]/u.test(title)) return null;
  if (!isWorkType(work_type) || !isUrgency(urgency)) return null;
  return { kind: "raise_work_order", title: title.trim(), work_type, urgency };
}

function readAction(raw: unknown): RuleAction | null {
  if (!isObject(raw)) return null;
  switch (raw.kind) {
    case "notify":
      return readNotify(raw);
    case "raise_work_order":
      return readRaise(raw);
    case "suggest_purchase":
      return readSuggestPurchase(raw);
    case "webhook": {
      const webhook = readId(raw.webhook);
      return webhook ? { kind: "webhook", webhook } : null;
    }
    default:
      return readPlanningAction(raw);
  }
}

function readNotify(raw: Record<string, unknown>): NotifyAction | null {
  const people = readAll(raw.people, readId);
  const told = readAll(
    raw.roles,
    (value) => ruleRecipientRoles.find((r) => r === value) ?? null,
  );
  const crews = readAll(raw.crews, readId);
  if (!people || !told || !crews) return null;
  if (people.length + told.length + crews.length === 0) return null;
  return {
    kind: "notify",
    people: [...new Set(people)],
    roles: [...new Set(told)],
    crews: [...new Set(crews)],
  };
}

/** Conditions as stored or kept in history, or null when they don't read. */
export const readRuleConditions = (value: unknown): RuleCondition[] | null =>
  readAll(value, readCondition);

type Trigger = Pick<AutomationRuleInput, "event" | "conditions">;

/** Reads what decides a match, for a preview, or names the first field that can't be used. */
export function readRuleTrigger(
  body: unknown,
): { trigger: Trigger } | { field: "event" | "conditions" } {
  const raw = isObject(body) ? body : {};
  const { event } = raw;
  if (!isRuleEvent(event)) return { field: "event" };
  const fitting: readonly string[] = ruleEventConditions[event];
  const conditions = readRuleConditions(raw.conditions);
  return conditions?.every(({ kind }) => fitting.includes(kind))
    ? { trigger: { event, conditions } }
    : { field: "conditions" };
}

/** The webhooks some actions call, in their order. */
export const webhooksCalled = (actions: readonly RuleAction[]): string[] =>
  actions.flatMap((a) => (a.kind === "webhook" ? [a.webhook] : []));

/**
 * Reads a rule's actions, or null when one can't be used, another fills the
 * same gap, or raises a second work order: a rule has one open work order on
 * an asset, so a second could only match the first again. Nor does it suggest
 * a second purchase: one run stands for one suggestion. It calls a webhook
 * once for an event, so it names each once. With the rule's `event`, also when
 * one doesn't fit it; history keeps the actions without it.
 */
export function readRuleActions(
  value: unknown,
  event?: RuleEventKind,
): RuleAction[] | null {
  const actions = readAll(value, readAction);
  if (!actions) return null;
  for (const once of ["raise_work_order", "suggest_purchase"])
    if (actions.filter(({ kind }) => kind === once).length > 1) return null;
  const called = webhooksCalled(actions);
  if (new Set(called).size < called.length) return null;
  const planning = actions.filter(isPlanningAction);
  if (planning.length > 0 && event && !isWorkOrderEvent(event)) return null;
  const targets = planning.flatMap(planningTargets);
  return new Set(targets).size === targets.length ? actions : null;
}

/**
 * Reads what a preview is of, or names the first field that can't be used.
 * `id` names a saved rule, for its place in the list. No actions yet is fine.
 */
export function readRulePreview(body: unknown):
  | {
      id: string | null;
      rule: Pick<AutomationRuleInput, "event" | "conditions" | "actions">;
    }
  | { field: AutomationRuleField } {
  const raw = isObject(body) ? body : {};
  const id = raw.id === undefined ? null : readId(raw.id);
  if (raw.id !== undefined && id === null) return { field: "id" };
  const read = readRuleTrigger(raw);
  if ("field" in read) return read;
  const actions = readRuleActions(raw.actions ?? [], read.trigger.event);
  return actions
    ? { id, rule: { ...read.trigger, actions } }
    : { field: "actions" };
}

/** Reads a rule as sent or stored, or names the first field that can't be saved. */
export function readAutomationRuleInput(
  body: unknown,
): { rule: AutomationRuleInput } | { field: AutomationRuleField } {
  const raw = isObject(body) ? body : {};
  const name = readText(raw.name, AUTOMATION_RULE_NAME_MAX);
  if (!name) return { field: "name" };
  const read = readRuleTrigger(raw);
  if ("field" in read) return read;
  const actions = readRuleActions(raw.actions, read.trigger.event);
  if (!actions?.length) return { field: "actions" };
  return { rule: { name, ...read.trigger, actions } };
}

export function readNewAutomationRule(
  body: unknown,
): { id: string; rule: AutomationRuleInput } | { field: AutomationRuleField } {
  const id = isObject(body) ? readId(body.id) : null;
  if (!id) return { field: "id" };
  const read = readAutomationRuleInput(body);
  return "field" in read ? read : { id, ...read };
}

type NamedRef = Pick<RuleRef, "kind" | "id">;

function refsOfCondition(condition: RuleCondition): NamedRef[] {
  if (condition.kind === "reading")
    return "meter_id" in condition.value
      ? [{ kind: "meter", id: condition.value.meter_id }]
      : [];
  const named = ID_CONDITIONS.find((k) => k === condition.kind);
  return named ? [{ kind: named, id: String(condition.value) }] : [];
}

function refsOfAction(action: RuleAction): NamedRef[] {
  switch (action.kind) {
    case "notify":
      return [
        ...action.people.map((id): NamedRef => ({ kind: "person", id })),
        ...action.crews.map((id): NamedRef => ({ kind: "crew", id })),
      ];
    case "fill_lead":
      return [{ kind: "lead", id: action.value }];
    case "fill_crew":
      return [{ kind: "crew", id: action.value }];
    case "fill_sub_type":
      return [{ kind: "sub_type", id: action.value }];
    case "apply_checklist":
      return [{ kind: "checklist_template", id: action.value }];
    case "suggest_purchase":
      return [{ kind: "part", id: action.part }];
    case "webhook":
      return [{ kind: "webhook", id: action.webhook }];
    case "apply_readiness":
    case "raise_work_order":
      return [];
  }
}

/** The ids a rule's conditions, or its actions, name. */
export const ruleRefs = (
  rule: Partial<Pick<AutomationRuleInput, "conditions" | "actions">>,
): NamedRef[] => [
  ...(rule.conditions ?? []).flatMap(refsOfCondition),
  ...(rule.actions ?? []).flatMap(refsOfAction),
];

function parseState(value: unknown): AutomationRuleState {
  const state = object(value, "state");
  switch (state.kind) {
    case "new":
      return { kind: state.kind };
    case "restored":
      return { kind: state.kind, at: strOrNull(state.at, "state.at") };
    case "on":
    case "paused":
      return {
        kind: state.kind,
        by: str(state.by, "state.by"),
        at: str(state.at, "state.at"),
      };
    case "paused_by_hum":
      if (state.reason === "too_many_runs" || state.reason === "author_gone")
        return {
          kind: state.kind,
          reason: state.reason,
          at: strOrNull(state.at, "state.at"),
        };
  }
  throw new SessionViewError("state");
}

function parseMeter(value: unknown): RuleChoice["meter"] {
  const { kind, unit } = object(value, "choice.meter");
  if (kind !== "hours" && kind !== "counter")
    throw new SessionViewError("choice.meter.kind");
  return { kind, unit: str(unit, "choice.meter.unit") };
}

function parseWebhookState(value: unknown): { state?: RuleWebhookState } {
  if (value === undefined) return {};
  if (value === "on" || value === "paused" || value === "off")
    return { state: value };
  throw new SessionViewError("webhook.state");
}

function parseChoice(value: unknown): RuleChoice {
  const choice = object(value, "choice");
  const { work_type, meter } = choice;
  if (work_type !== null && !isWorkType(work_type))
    throw new SessionViewError("choice.work_type");
  return {
    id: str(choice.id, "choice.id"),
    code: strOrNull(choice.code, "choice.code"),
    name: str(choice.name, "choice.name"),
    work_type,
    parent_id: strOrNull(choice.parent_id, "choice.parent_id"),
    meter: meter === null ? null : parseMeter(meter),
    ...parseWebhookState(choice.state),
  };
}

function parseRef(value: unknown): RuleRef {
  const ref = object(value, "ref");
  const kind = ruleRefKinds.find((k) => k === ref.kind);
  if (!kind) throw new SessionViewError("ref.kind");
  return {
    kind,
    id: str(ref.id, "ref.id"),
    code: strOrNull(ref.code, "ref.code"),
    name: str(ref.name, "ref.name"),
    gone: bool(ref.gone, "ref.gone"),
    ...parseWebhookState(ref.state),
  };
}

function parseRule(value: unknown): AutomationRule {
  const raw = object(value, "automation_rule");
  const read = readAutomationRuleInput(raw);
  if ("field" in read)
    throw new SessionViewError(`automation_rule.${read.field}`);
  const author = object(raw.author, "author");
  const runs = object(raw.runs, "runs");
  return {
    ...read.rule,
    id: str(raw.id, "automation_rule.id"),
    version: amount(raw.version, "automation_rule.version"),
    author: {
      id: str(author.id, "author.id"),
      name: str(author.name, "author.name"),
    },
    state: parseState(raw.state),
    needs_preview: bool(raw.needs_preview, "automation_rule.needs_preview"),
    refs: list(raw.refs, "refs").map(parseRef),
    runs: {
      week: amount(runs.week, "runs.week"),
      last: strOrNull(runs.last, "runs.last"),
    },
  };
}

export function parseAutomationRules(body: unknown): AutomationRulesView {
  const view = object(body, "automation_rules");
  const rules = list(view.rules, "rules").map(parseRule);
  const result: AutomationRulesView = { rules };
  if (view.unavailable !== undefined)
    result.unavailable = list(view.unavailable, "unavailable").map((value) => {
      const row = object(value, "unavailable");
      return {
        id: str(row.id, "id"),
        name: str(row.name, "name"),
        version: amount(row.version, "version"),
        position: amount(row.position, "position"),
        ...(row.restored_on === undefined
          ? {}
          : { restored_on: strOrNull(row.restored_on, "restored_on") }),
      };
    });
  if (view.choices === undefined) return result;
  const choices = object(view.choices, "choices");
  const describe = view.can_describe ?? false;
  const of = (kind: RuleRefKind) => list(choices[kind], kind).map(parseChoice);
  return {
    ...result,
    ...(bool(describe, "can_describe") ? { can_describe: true } : {}),
    choices: {
      sub_type: of("sub_type"),
      asset: of("asset"),
      asset_type: of("asset_type"),
      location: of("location"),
      crew: of("crew"),
      shift: of("shift"),
      raised_by: of("raised_by"),
      person: of("person"),
      lead: of("lead"),
      checklist_template: of("checklist_template"),
      meter: of("meter"),
      part: of("part"),
      webhook: of("webhook"),
    },
  };
}

export function parseAutomationRuleRuns(body: unknown): AutomationRuleRuns {
  const page = object(body, "rule_runs");
  return {
    next: strOrNull(page.next, "rule_runs.next"),
    runs: list(page.runs, "runs").map((raw) => {
      const run = object(raw, "run");
      return {
        id: str(run.id, "run.id"),
        at: str(run.at, "run.at"),
        record_table: str(run.record_table, "run.record_table"),
        record_id: str(run.record_id, "run.record_id"),
        code: strOrNull(run.code, "run.code"),
        name: str(run.name, "run.name"),
        did: str(run.did, "run.did"),
      };
    }),
  };
}

function parseReading(value: unknown): NonNullable<RuleMatch["reading"]> {
  const reading = object(value, "match.reading");
  return {
    value: amount(reading.value, "match.reading.value"),
    unit: str(reading.unit, "match.reading.unit"),
  };
}

function parseRaise(value: unknown): RaiseOutcome {
  const { did, why } = object(value, "match.raise");
  if (did === "raised" || did === "matched_again") return { did };
  if (
    did === "nothing" &&
    (why === "no_asset" ||
      why === "asset_retired" ||
      why === "reading_not_confirmed")
  )
    return { did, why };
  throw new SessionViewError("match.raise");
}

function parseCall(value: unknown): RulePreviewCall {
  const call = object(value, "call");
  const skipped = rulePreviewSkips.find((s) => s === call.skipped) ?? null;
  if (skipped !== call.skipped) throw new SessionViewError("call.skipped");
  return {
    webhook: str(call.webhook, "call.webhook"),
    name: str(call.name, "call.name"),
    calls: amount(call.calls, "call.calls"),
    skipped,
  };
}

export function parseRulePreview(body: unknown): RulePreviewView {
  const view = object(body, "rule_preview");
  return {
    key: str(view.key, "rule_preview.key"),
    from: str(view.from, "rule_preview.from"),
    days: amount(view.days, "rule_preview.days"),
    unknown: amount(view.unknown, "rule_preview.unknown"),
    ...(view.raises === undefined
      ? {}
      : {
          raises: {
            at_least: amount(
              object(view.raises, "raises").at_least,
              "raises.at_least",
            ),
          },
        }),
    ...(view.calls === undefined
      ? {}
      : { calls: list(view.calls, "calls").map(parseCall) }),
    matches: list(view.matches, "matches").map((raw) => {
      const match = object(raw, "match");
      return {
        event_id: str(match.event_id, "match.event_id"),
        record_table: str(match.record_table, "match.record_table"),
        record_id: str(match.record_id, "match.record_id"),
        code: strOrNull(match.code, "match.code"),
        title: strOrNull(match.title, "match.title"),
        at: str(match.at, "match.at"),
        planning: list(match.planning, "match.planning").map((raw) => {
          const action = readPlanningAction(raw);
          if (!action) throw new SessionViewError("match.planning");
          return action;
        }),
        ...(match.reading === undefined
          ? {}
          : { reading: parseReading(match.reading) }),
        ...(match.raise === undefined
          ? {}
          : { raise: parseRaise(match.raise) }),
        ...(match.voided_since === true ? { voided_since: true } : {}),
      };
    }),
  };
}
