import type { CriticalityLevel } from "./asset-types.ts";
import type { NotificationKind } from "./notifications.ts";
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
import {
  criticalityLevels,
  isPriority,
  isUrgency,
  type Priority,
  type Urgency,
} from "./work-order-priority.ts";
import { isWorkType, type WorkType } from "./work-orders.ts";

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
  pm_cycle_outcome_recorded: WORK,
  /** Its conditions read the reading's asset, and `raised_by` who took it. */
  meter_reading_confirmed: ON_ASSET,
} satisfies Partial<Record<NotificationKind, readonly RuleCondition["kind"][]>>;
export type RuleEventKind = keyof typeof ruleEventConditions;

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

/** One condition. All of a rule's must match; "or" is a second rule (rule 2). */
export type RuleCondition =
  | { kind: "work_type"; value: WorkType }
  | { kind: "priority"; value: Priority }
  | { kind: "urgency"; value: Urgency }
  | { kind: "criticality"; value: CriticalityLevel }
  /** Every word, whole, in any order and letter case. */
  | { kind: "title_words"; value: string }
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
 * Calls one of the site's webhooks (#1503, Automation rule 3), whatever events
 * the webhook itself asks for. Only a person picks it: an AI draft never does
 * (DESIGN.md, *Describing a rule*).
 */
export interface WebhookAction {
  kind: "webhook";
  webhook: string;
}
export type RuleAction = NotifyAction | WebhookAction;

/** Whether a webhook sends now. `off` is after failures or since a restore. */
export type RuleWebhookState = "on" | "paused" | "off";

/** Why a rule's call to a webhook sends nothing. All but `restore` say it never did. */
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

/** What a rule can name: a condition's kind, `person` for someone it tells, or a `webhook` it calls. */
export type RuleRefKind = IdCondition | "person" | "webhook";
export const ruleRefKinds: readonly RuleRefKind[] = [
  ...ID_CONDITIONS,
  "person",
  "webhook",
];

export interface RuleChoice {
  id: string;
  code: string | null;
  name: string;
  /** Of a work sub-type; null for anything else. */
  work_type: WorkType | null;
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
  actions: (NotifyAction | { kind: "webhook"; webhook: string | null })[];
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

/** An event the rule would have matched, with its record as it was then. */
export interface RuleMatch {
  event_id: string;
  record_table: string;
  record_id: string;
  code: string | null;
  title: string | null;
  /** When the event reached Hum, which is when the rule would have run. */
  at: string;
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
  /** One for each webhook asked about, in that order. Nothing is sent. */
  calls: RulePreviewCall[];
  /**
   * Stands for the site, event and conditions previewed. Switching on sends it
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
  }
  const named = ID_CONDITIONS.find((k) => k === kind);
  const id = readId(value);
  return named && id ? { kind: named, value: id } : null;
}

function readAction(raw: unknown): RuleAction | null {
  if (!isObject(raw)) return null;
  if (raw.kind === "webhook") {
    const webhook = readId(raw.webhook);
    return webhook ? { kind: "webhook", webhook } : null;
  }
  if (raw.kind !== "notify") return null;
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

/** Conditions or actions as stored or kept in history, or null when they don't read. */
export const readRuleConditions = (value: unknown): RuleCondition[] | null =>
  readAll(value, readCondition);
export const readRuleActions = (value: unknown): RuleAction[] | null =>
  readAll(value, readAction);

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

/** A rule calls a webhook once for an event, so it names each once. */
const eachOnce = (ids: readonly string[]) => new Set(ids).size === ids.length;

/** Reads what a preview asks for: what decides a match, and the webhooks whose calls it counts. */
export function readRulePreviewInput(
  body: unknown,
):
  | { trigger: Trigger; webhooks: readonly string[] }
  | { field: "event" | "conditions" | "actions" } {
  const read = readRuleTrigger(body);
  if ("field" in read) return read;
  const sent = isObject(body) ? body.webhooks : undefined;
  const webhooks = sent === undefined ? [] : readAll(sent, readId);
  return webhooks && eachOnce(webhooks)
    ? { ...read, webhooks }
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
  const actions = readRuleActions(raw.actions);
  const called = actions?.flatMap((a) =>
    a.kind === "webhook" ? [a.webhook] : [],
  );
  if (!actions?.length || !called || !eachOnce(called))
    return { field: "actions" };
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

/** The ids a rule's conditions, or its actions, name. */
export function ruleRefs(
  rule: Partial<Pick<AutomationRuleInput, "conditions" | "actions">>,
): Pick<RuleRef, "kind" | "id">[] {
  return [
    ...(rule.conditions ?? []).flatMap(({ kind, value }) => {
      const named = ID_CONDITIONS.find((k) => k === kind);
      return named ? [{ kind: named, id: String(value) }] : [];
    }),
    ...(rule.actions ?? []).flatMap((action): Pick<RuleRef, "kind" | "id">[] =>
      action.kind === "webhook"
        ? [{ kind: "webhook", id: action.webhook }]
        : [
            ...action.people.map((id) => ({ kind: "person" as const, id })),
            ...action.crews.map((id) => ({ kind: "crew" as const, id })),
          ],
    ),
  ];
}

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

function parseWebhookState(value: unknown): { state?: RuleWebhookState } {
  if (value === undefined) return {};
  if (value === "on" || value === "paused" || value === "off")
    return { state: value };
  throw new SessionViewError("webhook.state");
}

function parseChoice(value: unknown): RuleChoice {
  const choice = object(value, "choice");
  const { work_type } = choice;
  if (work_type !== null && !isWorkType(work_type))
    throw new SessionViewError("choice.work_type");
  return {
    id: str(choice.id, "choice.id"),
    code: strOrNull(choice.code, "choice.code"),
    name: str(choice.name, "choice.name"),
    work_type,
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
  const of = (kind: RuleRefKind) => list(choices[kind], kind).map(parseChoice);
  return {
    ...result,
    choices: {
      sub_type: of("sub_type"),
      asset: of("asset"),
      asset_type: of("asset_type"),
      location: of("location"),
      crew: of("crew"),
      shift: of("shift"),
      raised_by: of("raised_by"),
      person: of("person"),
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

export function parseRulePreview(body: unknown): RulePreviewView {
  const view = object(body, "rule_preview");
  return {
    key: str(view.key, "rule_preview.key"),
    from: str(view.from, "rule_preview.from"),
    days: amount(view.days, "rule_preview.days"),
    unknown: amount(view.unknown, "rule_preview.unknown"),
    calls: list(view.calls, "calls").map((raw) => {
      const call = object(raw, "call");
      const skipped = rulePreviewSkips.find((s) => s === call.skipped) ?? null;
      if (skipped !== call.skipped) throw new SessionViewError("call.skipped");
      return {
        webhook: str(call.webhook, "call.webhook"),
        name: str(call.name, "call.name"),
        calls: amount(call.calls, "call.calls"),
        skipped,
      };
    }),
    matches: list(view.matches, "matches").map((raw) => {
      const match = object(raw, "match");
      return {
        event_id: str(match.event_id, "match.event_id"),
        record_table: str(match.record_table, "match.record_table"),
        record_id: str(match.record_id, "match.record_id"),
        code: strOrNull(match.code, "match.code"),
        title: strOrNull(match.title, "match.title"),
        at: str(match.at, "match.at"),
      };
    }),
  };
}
