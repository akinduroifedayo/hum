import { t } from "@hum/i18n/web";
import {
  type AutomationRule,
  type AutomationRuleChoices,
  type AutomationRuleField,
  type AutomationRuleInput,
  type AutomationRuleRun,
  type AutomationRuleRuns,
  type AutomationRulesError,
  type AutomationRulesView,
  intervalDay,
  isWorkType,
  MOST_RUNS_AN_HOUR,
  mayHere,
  NOTIFICATION_EVENTS,
  type Role,
  type RuleCondition,
  type RuleEventKind,
  type RuleMatch,
  type RulePreviewCall,
  type RulePreviewView,
  type RuleRefKind,
  type RuleWebhookState,
  readAutomationRuleInput,
  readRuleTrigger,
  roleName,
  ruleEventConditions,
  ruleRefKinds,
  type Session,
  siteClock,
  siteDay,
  siteDayTime,
  siteStepTime,
  type UnavailableRule,
  urgencies,
  urgencyLabels,
  workTypeLabels,
} from "@hum/session";
import type { Failure } from "./api-call.ts";

export type RuleTrigger = Pick<AutomationRuleInput, "event" | "conditions">;
/** What a preview answers for: the event and conditions, and the webhooks called. */
export type RuleQuestion = RuleTrigger & { webhooks: string[] };
type ConditionKind = RuleCondition["kind"];
type ThingKind = Exclude<RuleRefKind, "person" | "webhook">;

/** Kept with its name, so something that leaves the lists still reads. */
export interface Named {
  id: string;
  name: string;
}
export interface ConditionDraft {
  key: string;
  kind: ConditionKind | "";
  value: string;
  /** Of what an id stands for; empty for anything else. */
  name: string;
}
/** An action that calls a webhook. Its id and name are empty until one is chosen. */
export interface WebhookDraft extends Named {
  key: string;
}
export interface RuleDraft {
  name: string;
  event: RuleEventKind | "";
  conditions: readonly ConditionDraft[];
  /** Null while the rule tells nobody. */
  notify: { people: Named[]; roles: Role[]; crews: Named[] } | null;
  webhooks: readonly WebhookDraft[];
}

export function rulesAccess(session: Session): {
  builds: boolean;
  admin: boolean;
} {
  return {
    builds: mayHere(session, "buildAutomationRules"),
    admin: (session.rolesAt[session.currentSiteCode] ?? []).includes("Admin"),
  };
}

const EVENT_KINDS = Object.keys(ruleEventConditions) as RuleEventKind[];

const recordLabels = {
  work_order: t("web.automationRules.group.workOrders"),
  asset: t("web.automationRules.group.assets"),
  location: t("web.automationRules.group.locations"),
  pm: t("web.automationRules.group.pms"),
  meter_reading: t("web.routes.meterReadings"),
};
export const eventGroups = Object.entries(recordLabels).map(
  ([record, label]) => ({
    label,
    events: EVENT_KINDS.filter(
      (event) => NOTIFICATION_EVENTS[event].record === record,
    ),
  }),
);

export const conditionLabels: Record<ConditionKind, string> = {
  work_type: t("web.automationRules.kind.workType"),
  sub_type: t("web.automationRules.kind.subType"),
  priority: t("web.automationRules.kind.priority"),
  urgency: t("web.automationRules.kind.urgency"),
  asset: t("web.automationRules.kind.asset"),
  asset_type: t("web.automationRules.kind.assetType"),
  location: t("web.automationRules.kind.location"),
  criticality: t("web.automationRules.kind.criticality"),
  crew: t("web.automationRules.kind.crew"),
  shift: t("web.automationRules.kind.shift"),
  raised_by: t("web.automationRules.kind.raisedBy"),
  title_words: t("web.automationRules.kind.titleWords"),
};
const CONDITION_KINDS = Object.keys(conditionLabels) as ConditionKind[];

export const chooseLabels: Record<ConditionKind, string> = {
  work_type: t("web.automationRules.choose.workType"),
  sub_type: t("web.automationRules.choose.subType"),
  priority: t("web.automationRules.choose.priority"),
  urgency: t("web.automationRules.choose.urgency"),
  asset: t("web.automationRules.choose.asset"),
  asset_type: t("web.automationRules.choose.assetType"),
  location: t("web.automationRules.choose.location"),
  criticality: t("web.automationRules.choose.criticality"),
  crew: t("web.automationRules.choose.crew"),
  shift: t("web.automationRules.choose.shift"),
  raised_by: t("web.automationRules.choose.raisedBy"),
  title_words: t("web.automationRules.choose.titleWords"),
};

export const thingKind = (kind: ConditionKind | ""): ThingKind | null =>
  ruleRefKinds.find((ref): ref is ThingKind => ref === kind) ?? null;

export function draftOfRule(rule: AutomationRule | null): RuleDraft {
  if (!rule)
    return { name: "", event: "", conditions: [], notify: null, webhooks: [] };
  const nameOf = (kind: RuleRefKind, id: string) =>
    rule.refs.find((ref) => ref.kind === kind && ref.id === id)?.name ??
    t("web.automationRules.unnamed");
  const named = (kind: RuleRefKind, ids: string[]) =>
    [...new Set(ids)].map((id) => ({ id, name: nameOf(kind, id) }));
  const told = rule.actions.flatMap((a) => (a.kind === "notify" ? [a] : []));
  const called = rule.actions.flatMap((a) =>
    a.kind === "webhook" && a.webhook ? [a.webhook] : [],
  );
  return {
    name: rule.name,
    event: rule.event,
    conditions: rule.conditions.map(({ kind, value }, index) => {
      const thing = thingKind(kind);
      return {
        key: `saved-${index}`,
        kind,
        value: String(value),
        name: thing ? nameOf(thing, String(value)) : "",
      };
    }),
    notify: told.length
      ? {
          people: named(
            "person",
            told.flatMap((a) => a.people),
          ),
          roles: [...new Set(told.flatMap((a) => a.roles))],
          crews: named(
            "crew",
            told.flatMap((a) => a.crews),
          ),
        }
      : null,
    webhooks: named("webhook", called).map((webhook) => ({
      key: `saved-${webhook.id}`,
      ...webhook,
    })),
  };
}

const rawCondition = ({ kind, value }: ConditionDraft) => ({
  kind,
  value: kind === "priority" ? Number(value) : value,
});

/** What the draft would send, whether or not Hum would take it. */
const rawRule = ({ name, event, conditions, notify, webhooks }: RuleDraft) => ({
  name,
  event,
  conditions: conditions.map(rawCondition),
  actions: [
    ...(notify
      ? [
          {
            kind: "notify",
            people: notify.people.map((p) => p.id),
            roles: notify.roles,
            crews: notify.crews.map((c) => c.id),
          },
        ]
      : []),
    ...webhooks.map(({ id }) => ({ kind: "webhook", webhook: id })),
  ],
});

export const isDirty = (draft: RuleDraft, saved: RuleDraft): boolean =>
  JSON.stringify(rawRule(draft)) !== JSON.stringify(rawRule(saved));

const chosen = ({ webhooks }: RuleDraft) => webhooks.filter(({ id }) => id);

/** What to preview, or null while part of what decides a match is missing or doesn't fit. */
export function ruleQuestion(draft: RuleDraft): RuleQuestion | null {
  const read = readRuleTrigger(rawRule(draft));
  return "trigger" in read
    ? { ...read.trigger, webhooks: chosen(draft).map(({ id }) => id) }
    : null;
}

/** The rule to send, once `ruleProblems` and `misfits` find nothing. */
export function ruleInput(draft: RuleDraft): AutomationRuleInput {
  const read = readAutomationRuleInput(rawRule(draft));
  if ("field" in read) throw new Error(`automation rule ${read.field}`);
  return read.rule;
}

const fits = (event: RuleEventKind, kind: ConditionKind) =>
  (ruleEventConditions[event] as readonly ConditionKind[]).includes(kind);

/** The conditions the chosen event can't have. They stay until taken away. */
export const misfits = ({ event, conditions }: RuleDraft): ConditionDraft[] =>
  conditions.filter(({ kind }) => event && kind && !fits(event, kind));

/** What a new condition can be, or `row` itself: it fits, and no other row has it. */
export function conditionKinds(
  { event, conditions }: RuleDraft,
  row?: ConditionDraft,
): ConditionKind[] {
  return CONDITION_KINDS.filter(
    (kind) =>
      kind === row?.kind ||
      ((!event || fits(event, kind)) &&
        !conditions.some((c) => c !== row && c.kind === kind)),
  );
}

function conditionProblem(row: ConditionDraft): string | null {
  if (!row.kind) return t("web.automationRules.noKind");
  const alone = {
    // Every condition fits this event, so only the value can be wrong.
    event: "work_order_created",
    conditions: [rawCondition(row)],
  };
  return "trigger" in readRuleTrigger(alone) ? null : chooseLabels[row.kind];
}

/** What is wrong, under `name`, `event`, `actions`, or a condition's or webhook's own key. */
export function ruleProblems(draft: RuleDraft): Record<string, string> {
  const problems: Record<string, string> = {};
  const { name, event, conditions, notify, webhooks } = draft;
  if (!name.trim()) problems.name = t("web.automationRules.noName");
  else {
    const read = readAutomationRuleInput(rawRule(draft));
    if ("field" in read && read.field === "name")
      problems.name = t("web.automationRules.badName");
  }
  if (!event) problems.event = t("web.automationRules.noEvent");
  for (const row of conditions) {
    const problem = conditionProblem(row);
    if (problem) problems[row.key] = problem;
  }
  for (const { key, id } of webhooks)
    if (!id) problems[key] = t("web.automationRules.chooseWebhook");
  if (!notify && !webhooks.length)
    problems.actions = t("web.automationRules.noAction");
  else if (
    notify &&
    !notify.people.length &&
    !notify.roles.length &&
    !notify.crews.length
  )
    problems.actions = t("web.automationRules.noRecipient");
  return problems;
}

/** What the preview waits for, or null when it can be worked out. */
export function previewMissing(draft: RuleDraft): string | null {
  if (!draft.event) return t("web.automationRules.noEvent");
  for (const row of draft.conditions) {
    const problem = conditionProblem(row);
    if (problem) return problem;
  }
  return misfits(draft).length ? t("web.automationRules.misfitFoot") : null;
}

const andList = (items: readonly string[]) =>
  new Intl.ListFormat("en", { style: "long", type: "conjunction" }).format(
    items,
  );

const eventPhrases: Record<RuleEventKind, string> = {
  work_order_created: t("web.automationRules.when.workOrderCreated"),
  work_order_status_moved: t("web.automationRules.when.workOrderStatusMoved"),
  asset_created: t("web.automationRules.when.assetCreated"),
  asset_changed: t("web.automationRules.when.assetChanged"),
  location_created: t("web.automationRules.when.locationCreated"),
  location_changed: t("web.automationRules.when.locationChanged"),
  pm_created: t("web.automationRules.when.pmCreated"),
  pm_changed: t("web.automationRules.when.pmChanged"),
  approval_waiting: t("web.automationRules.when.approvalWaiting"),
  approval_approved: t("web.automationRules.when.approvalApproved"),
  approval_rejected: t("web.automationRules.when.approvalRejected"),
  approval_reassigned: t("web.automationRules.when.approvalReassigned"),
  work_on_hold: t("web.automationRules.when.workOnHold"),
  work_moved_back: t("web.automationRules.when.workMovedBack"),
  work_cancelled: t("web.automationRules.when.workCancelled"),
  work_reopened: t("web.automationRules.when.workReopened"),
  breakdown_on_the_spot: t("web.automationRules.when.breakdownOnTheSpot"),
  safety_on_the_spot: t("web.automationRules.when.safetyOnTheSpot"),
  priority_one_created: t("web.automationRules.when.priorityOneCreated"),
  work_commented: t("web.automationRules.when.workCommented"),
  pm_work_order_created: t("web.automationRules.when.pmWorkOrderCreated"),
  pm_cycle_outcome_recorded: t(
    "web.automationRules.when.pmCycleOutcomeRecorded",
  ),
  meter_reading_confirmed: t("web.automationRules.when.readingConfirmed"),
};

function detailPhrase({ kind, value, name }: ConditionDraft): string {
  switch (kind) {
    case "work_type":
      return t("web.automationRules.with.workType", {
        value: isWorkType(value) ? workTypeLabels[value] : value,
      });
    case "sub_type":
      return t("web.automationRules.with.subType", { name });
    case "priority":
      return t("web.automationRules.with.priority", { value });
    case "urgency": {
      const urgency = urgencies.find((u) => u === value);
      return t("web.automationRules.with.urgency", {
        value: urgency ? urgencyLabels[urgency] : value,
      });
    }
    case "asset_type":
      return t("web.automationRules.with.assetType", { name });
    case "criticality":
      return t("web.automationRules.with.criticality", { value });
    case "crew":
      return t("web.automationRules.with.crew", { name });
    case "shift":
      return t("web.automationRules.with.shift", { name });
    default:
      return t("web.automationRules.with.titleWords", { words: value.trim() });
  }
}

/** What the rule does once it matches, or null while it does nothing yet. */
function doesPhrase(draft: RuleDraft): string | null {
  const { notify } = draft;
  const webhooks = andList(chosen(draft).map(({ name }) => name));
  const who = andList([
    ...(notify?.crews ?? []).map((c) => c.name),
    ...(notify?.roles ?? []).map((role) =>
      t("web.automationRules.every", { role: roleName(role) }),
    ),
    ...(notify?.people ?? []).map((p) => p.name),
  ]);
  if (who && webhooks)
    return t("web.automationRules.does.tellAndCall", { who, webhooks });
  if (who) return t("web.automationRules.does.tell", { who });
  return webhooks ? t("web.automationRules.does.call", { webhooks }) : null;
}

/** The whole rule in one sentence, or null until it starts and does something. */
export function ruleSentence(draft: RuleDraft): string | null {
  const { event } = draft;
  const does = doesPhrase(draft);
  if (!event || !does) return null;
  const rows = draft.conditions.filter((row) => !conditionProblem(row));
  const named = (...kinds: ConditionKind[]) =>
    rows.filter(({ kind }) => kind && kinds.includes(kind));
  const places = named("location", "asset");
  const raisers = named("raised_by");
  const details = rows.filter(
    (row) => !places.includes(row) && !raisers.includes(row),
  );
  const start = [
    eventPhrases[event],
    places.length &&
      t("web.automationRules.on", {
        names: andList(places.map((p) => p.name)),
      }),
    details.length &&
      t("web.automationRules.with", {
        details: andList(details.map(detailPhrase)),
      }),
  ]
    .filter(Boolean)
    .join(" ");
  return raisers.length
    ? t("web.automationRules.sentence.doesRaisedBy", {
        start,
        name: andList(raisers.map((p) => p.name)),
        does,
      })
    : t("web.automationRules.sentence.does", { start, does });
}

export function goneText(kind: RuleRefKind, name: string): string {
  switch (kind) {
    case "crew":
      return t("web.automationRules.gone.crew", { name });
    case "shift":
      return t("web.automationRules.gone.shift", { name });
    case "sub_type":
      return t("web.automationRules.gone.subType", { name });
    case "asset":
      return t("web.automationRules.gone.asset", { name });
    case "asset_type":
      return t("web.automationRules.gone.assetType", { name });
    case "location":
      return t("web.automationRules.gone.location", { name });
    case "webhook":
      return t("web.automationRules.gone.webhook", { name });
    default:
      return t("web.automationRules.gone.person", { name });
  }
}

/** Why a call to the webhook sends nothing now, or null when it sends. */
export function webhookOffText(
  state: RuleWebhookState | undefined,
  name: string,
): string | null {
  if (state === "paused")
    return t("web.automationRules.webhookPaused", { name });
  return state === "off" ? t("web.automationRules.webhookOff", { name }) : null;
}

/** What the rule names that does nothing now, and why. */
export const refWarnings = ({ refs }: AutomationRule): string[] => [
  ...new Set(
    refs.flatMap(({ kind, name, gone, state }) =>
      gone ? goneText(kind, name) : (webhookOffText(state, name) ?? []),
    ),
  ),
];

/** Whether something the draft names has left the lists it is chosen from. */
export const isGone = (
  choices: AutomationRuleChoices,
  kind: RuleRefKind,
  id: string,
): boolean => id !== "" && !choices[kind].some((choice) => choice.id === id);

/** Why a rule isn't running, or null when it is. `reason` is for a pause by Hum. */
export function stateText(
  { state, author }: AutomationRule,
  timeZone: string,
  now: Date,
): { text: string; reason: string | null } | null {
  const today = (at: string) => siteDay(at, timeZone, now).kind === "today";
  const day = (at: string) => intervalDay(at, { year: false, timeZone });
  switch (state.kind) {
    case "on":
      return null;
    case "new":
      return { text: t("web.automationRules.off"), reason: null };
    case "restored":
      return {
        text: state.at
          ? t("web.automationRules.offRestoredOn", { day: day(state.at) })
          : t("web.automationRules.offRestored"),
        reason: null,
      };
    case "paused":
      return {
        text: t("web.automationRules.pausedBy", {
          name: state.by,
          when: today(state.at) ? siteClock(state.at, timeZone) : day(state.at),
        }),
        reason: null,
      };
    case "paused_by_hum": {
      const { at } = state;
      return {
        text: !at
          ? t("web.automationRules.pausedByHum")
          : today(at)
            ? t("web.automationRules.pausedByHumAt", {
                time: siteClock(at, timeZone),
              })
            : t("web.automationRules.pausedByHumOn", { day: day(at) }),
        reason:
          state.reason === "author_gone"
            ? t("web.automationRules.authorGone", { name: author.name })
            : t("web.automationRules.tooManyRuns"),
      };
    }
  }
}

/** What stands above the list until the last rule a restore switched off is on or removed. */
export function restoredText(
  rules: readonly (AutomationRule | UnavailableRule)[],
): string | null {
  for (const rule of rules) {
    const at =
      "position" in rule
        ? rule.restored_on
        : rule.state.kind === "restored"
          ? rule.state.at
          : undefined;
    if (at === undefined) continue;
    return at
      ? t("web.automationRules.restoredOn", {
          day: intervalDay(at, { year: false }),
        })
      : t("web.automationRules.restored");
  }
  return null;
}

/** Who wrote it and how often it ran, in the site's week and on its clock. */
export function quietText(
  { author, runs: { week, last } }: AutomationRule,
  timeZone: string,
  now: Date,
): string {
  const by = t("web.automationRules.author", { name: author.name });
  if (!last) return by;
  const ran = week
    ? t("web.automationRules.ranThisWeek", {
        count: week,
        when:
          siteDay(last, timeZone, now).kind === "today"
            ? t("web.automationRules.ranToday", {
                time: siteClock(last, timeZone),
              })
            : siteStepTime(last, timeZone),
      })
    : t("web.automationRules.lastRan", {
        day: intervalDay(last, { timeZone }),
      });
  return `${by} · ${ran}`;
}

/** The rule that takes the removed one's place, or the last; null when none is left. */
export function afterRemoved(
  was: readonly Pick<AutomationRule, "id">[],
  now: readonly Pick<AutomationRule, "id">[],
  id: string,
): string | null {
  const place = was.findIndex((rule) => rule.id === id);
  return (now[place] ?? now.at(-1))?.id ?? null;
}

/** A row's control. A review opens the rule, which goes on from its preview. */
type RuleControl =
  | "pause"
  | "resume"
  | "review-on"
  | "review-resume"
  | "admin-only";

export function controlOf(
  { state, needs_preview }: AutomationRule,
  admin: boolean,
): RuleControl {
  switch (state.kind) {
    case "on":
      return "pause";
    case "paused":
      return needs_preview ? "review-resume" : "resume";
    case "paused_by_hum":
      return "review-resume";
    case "new":
      return "review-on";
    case "restored":
      return admin ? "review-on" : "admin-only";
  }
}

/** What the editor's foot leads to: a change is saved before the rule goes on. */
type FootAction =
  | { kind: "save" }
  /** `waits` until the preview answers for the rule as it is saved. */
  | { kind: "switch-on" | "resume"; waits: boolean }
  | { kind: "admin-only" | "none" };

export function footAction(
  rule: AutomationRule | null,
  { dirty, fresh, admin }: { dirty: boolean; fresh: boolean; admin: boolean },
): FootAction {
  if (!rule || dirty) return { kind: "save" };
  const waits = rule.needs_preview && !fresh;
  switch (controlOf(rule, admin)) {
    case "pause":
      return { kind: "none" };
    case "admin-only":
      return { kind: "admin-only" };
    case "review-on":
      return { kind: "switch-on", waits };
    case "resume":
    case "review-resume":
      return { kind: "resume", waits };
  }
}

const HOUR = 3_600_000;

/** The most matches within one hour, and when the last of them was. */
function busiestHour(matches: RuleMatch[]): { count: number; at: string } {
  const times = matches.map(({ at }) => ({ at, ms: Date.parse(at) }));
  let busiest = { count: 0, at: "" };
  let first = 0;
  // Newest first, so `first` is the end of the hour that `ms` begins.
  for (const [i, { ms }] of times.entries()) {
    while ((times[first]?.ms ?? ms) - ms >= HOUR) first++;
    const count = i - first + 1;
    if (count > busiest.count)
      busiest = { count, at: times[first]?.at ?? busiest.at };
  }
  return busiest;
}

function callText({ name, calls, skipped }: RulePreviewCall): string | null {
  switch (skipped) {
    case "paused":
      return t("web.automationRules.preview.skipped.paused", { name });
    case "off":
      return t("web.automationRules.preview.skipped.off", { name });
    case "removed":
      return t("web.automationRules.preview.skipped.removed", { name });
    case "no_access":
      return t("web.automationRules.preview.skipped.noAccess", { name });
    case null:
      return calls
        ? t("web.automationRules.preview.called", { name, count: calls })
        : null;
  }
}

export function previewTexts(
  { matches, days, unknown, calls }: RulePreviewView,
  timeZone: string,
): {
  answer: string;
  calls: string[];
  days: string | null;
  tooOften: string | null;
  unknown: string | null;
} {
  const count = matches.length;
  const busiest = busiestHour(matches);
  return {
    answer:
      count === 0
        ? t("web.automationRules.preview.none")
        : t("web.automationRules.preview.matched", { count }),
    calls: calls.flatMap((call) => callText(call) ?? []),
    days:
      days < 30 ? t("web.automationRules.preview.days", { count: days }) : null,
    tooOften:
      busiest.count > MOST_RUNS_AN_HOUR
        ? t("web.automationRules.preview.tooOften", {
            count: busiest.count,
            day: intervalDay(busiest.at, { year: false, timeZone }),
            most: MOST_RUNS_AN_HOUR,
          })
        : null,
    unknown: unknown
      ? t("web.automationRules.preview.unknown", { count: unknown })
      : null,
  };
}

export function exampleText(
  { code, title, at }: RuleMatch,
  { notify }: RuleDraft,
  calls: readonly RulePreviewCall[],
  timeZone: string,
): string {
  const reached = [
    ...(notify?.crews ?? []).map((c) => c.name),
    ...(notify?.roles ?? []).map(roleName),
    ...(notify?.people ?? []).map((p) => p.name),
    ...calls.filter((call) => !call.skipped).map((call) => call.name),
  ].join(", ");
  return [
    code ?? title ?? t("web.automationRules.unnamed"),
    siteDayTime(at, timeZone),
    reached,
  ]
    .filter(Boolean)
    .join(" · ");
}

export const runText = (
  { code, name, at, did }: AutomationRuleRun,
  timeZone: string,
): string => [code ?? name, siteDayTime(at, timeZone), did].join(" · ");

/** As many as the preview shows before its `Show all`. */
export const EXAMPLES = 5;

/** The runs to show, and what more there is: the `rest` of these, or a `page`. */
export function shownRuns(
  { runs, next }: AutomationRuleRuns,
  all: boolean,
): { runs: AutomationRuleRun[]; more: "rest" | "page" | null } {
  if (!all && runs.length > EXAMPLES)
    return { runs: runs.slice(0, EXAMPLES), more: "rest" };
  return { runs, more: next ? "page" : null };
}

/** A change answers without the choices, so the ones last read stay. */
export function latestView(
  was: AutomationRulesView | null,
  now: AutomationRulesView,
): AutomationRulesView {
  return { ...now, choices: now.choices ?? was?.choices };
}

/** Insert unreadable rows at their original places for movement and focus. */
export function listedRules(view: AutomationRulesView | null) {
  const rows: (AutomationRule | UnavailableRule)[] = [...(view?.rules ?? [])];
  for (const row of view?.unavailable ?? [])
    rows.splice(row.position - 1, 0, row);
  return rows;
}

export function movedTo(
  rules: readonly Pick<AutomationRule, "id">[],
  id: string,
  index: number,
): { from: string[]; to: string[] } {
  const from = rules.map((rule) => rule.id);
  const to = from.filter((other) => other !== id);
  to.splice(index, 0, id);
  return { from, to };
}

const FIELDS: readonly AutomationRuleField[] = [
  "id",
  "name",
  "event",
  "conditions",
  "actions",
];

/** The answers only these calls give; anything else is `null`. */
export function parseAutomationRulesError(
  body: unknown,
): AutomationRulesError | null {
  const { error, field, by, at } = (body ?? {}) as Record<string, unknown>;
  switch (error) {
    case "not_found":
    case "role_refused":
    case "bad_request":
    case "admin_only":
    case "preview_needed":
    case "automation_order_changed":
      return { error };
    case "invalid": {
      const known = FIELDS.find((f) => f === field);
      return known ? { error, field: known } : null;
    }
    case "automation_rule_changed":
      return (by === null || typeof by === "string") && typeof at === "string"
        ? { error, by, at }
        : null;
    default:
      return null;
  }
}

/**
 * The rule an add already made, when its answer was lost and the add was sent
 * again with other content. Its first version, so that saving over it tells
 * about anyone's change since.
 */
export function addedByLostSave(
  failure: Failure<AutomationRulesError>,
  rules: readonly AutomationRule[],
  id: string,
): AutomationRule | null {
  if (failure.error !== "invalid" || failure.field !== "id") return null;
  const added = rules.find((rule) => rule.id === id);
  return added ? { ...added, version: 1 } : null;
}

export function failureText(
  failure: Failure<AutomationRulesError>,
  timeZone: string,
): string {
  switch (failure.error) {
    case "no_connection":
      return t("web.automationRules.noAnswer");
    case "not_found":
      return t("web.automationRules.ruleGone");
    case "admin_only":
      return t("web.automationRules.adminOnly");
    case "preview_needed":
      return t("web.automationRules.previewNeeded");
    case "automation_order_changed":
      return t("web.automationRules.orderChanged");
    case "automation_rule_changed":
      return t("web.automationRules.changedBy", {
        name: failure.by ?? t("web.automationRules.hum"),
        time: siteClock(failure.at, timeZone),
      });
    case "invalid":
      return failure.field === "conditions" || failure.field === "actions"
        ? t("web.automationRules.notHere")
        : t("web.automationRules.failed");
    default:
      return t("web.automationRules.failed");
  }
}
