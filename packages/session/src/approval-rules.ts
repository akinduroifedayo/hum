import type { ApprovalFactRead } from "./approval-asked-again.ts";
import {
  amount,
  bool,
  isObject,
  isUuid,
  list,
  object,
  role,
  SessionViewError,
  str,
} from "./parse.ts";
import { type Role, roles } from "./roles.ts";
import { type TitleBy, titleByOf } from "./words-by.ts";
import {
  type ApprovalAsksOn,
  type ApprovalWaitsFor,
  waitsForOf,
} from "./work-order-approval.ts";
import {
  isWorkType,
  validEstimatedCost,
  type WorkType,
} from "./work-orders.ts";

/** The roles that may decide an approval (Approval rule 2). */
export const approvalRoles: readonly Role[] = roles.filter(
  (r) => r !== "Requester" && r !== "Viewer",
);

export const APPROVAL_RULE_NAME_MAX = 100;

export interface ApprovalPerson {
  id: string;
  name: string;
  /** Still has access and a role at the site that may decide. */
  can_decide: boolean;
}

export type ApprovalApprover =
  | ({ kind: "person" } & ApprovalPerson)
  /** `holders`: how many people hold the role at the site now. */
  | { kind: "role"; role: Role; holders: number };

export interface ApprovalRule {
  id: string;
  version: number;
  name: string;
  enabled: boolean;
  /** Null conditions match any work; every other one must match (rule 3). */
  work_type: WorkType | null;
  cost_over: number | null;
  /** An asset or location, with anything under it. */
  place: {
    kind: "asset" | "location";
    id: string;
    code: string;
    name: string;
  } | null;
  approver: ApprovalApprover;
  backup: ApprovalPerson;
  /** Nobody approves work they asked for: the backup decides (rule 11). */
  forbid_own_request: boolean;
}

export interface ApprovalPlace {
  kind: "asset" | "location";
  id: string;
  code: string;
  name: string;
  /** The asset or location it sits under. */
  parent_id: string | null;
  /** An asset's location. */
  location_id: string | null;
  retired: boolean;
}

/** What an Admin picks from. */
export interface ApprovalChoices {
  people: { id: string; name: string; roles: Role[] }[];
  places: ApprovalPlace[];
}

export interface ApprovalRulesView {
  /** The site's own switch; off, nobody is asked. */
  on: boolean;
  currency: string;
  /** In the order they are read: the first that matches decides. */
  rules: ApprovalRule[];
  /** Only for someone who may set the rules up. */
  choices?: ApprovalChoices;
  /** What waits under each rule now, oldest first. Only with `choices`. */
  waiting?: ApprovalWaiting[];
}

/** A work order that waits under a rule, as its setup lists it. */
export interface ApprovalWaiting extends TitleBy {
  rule_id: string;
  /** The work order's. */
  id: string;
  code: string | null;
  title: string;
  estimated_cost: number | null;
  waits_for: ApprovalWaitsFor;
}

export interface ApprovalRuleInput {
  name: string;
  work_type: WorkType | null;
  cost_over: number | null;
  location_id: string | null;
  asset_id: string | null;
  approver_person_id: string | null;
  approver_role: Role | null;
  backup_person_id: string;
  forbid_own_request: boolean;
}

export type ApprovalRuleField =
  | "name"
  | "work_type"
  | "cost_over"
  | "place"
  | "approver"
  | "backup"
  | "forbid_own_request";

export type ApprovalRulesError =
  | { error: "not_found" | "role_refused" | "bad_request" }
  | { error: "invalid"; field: ApprovalRuleField }
  /** An add's id was used before, and not for this same add. */
  | { error: "id_taken" }
  /** Someone else changed what this save would overwrite. */
  | { error: "approval_rule_changed"; by: string | null; at: string }
  /** The list isn't in the order the move was made from, or the rule to go above is gone. */
  | { error: "approval_order_changed" };

const uuidOrNull = (value: unknown) => value === null || isUuid(value);

/** Reads a rule as sent, or names the first field that can't be saved. */
export function readApprovalRuleInput(
  body: unknown,
): { rule: ApprovalRuleInput } | { field: ApprovalRuleField } {
  const raw = isObject(body) ? body : {};
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (name === "" || name.length > APPROVAL_RULE_NAME_MAX)
    return { field: "name" };
  const { work_type, cost_over, location_id, asset_id } = raw;
  if (work_type !== null && !isWorkType(work_type))
    return { field: "work_type" };
  if (
    cost_over !== null &&
    (typeof cost_over !== "number" || !validEstimatedCost(cost_over))
  )
    return { field: "cost_over" };
  if (
    !uuidOrNull(location_id) ||
    !uuidOrNull(asset_id) ||
    (location_id !== null && asset_id !== null)
  )
    return { field: "place" };
  const { approver_person_id, approver_role, backup_person_id } = raw;
  if (
    !uuidOrNull(approver_person_id) ||
    (approver_role !== null &&
      !approvalRoles.some((role) => role === approver_role)) ||
    (approver_person_id === null) === (approver_role === null)
  )
    return { field: "approver" };
  if (!isUuid(backup_person_id) || backup_person_id === approver_person_id)
    return { field: "backup" };
  if (typeof raw.forbid_own_request !== "boolean")
    return { field: "forbid_own_request" };
  return {
    rule: {
      name,
      work_type,
      cost_over,
      location_id: location_id as string | null,
      asset_id: asset_id as string | null,
      approver_person_id: approver_person_id as string | null,
      approver_role: approver_role as Role | null,
      backup_person_id,
      forbid_own_request: raw.forbid_own_request,
    },
  };
}

type Conditions = Pick<ApprovalRule, "work_type" | "cost_over" | "place">;

/** A work order as the rules read it. */
export interface ApprovalWork {
  work_type: WorkType;
  /** Null: none was typed, which no limit matches. A typed 0 is a real zero. */
  estimated_cost: number | null;
  /** Its asset and location, and everything they sit under. */
  within: ReadonlySet<string>;
}

/** The facts that keep the rule from matching, one for each condition not met. */
function unmetFacts(
  { work_type, cost_over, place }: Conditions,
  work: ApprovalWork,
): ApprovalFactRead[] {
  const { estimated_cost } = work;
  const unmet: ApprovalFactRead[] = [];
  if (
    cost_over !== null &&
    (estimated_cost === null || estimated_cost <= cost_over)
  )
    unmet.push("estimated_cost");
  if (work_type !== null && work_type !== work.work_type)
    unmet.push("work_type");
  if (place !== null && !work.within.has(place.id)) unmet.push(place.kind);
  return unmet;
}

/** Whether every condition of the rule matches (rule 3). */
export const approvalRuleMatches = (
  rule: Conditions,
  work: ApprovalWork,
): boolean => unmetFacts(rule, work).length === 0;

/**
 * The facts by which an edit crossed a rule, whichever rule then asks: each
 * is a condition, of a rule that is on and matches now, that wasn't met
 * before. None when no rule matches that didn't already (rule 9).
 */
export function approvalFactsCrossed(
  rules: readonly (Conditions & Pick<ApprovalRule, "enabled">)[],
  work: ApprovalWork,
  before: ApprovalWork,
): ApprovalFactRead[] {
  return [
    ...new Set(
      rules
        .filter((rule) => rule.enabled && approvalRuleMatches(rule, work))
        .flatMap((rule) => unmetFacts(rule, before)),
    ),
  ];
}

/** Work before an edit, and which edits ask about it. */
export interface ApprovalEdit {
  before: ApprovalWork;
  asks_on: ApprovalAsksOn;
}

const sameWork = (a: ApprovalWork, b: ApprovalWork) =>
  a.work_type === b.work_type &&
  a.estimated_cost === b.estimated_cost &&
  a.within.size === b.within.size &&
  [...a.within].every((id) => b.within.has(id));

/**
 * The rule that asks about this work: the first that is on and matches (rule
 * 3), or null. An edit that changes nothing the rules read asks nobody. Where
 * only a crossing asks (rules 4 and 9), a rule has to match now that didn't
 * before. Hum and the line above a save both read this. `rules` are in the
 * site's order.
 */
export function approvalRuleAsked<
  R extends Conditions & Pick<ApprovalRule, "enabled">,
>(
  rules: readonly R[],
  work: ApprovalWork,
  edit: ApprovalEdit | null = null,
): R | null {
  if (edit && sameWork(edit.before, work)) return null;
  const matching = rules.filter(
    (rule) => rule.enabled && approvalRuleMatches(rule, work),
  );
  if (
    edit?.asks_on === "crossing" &&
    approvalFactsCrossed(rules, work, edit.before).length === 0
  )
    return null;
  return matching[0] ?? null;
}

/** The place itself and all that sits under it, at any depth. */
function placesUnder(
  places: readonly ApprovalPlace[],
): (id: string) => ReadonlySet<string> {
  const inside = new Map<string, string[]>();
  for (const { id, parent_id, location_id } of places)
    for (const above of [parent_id, location_id])
      if (above !== null) {
        const ids = inside.get(above);
        if (ids) ids.push(id);
        else inside.set(above, [id]);
      }
  const known = new Map<string, ReadonlySet<string>>();
  return (id) => {
    let under = known.get(id);
    if (!under) {
      const found = new Set([id]);
      for (const at of found)
        for (const child of inside.get(at) ?? []) found.add(child);
      under = found;
      known.set(id, under);
    }
    return under;
  };
}

/**
 * Tells whether one work order could match both rules. Two limits always can:
 * a cost over the higher is over both. Two places can when something sits
 * under each.
 */
export function approvalOverlap(
  places: readonly ApprovalPlace[],
): (a: Conditions, b: Conditions) => boolean {
  const under = placesUnder(places);
  return (a, b) => {
    if (a.work_type && b.work_type && a.work_type !== b.work_type) return false;
    if (!a.place || !b.place) return true;
    const other = under(b.place.id);
    for (const id of under(a.place.id)) if (other.has(id)) return true;
    return false;
  };
}

function parsePerson(value: unknown, path: string): ApprovalPerson {
  const person = object(value, path);
  return {
    id: str(person.id, `${path}.id`),
    name: str(person.name, `${path}.name`),
    can_decide: bool(person.can_decide, `${path}.can_decide`),
  };
}

export function approvalApproverOf(value: unknown): ApprovalApprover {
  const approver = object(value, "approver");
  return approver.kind === "role"
    ? {
        kind: "role",
        role: role(approver.role, "approver.role"),
        holders: amount(approver.holders, "approver.holders"),
      }
    : { kind: "person", ...parsePerson(approver, "approver") };
}

function placeKind(value: unknown, path: string): "asset" | "location" {
  if (value !== "asset" && value !== "location")
    throw new SessionViewError(path);
  return value;
}

function parseRule(value: unknown): ApprovalRule {
  const rule = object(value, "approval_rule");
  const place = rule.place === null ? null : object(rule.place, "place");
  if (rule.work_type !== null && !isWorkType(rule.work_type))
    throw new SessionViewError("approval_rule.work_type");
  return {
    id: str(rule.id, "approval_rule.id"),
    version: amount(rule.version, "approval_rule.version"),
    name: str(rule.name, "approval_rule.name"),
    enabled: bool(rule.enabled, "approval_rule.enabled"),
    work_type: rule.work_type,
    cost_over:
      rule.cost_over === null
        ? null
        : amount(rule.cost_over, "approval_rule.cost_over"),
    place: place && {
      kind: placeKind(place.kind, "place.kind"),
      id: str(place.id, "place.id"),
      code: str(place.code, "place.code"),
      name: str(place.name, "place.name"),
    },
    approver: approvalApproverOf(rule.approver),
    backup: parsePerson(rule.backup, "backup"),
    forbid_own_request: bool(
      rule.forbid_own_request,
      "approval_rule.forbid_own_request",
    ),
  };
}

function parseChoices(value: unknown): ApprovalChoices {
  const choices = object(value, "approval_choices");
  const idOrNull = (id: unknown) => (id === null ? null : str(id, "place"));
  return {
    people: list(choices.people, "people").map((raw) => {
      const person = object(raw, "person");
      return {
        id: str(person.id, "person.id"),
        name: str(person.name, "person.name"),
        roles: list(person.roles, "roles").map((r) => role(r, "person.role")),
      };
    }),
    places: list(choices.places, "places").map((raw) => {
      const place = object(raw, "place");
      return {
        kind: placeKind(place.kind, "place.kind"),
        id: str(place.id, "place.id"),
        code: str(place.code, "place.code"),
        name: str(place.name, "place.name"),
        parent_id: idOrNull(place.parent_id),
        location_id: idOrNull(place.location_id),
        retired: bool(place.retired, "place.retired"),
      };
    }),
  };
}

function parseWaiting(value: unknown): ApprovalWaiting {
  const row = object(value, "waiting");
  return {
    rule_id: str(row.rule_id, "waiting.rule_id"),
    id: str(row.id, "waiting.id"),
    code: row.code === null ? null : str(row.code, "waiting.code"),
    title: str(row.title, "waiting.title"),
    ...titleByOf(row),
    estimated_cost:
      row.estimated_cost === null
        ? null
        : amount(row.estimated_cost, "waiting.estimated_cost"),
    waits_for: waitsForOf(object(row.waits_for, "waits_for")),
  };
}

export function parseApprovalRules(body: unknown): ApprovalRulesView {
  const view = object(body, "approval_rules");
  return {
    on: bool(view.on, "approval_rules.on"),
    currency: str(view.currency, "currency"),
    rules: list(view.rules, "rules").map(parseRule),
    ...(view.choices === undefined
      ? {}
      : { choices: parseChoices(view.choices) }),
    ...(view.waiting === undefined
      ? {}
      : { waiting: list(view.waiting, "waiting").map(parseWaiting) }),
  };
}
