import type { CriticalityLevel } from "./asset-types.ts";
import {
  isPlanningAction,
  type PlanningAction,
  planningTargets,
  readPlanningAction,
} from "./automation-planning.ts";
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
import { isWorkType, titleProblem, type WorkType } from "./work-orders.ts";

/**
 * A site's automation rules (#1494; Automation rules 1 to 8), as the server,
 * the web and the phone share them.
 *
 * The web's editor can't show a meter reading or raised work yet (#1502), and
 * its label tables need an entry for every kind. So `RuleEventKind`,
 * `RuleCondition`, `RuleRefKind` and `AutomationRule` hold what it can show,
 * and `RuleStart`, `RuleTest`, `RuleNamedKind` and `SavedAutomationRule` hold
 * everything a rule can have. When the web shows it all, each pair becomes one.
 */

/** Who builds, switches on, pauses and orders a site's rules (rule 1). */
export const ruleBuilderRoles: readonly Role[] = roles.filter((role) =>
  can(role, "buildAutomationRules"),
);

/** The roles a rule may tell: every one with an inbox (Notifications rule 1). */
export const ruleRecipientRoles: readonly Role[] = roles.filter(
  (r) => r !== "Requester",
);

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

/** The events a rule in the web's editor can start from, each with the conditions that fit it. */
export const ruleEventConditions = {
  work_order_created: WORK_ORDER,
  work_order_status_moved: WORK_ORDER,
  asset_created: ON_ASSET,
  asset_changed: ON_ASSET,
  location_created: ANY_RECORD,
  location_changed: ANY_RECORD,
  pm_created: WORK,
  pm_changed: WORK,
} satisfies Partial<Record<NotificationKind, readonly RuleCondition["kind"][]>>;
/** Who made a change an automation rule made: Hum, for the rule. */
export const AUTOMATION_ACTOR = "system:automation";

export type RuleEventKind = keyof typeof ruleEventConditions;

/** Whether a rule on the event may plan its work order: fill gaps, choose checks, use a checklist. */
export const isWorkOrderEvent = (event: RuleStart): boolean =>
  event === "work_order_created" || event === "work_order_status_moved";

/** Every event a rule can start from, each with the conditions that fit it. */
export const ruleStartConditions = {
  ...ruleEventConditions,
  /** Its `raised_by` is whoever took the reading, and its asset is the meter's. */
  meter_reading_confirmed: [...ON_ASSET, "reading"],
} satisfies Partial<Record<NotificationKind, readonly RuleTest["kind"][]>>;
export type RuleStart = keyof typeof ruleStartConditions;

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
 * A confirmed reading past a limit (Automation rule 2). It names one meter, so
 * a limit is never read against another meter or unit. A reading at the limit
 * is neither over nor under it.
 */
export interface ReadingCondition {
  kind: "reading";
  value: {
    meter_id: string;
    is: "over" | "under";
    limit: number;
    /** The meter's unit as the author saw it. The limit means nothing in another. */
    unit: string;
  };
}
export type RuleTest = RuleCondition | ReadingCondition;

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
export type RuleAction = NotifyAction | PlanningAction | RaiseWorkOrderAction;

export interface AutomationRuleInput {
  name: string;
  event: RuleStart;
  conditions: RuleTest[];
  actions: RuleAction[];
}
export type AutomationRuleField = "id" | keyof AutomationRuleInput;

/** What a rule can name: a condition's kind, `person` for someone it tells, or what an action fills in. */
const ACTION_REFS = ["person", "lead", "checklist_template"] as const;
export type RuleRefKind = IdCondition | (typeof ACTION_REFS)[number];
export const ruleRefKinds: readonly RuleRefKind[] = [
  ...ID_CONDITIONS,
  ...ACTION_REFS,
];
export type RuleNamedKind = RuleRefKind | "meter";

export interface RuleChoice {
  id: string;
  code: string | null;
  name: string;
  /** Of a work sub-type; null for anything else. */
  work_type: WorkType | null;
  /** The location a location is in; null at the top, and for anything else. */
  parent_id: string | null;
}
/** A meter to pick; `code` is its asset's. */
export interface MeterChoice extends RuleChoice {
  unit: string;
}
/** What someone who may build rules picks from. */
export type AutomationRuleChoices = Record<RuleRefKind, RuleChoice[]> & {
  meter?: MeterChoice[];
};

/** Something a rule names, as it is now. */
export interface RuleRef<Kind = RuleRefKind> {
  kind: Kind;
  id: string;
  code: string | null;
  name: string;
  /** Archived, removed or without access here: that part does nothing until it is changed. */
  gone: boolean;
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
  /** Off since a restore or a copy: only an Admin switches it on (Import rule 31). */
  | { kind: "restored" };

interface RuleRecord {
  id: string;
  version: number;
  author: { id: string; name: string };
  state: AutomationRuleState;
  /** Switching it on needs the key of a preview of its conditions and actions as they are. */
  needs_preview: boolean;
}

/** A rule as the server keeps and answers it. */
export interface SavedAutomationRule extends RuleRecord, AutomationRuleInput {
  refs: RuleRef<RuleNamedKind>[];
}

/** A rule the web's editor can show. */
export interface AutomationRule extends RuleRecord {
  name: string;
  event: RuleEventKind;
  conditions: RuleCondition[];
  actions: (NotifyAction | PlanningAction)[];
  refs: RuleRef[];
}

export interface AutomationRulesView<Rule = AutomationRule> {
  /** In the order they run. */
  rules: Rule[];
  /** With the list, for someone who may build rules. */
  choices?: AutomationRuleChoices;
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
  code: string | null;
  title: string | null;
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

export interface RulePreviewView extends RulePreview {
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
const isRuleStart = (value: unknown): value is RuleStart =>
  typeof value === "string" && Object.hasOwn(ruleStartConditions, value);

function readReading(raw: unknown): ReadingCondition | null {
  if (!isObject(raw)) return null;
  const { is, limit } = raw;
  const meter_id = readId(raw.meter_id);
  const unit = readText(raw.unit, METER_UNIT_MAX);
  if (!meter_id || !unit || (is !== "over" && is !== "under")) return null;
  if (typeof limit !== "number" || !Number.isFinite(limit)) return null;
  return { kind: "reading", value: { meter_id, is, limit, unit } };
}

function readCondition(raw: unknown): RuleTest | null {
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

type Trigger = Pick<AutomationRuleInput, "event" | "conditions">;

/** Reads what decides a match, for a preview, or names the first field that can't be used. */
export function readRuleTrigger(
  body: unknown,
): { trigger: Trigger } | { field: "event" | "conditions" } {
  const raw = isObject(body) ? body : {};
  const { event } = raw;
  if (!isRuleStart(event)) return { field: "event" };
  const fitting: readonly string[] = ruleStartConditions[event];
  const conditions = readAll(raw.conditions, readCondition);
  return conditions?.every(({ kind }) => fitting.includes(kind))
    ? { trigger: { event, conditions } }
    : { field: "conditions" };
}

/**
 * Reads a rule's actions, or null when one can't be used, doesn't fit the
 * event, or fills a gap that another of them fills.
 */
export function readRuleActions(
  value: unknown,
  event: RuleStart,
): RuleAction[] | null {
  const actions = readAll(value, readAction);
  if (!actions) return null;
  const planning = actions.filter(isPlanningAction);
  if (planning.length > 0 && !isWorkOrderEvent(event)) return null;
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

type NamedRef = Pick<RuleRef<RuleNamedKind>, "kind" | "id">;

function refsOfCondition(condition: RuleTest): NamedRef[] {
  if (condition.kind === "reading")
    return [{ kind: "meter", id: condition.value.meter_id }];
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
    case "restored":
      return { kind: state.kind };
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
    parent_id: strOrNull(choice.parent_id, "choice.parent_id"),
  };
}

const namedKinds: readonly RuleNamedKind[] = [...ruleRefKinds, "meter"];

function parseRef(value: unknown): RuleRef<RuleNamedKind> {
  const ref = object(value, "ref");
  const kind = namedKinds.find((k) => k === ref.kind);
  if (!kind) throw new SessionViewError("ref.kind");
  return {
    kind,
    id: str(ref.id, "ref.id"),
    code: strOrNull(ref.code, "ref.code"),
    name: str(ref.name, "ref.name"),
    gone: bool(ref.gone, "ref.gone"),
  };
}

function parseSavedRule(value: unknown): SavedAutomationRule {
  const raw = object(value, "automation_rule");
  const read = readAutomationRuleInput(raw);
  if ("field" in read)
    throw new SessionViewError(`automation_rule.${read.field}`);
  const author = object(raw.author, "author");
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
  };
}

const editable = {
  event: (event: RuleStart): event is RuleEventKind =>
    Object.hasOwn(ruleEventConditions, event),
  condition: (test: RuleTest): test is RuleCondition => test.kind !== "reading",
  action: (action: RuleAction): action is NotifyAction | PlanningAction =>
    action.kind !== "raise_work_order",
  ref: (ref: RuleRef<RuleNamedKind>): ref is RuleRef => ref.kind !== "meter",
};

/** A rule the web's editor can't show fails the list, as any it can't read does: it never shows part of one. */
function parseRule(value: unknown): AutomationRule {
  const { event, conditions, actions, refs, ...rule } = parseSavedRule(value);
  if (!editable.event(event)) throw new SessionViewError("rule.event");
  if (!conditions.every(editable.condition))
    throw new SessionViewError("rule.conditions");
  if (!actions.every(editable.action))
    throw new SessionViewError("rule.actions");
  if (!refs.every(editable.ref)) throw new SessionViewError("rule.refs");
  return { ...rule, event, conditions, actions, refs };
}

/** The list for the web's editor. */
export const parseAutomationRules = (body: unknown): AutomationRulesView =>
  parseRules(body, parseRule);

/** The list with everything a rule can have. */
export const parseSavedAutomationRules = (
  body: unknown,
): AutomationRulesView<SavedAutomationRule> => parseRules(body, parseSavedRule);

function parseRules<Rule>(
  body: unknown,
  parse: (value: unknown) => Rule,
): AutomationRulesView<Rule> {
  const view = object(body, "automation_rules");
  const rules = list(view.rules, "rules").map(parse);
  if (view.choices === undefined) return { rules };
  const choices = object(view.choices, "choices");
  const of = (kind: RuleRefKind) => list(choices[kind], kind).map(parseChoice);
  return {
    rules,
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
      ...(choices.meter === undefined
        ? {}
        : {
            meter: list(choices.meter, "meter").map((raw) => ({
              ...parseChoice(raw),
              unit: str(object(raw, "meter").unit, "meter.unit"),
            })),
          }),
    },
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
        ...(match.raise === undefined
          ? {}
          : { raise: parseRaise(match.raise) }),
        ...(match.voided_since === true ? { voided_since: true } : {}),
      };
    }),
  };
}
