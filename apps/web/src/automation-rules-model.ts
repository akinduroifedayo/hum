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
  isPlanningAction,
  isWorkOrderEvent,
  isWorkType,
  type Meter,
  MOST_RUNS_AN_HOUR,
  mayHere,
  mayRaiseWork,
  NOTIFICATION_EVENTS,
  numberInput,
  type PlanningAction,
  type PlanningOverlap,
  type PlanningRule,
  planningOverlaps,
  type ReadinessCheckName,
  type ReadingTest,
  type Role,
  type RuleChoice,
  type RuleCondition,
  type RuleEventKind,
  type RuleMatch,
  type RulePreviewCall,
  type RulePreviewView,
  type RuleRefKind,
  type RuleWebhookState,
  readAutomationRuleInput,
  readinessCheckLabels,
  readinessChecks,
  readRuleActions,
  readRuleTrigger,
  roleName,
  ruleEventConditions,
  ruleEventLabel,
  ruleRefKinds,
  type Session,
  siteClock,
  siteDay,
  siteDayTime,
  siteStepTime,
  type UnavailableRule,
  type Urgency,
  urgencies,
  urgencyLabels,
  type WorkType,
  workTypeLabels,
} from "@hum/session";
import type { Failure } from "./api-call.ts";
import { readingText } from "./meters-copy.ts";

/** What a preview is of. `id` is the rule whose place in the list it takes; without one it is last. */
export type RulePreviewAsk = Pick<
  AutomationRule,
  "event" | "conditions" | "actions"
> & { id?: string };
type ConditionKind = RuleCondition["kind"];
type ThingKind = Extract<RuleRefKind, ConditionKind>;

/** The blanks one `Then` row fills, each with the kind of thing it takes. */
export const fillRefs = {
  fill_lead: "lead",
  fill_crew: "crew",
  fill_sub_type: "sub_type",
} as const;
export type FillKind = keyof typeof fillRefs;
const FILL_KINDS = Object.keys(fillRefs) as FillKind[];

/** Kept with its name, so something that leaves the lists still reads. */
export interface Named {
  id: string;
  name: string;
}
/** What a reading is of, or null until it is chosen, and the limit as it is typed. */
export interface ReadingDraft {
  of:
    | (({ meter_id: string } | { meter_kind: Meter["kind"] }) & {
        /** The one it had when it was chosen. */
        unit: string;
      })
    | null;
  is: ReadingTest["is"];
  limit: string;
}
export interface ConditionDraft {
  key: string;
  kind: ConditionKind | "";
  /** Empty for a reading, which has `reading` instead. */
  value: string;
  /** Of what an id or a reading stands for; empty for anything else. */
  name: string;
  reading?: ReadingDraft;
}
/** The work order to raise, as it is typed and chosen. */
export interface RaiseDraft {
  title: string;
  work_type: WorkType | "";
  urgency: Urgency | "";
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
  /** Each is null while the rule doesn't do it; an empty id isn't chosen yet. */
  fill: Record<FillKind, Named> | null;
  readiness: ReadinessCheckName[] | null;
  checklist: Named | null;
  raise: RaiseDraft | null;
  /** `quantity` is as typed. */
  purchase: { part: Named; quantity: string } | null;
  /** The webhooks it calls. An empty id isn't chosen yet. */
  webhooks: readonly WebhookDraft[];
}
export type ActionRow =
  | "fill"
  | "readiness"
  | "checklist"
  | "raise"
  | "purchase"
  | "notify";
const ACTION_ROWS: readonly ActionRow[] = [
  "fill",
  "readiness",
  "checklist",
  "raise",
  "purchase",
  "notify",
];

const NOTHING: Named = { id: "", name: "" };
export const emptyActions = {
  notify: { people: [], roles: [], crews: [] },
  fill: {
    fill_lead: NOTHING,
    fill_crew: NOTHING,
    fill_sub_type: NOTHING,
  },
  readiness: [],
  checklist: NOTHING,
  raise: { title: "", work_type: "", urgency: "" },
  purchase: { part: NOTHING, quantity: "" },
} satisfies Pick<RuleDraft, ActionRow>;

export const actionLabels: Record<ActionRow, string> = {
  fill: t("web.automationRules.fill"),
  readiness: t("web.automationRules.readiness"),
  checklist: t("web.automationRules.checklist"),
  raise: t("web.automationRules.raise"),
  purchase: t("web.automationRules.purchase"),
  notify: t("web.automationRules.tell"),
};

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
  meter_reading: t("web.automationRules.group.readings"),
};
export const eventGroups = Object.entries(recordLabels).map(
  ([record, label]) => ({
    label,
    events: EVENT_KINDS.filter(
      (event) => NOTIFICATION_EVENTS[event].record === record,
    ),
  }),
);

/** An event as a rule's page names it. */
export const eventName = (event: RuleEventKind) =>
  event === "meter_reading_confirmed"
    ? t("web.automationRules.event.readingConfirmed")
    : ruleEventLabel(event);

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
  reading: t("web.automationRules.kind.reading"),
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
  reading: t("web.automationRules.choose.meter"),
};

export const thingKind = (kind: ConditionKind | ""): ThingKind | null =>
  ruleRefKinds.find((ref): ref is ThingKind => ref === kind) ?? null;

/** One condition as it starts, or once its kind is chosen again. */
export const emptyCondition = (
  kind: ConditionDraft["kind"],
): Omit<ConditionDraft, "key"> => ({
  kind,
  value: "",
  name: "",
  ...(kind === "reading"
    ? { reading: { of: null, is: "over", limit: "" } }
    : {}),
});

const meterName = (name: string, asset: string | null) =>
  asset ? t("web.automationRules.meterOn", { meter: name, asset }) : name;
/** Any meter of a kind, on its own and within a sentence. */
const anyMeter = {
  hours: [
    t("web.automationRules.anyHours"),
    t("web.automationRules.with.anyHours"),
  ],
  counter: [
    t("web.automationRules.anyCounter"),
    t("web.automationRules.with.anyCounter"),
  ],
} as const satisfies Record<Meter["kind"], readonly [string, string]>;

type ReadingOf = NonNullable<ReadingDraft["of"]>;
/** Something to choose for a reading. `name` is how a sentence says it. */
export interface MeterOption {
  id: string;
  code: string | null;
  name: string;
  detail?: string;
  of: ReadingOf;
  says: string;
}
/** The unit is part of it: chosen in another unit, a limit means something else. */
const optionId = (of: ReadingOf) =>
  JSON.stringify(["meter_id" in of ? of.meter_id : of.meter_kind, of.unit]);

/**
 * What a reading can be of: every kind and unit the site has a meter of, then
 * each meter by its asset's code. What the row has now stays among them.
 */
export function meterOptions(
  { meter: meters }: AutomationRuleChoices,
  row?: ConditionDraft,
): { options: MeterOption[]; chosen: string | null; gone: boolean } {
  const kinds = new Map<string, MeterOption>();
  const each: MeterOption[] = [];
  for (const { id, code, name, meter } of meters) {
    if (!meter) continue;
    const { kind, unit } = meter;
    const all = { meter_kind: kind, unit };
    kinds.set(optionId(all), {
      id: optionId(all),
      code: null,
      name: anyMeter[kind][0],
      detail: unit,
      of: all,
      says: anyMeter[kind][1],
    });
    const one = { meter_id: id, unit };
    each.push({
      id: optionId(one),
      code,
      name,
      detail: unit,
      of: one,
      says: meterName(name, code),
    });
  }
  const options = [
    ...[...kinds.values()].sort((a, b) => a.id.localeCompare(b.id)),
    ...each,
  ];
  const of = row?.reading?.of;
  if (!row || !of) return { options, chosen: null, gone: false };
  const chosen = optionId(of);
  const gone = !options.some((option) => option.id === chosen);
  if (gone)
    options.unshift({
      id: chosen,
      code: null,
      name: "meter_kind" in of ? anyMeter[of.meter_kind][0] : row.name,
      detail: of.unit,
      of,
      says: row.name,
    });
  return { options, chosen, gone };
}

/** What is wrong with what a condition names, once it has left the site. */
export function goneCondition(
  row: ConditionDraft,
  choices: AutomationRuleChoices,
): string | null {
  const { kind, value, name, reading } = row;
  if (reading?.of) {
    const { of } = reading;
    if (!meterOptions(choices, row).gone) return null;
    if ("meter_kind" in of)
      return of.meter_kind === "hours"
        ? t("web.automationRules.gone.hours")
        : t("web.automationRules.gone.counter", { unit: of.unit });
    const now = choices.meter.find((m) => m.id === of.meter_id)?.meter;
    return now
      ? t("web.automationRules.gone.meterUnit", { name, unit: now.unit })
      : goneText("meter", name);
  }
  const thing = thingKind(kind);
  return thing && isGone(choices, thing, value) ? goneText(thing, name) : null;
}

/** The limit in full, as a person would type it. */
const limitText = (limit: number) =>
  new Intl.NumberFormat("en-US", {
    useGrouping: false,
    maximumFractionDigits: 100,
  }).format(limit);

export function draftOfRule(rule: AutomationRule | null): RuleDraft {
  if (!rule)
    return {
      name: "",
      event: "",
      conditions: [],
      notify: null,
      fill: null,
      readiness: null,
      checklist: null,
      raise: null,
      purchase: null,
      webhooks: [],
    };
  const nameOf = (kind: RuleRefKind, id: string) =>
    rule.refs.find((ref) => ref.kind === kind && ref.id === id)?.name ??
    t("web.automationRules.unnamed");
  const named = (kind: RuleRefKind, ids: string[]) =>
    [...new Set(ids)].map((id) => ({ id, name: nameOf(kind, id) }));
  const told = rule.actions.flatMap((a) => (a.kind === "notify" ? [a] : []));
  const values = new Map(
    rule.actions.flatMap((a) => ("value" in a ? [[a.kind, a.value]] : [])),
  );
  const filled = (kind: FillKind): Named => {
    const id = values.get(kind);
    return id ? { id, name: nameOf(fillRefs[kind], id) } : NOTHING;
  };
  const template = values.get("apply_checklist");
  const called = rule.actions.flatMap((a) =>
    a.kind === "webhook" && a.webhook ? [a.webhook] : [],
  );
  const checks = rule.actions.flatMap((a) =>
    a.kind === "apply_readiness" ? a.checks : [],
  );
  const work = rule.actions.find((a) => a.kind === "raise_work_order");
  const suggests = rule.actions.find((a) => a.kind === "suggest_purchase");
  const readingOf = (test: ReadingTest): Omit<ConditionDraft, "key"> => {
    const { is, unit } = test;
    const limit = limitText(test.limit);
    const drafted = (of: ReadingOf, name: string) => ({
      ...emptyCondition("reading"),
      name,
      reading: { of, is, limit },
    });
    if ("meter_kind" in test) {
      const { meter_kind } = test;
      return drafted({ meter_kind, unit }, anyMeter[meter_kind][1]);
    }
    const { meter_id } = test;
    const ref = rule.refs.find(({ id }) => id === meter_id);
    const name = meterName(nameOf("meter", meter_id), ref?.code ?? null);
    return drafted({ meter_id, unit }, name);
  };
  return {
    name: rule.name,
    event: rule.event,
    conditions: rule.conditions.map((condition, index) => {
      if (condition.kind === "reading")
        return { key: `saved-${index}`, ...readingOf(condition.value) };
      const { kind, value } = condition;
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
    fill: FILL_KINDS.some((kind) => values.has(kind))
      ? {
          fill_lead: filled("fill_lead"),
          fill_crew: filled("fill_crew"),
          fill_sub_type: filled("fill_sub_type"),
        }
      : null,
    readiness: checks.length ? checks : null,
    checklist: template
      ? { id: template, name: nameOf("checklist_template", template) }
      : null,
    raise: work
      ? { title: work.title, work_type: work.work_type, urgency: work.urgency }
      : null,
    purchase: suggests
      ? {
          part: { id: suggests.part, name: nameOf("part", suggests.part) },
          quantity: String(suggests.quantity),
        }
      : null,
    webhooks: named("webhook", called).map((webhook) => ({
      key: `saved-${webhook.id}`,
      ...webhook,
    })),
  };
}

const rawCondition = ({ kind, value, reading }: ConditionDraft) => ({
  kind,
  value: reading
    ? {
        ...reading.of,
        is: reading.is,
        limit: numberInput(reading.limit) ?? reading.limit,
      }
    : kind === "priority"
      ? Number(value)
      : value,
});

/** What each action row would send, whether or not Hum would take it. */
const rawActions: {
  [K in ActionRow]: (row: NonNullable<RuleDraft[K]>) => unknown[];
} = {
  fill: (fill) => {
    const chosen = FILL_KINDS.filter((kind) => fill[kind].id);
    return (chosen.length ? chosen : FILL_KINDS.slice(0, 1)).map((kind) => ({
      kind,
      value: fill[kind].id,
    }));
  },
  readiness: (checks) => [{ kind: "apply_readiness", checks }],
  checklist: ({ id }) => [{ kind: "apply_checklist", value: id }],
  raise: (work) => [{ kind: "raise_work_order", ...work }],
  purchase: ({ part, quantity }) => [
    {
      kind: "suggest_purchase",
      part: part.id,
      quantity: /^\d+$/.test(quantity.trim()) ? Number(quantity) : quantity,
    },
  ],
  notify: ({ people, roles, crews }) => [
    {
      kind: "notify",
      people: people.map((p) => p.id),
      roles,
      crews: crews.map((c) => c.id),
    },
  ],
};
const rawRow = <K extends ActionRow>(draft: RuleDraft, row: K): unknown[] => {
  const chosen = draft[row];
  return chosen === null
    ? []
    : rawActions[row](chosen as NonNullable<RuleDraft[K]>);
};

const rawCall = ({ id }: WebhookDraft) => ({ kind: "webhook", webhook: id });

/** What the draft would send, whether or not Hum would take it. */
const rawRule = (draft: RuleDraft) => ({
  name: draft.name,
  event: draft.event,
  conditions: draft.conditions.map(rawCondition),
  actions: [
    ...ACTION_ROWS.flatMap((row) => rawRow(draft, row)),
    ...draft.webhooks.map(rawCall),
  ],
});

export const isDirty = (draft: RuleDraft, saved: RuleDraft): boolean =>
  JSON.stringify(rawRule(draft)) !== JSON.stringify(rawRule(saved));

const chosen = ({ webhooks }: RuleDraft) => webhooks.filter(({ id }) => id);

/** What the preview would be of, or null while the event or a condition is missing or something doesn't fit. */
export function previewAsk(draft: RuleDraft): RulePreviewAsk | null {
  const read = readRuleTrigger(rawRule(draft));
  if ("field" in read || actionMisfits(draft).length) return null;
  const { trigger } = read;
  // An action that isn't finished yet isn't in the preview.
  const actions = [
    ...ACTION_ROWS.map((row) => rawRow(draft, row)),
    chosen(draft).map(rawCall),
  ].flatMap((raw) => readRuleActions(raw, trigger.event) ?? []);
  return { ...trigger, actions };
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

const fitsAction = (event: RuleDraft["event"], row: ActionRow) =>
  row === "notify" ||
  row === "purchase" ||
  !event ||
  (row === "raise" ? mayRaiseWork(event) : isWorkOrderEvent(event));

/** The actions the chosen event can't have. They stay until taken away. */
export const actionMisfits = (draft: RuleDraft): ActionRow[] =>
  ACTION_ROWS.filter((row) => draft[row] && !fitsAction(draft.event, row));

/** The actions a rule can still get. */
export const actionsOffered = (draft: RuleDraft): ActionRow[] =>
  ACTION_ROWS.filter((row) => !draft[row] && fitsAction(draft.event, row));

/** What the foot says while something doesn't fit, or null. */
export const misfitNote = (draft: RuleDraft): string | null =>
  misfits(draft).length
    ? t("web.automationRules.misfitFoot")
    : actionMisfits(draft).length
      ? t("web.automationRules.misfitAction")
      : null;

/** The sub-types a rule may fill in: of its work type, when it has one. */
export function subTypesOffered(
  { conditions }: RuleDraft,
  choices: AutomationRuleChoices,
): RuleChoice[] {
  const type = conditions.find((c) => c.kind === "work_type")?.value;
  return choices.sub_type.filter((s) => !type || s.work_type === type);
}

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
    // The condition fits its event, so only the value can be wrong.
    event: row.reading ? "meter_reading_confirmed" : "work_order_created",
    conditions: [rawCondition(row)],
  };
  if ("trigger" in readRuleTrigger(alone)) return null;
  return row.reading?.of
    ? t("web.automationRules.badLimit")
    : chooseLabels[row.kind];
}

/** What is wrong, under `name`, `event`, `actions`, an action's row or part of it, or a condition's or webhook's own key. */
export function ruleProblems(
  draft: RuleDraft,
  choices?: AutomationRuleChoices,
): Record<string, string> {
  const problems: Record<string, string> = {};
  const {
    name,
    event,
    conditions,
    notify,
    fill,
    readiness,
    checklist,
    raise,
    purchase,
    webhooks,
  } = draft;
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
  if (!ACTION_ROWS.some((row) => draft[row]) && !webhooks.length)
    problems.actions = t("web.automationRules.noAction");
  if (
    notify &&
    !notify.people.length &&
    !notify.roles.length &&
    !notify.crews.length
  )
    problems.notify = t("web.automationRules.noRecipient");
  if (fill && FILL_KINDS.every((kind) => !fill[kind].id))
    problems.fill = t("web.automationRules.noFill");
  const subType = fill?.fill_sub_type.id;
  if (
    subType &&
    choices?.sub_type.some((s) => s.id === subType) &&
    !subTypesOffered(draft, choices).some((s) => s.id === subType)
  )
    problems.fill_sub_type = t("web.automationRules.otherWorkType");
  if (readiness?.length === 0)
    problems.readiness = t("web.automationRules.noChecks");
  if (checklist && !checklist.id)
    problems.checklist = t("web.automationRules.noChecklist");
  if (raise) {
    if (!raise.title.trim())
      problems.raise_title = t("web.automationRules.noTitle");
    else if (
      // Everything else here is right, so only the title can be wrong.
      !readRuleActions(
        rawActions.raise({
          title: raise.title,
          work_type: "corrective",
          urgency: "normal",
        }),
        "asset_changed",
      )
    )
      problems.raise_title = t("web.automationRules.badTitle");
    if (!raise.work_type)
      problems.raise_work_type = t("web.automationRules.choose.workType");
    if (!raise.urgency)
      problems.raise_urgency = t("web.automationRules.choose.urgency");
  }
  if (purchase) {
    if (!purchase.part.id) problems.part = t("web.automationRules.noPart");
    // Any part will do here: only the quantity is judged.
    const alone = rawActions.purchase({
      ...purchase,
      part: { id: "00000000-0000-4000-8000-000000000000", name: "" },
    });
    if (!readRuleActions(alone))
      problems.quantity = t("web.automationRules.badQuantity");
  }
  return problems;
}

/** What the preview waits for, or null when it can be worked out. */
export function previewMissing(draft: RuleDraft): string | null {
  if (!draft.event) return t("web.automationRules.noEvent");
  for (const row of draft.conditions) {
    const problem = conditionProblem(row);
    if (problem) return problem;
  }
  return misfitNote(draft);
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
  work_assigned: t("web.automationRules.when.workAssigned"),
  work_rescheduled: t("web.automationRules.when.workRescheduled"),
  work_due: t("web.automationRules.when.workDueOrOverdue"),
  work_parts_moved: t("web.automationRules.when.partsMoved"),
  work_parts_short: t("web.automationRules.when.partsShort"),
  work_parts_issued: t("web.automationRules.when.partsIssued"),
  work_parts_returned: t("web.automationRules.when.partsReturned"),
  work_parts_picked: t("web.automationRules.when.partsPicked"),
  work_parts_kit_ready: t("web.automationRules.when.partsKitReady"),
  meter_reading_confirmed: t("web.automationRules.when.readingConfirmed"),
};

function detailPhrase({ kind, value, name, reading }: ConditionDraft): string {
  if (reading?.of) {
    const limit = numberInput(reading.limit);
    const past = {
      name,
      limit: limit === null ? "" : readingText(limit, reading.of.unit),
    };
    return reading.is === "over"
      ? t("web.automationRules.with.over", past)
      : t("web.automationRules.with.under", past);
  }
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

const checkNames = (checks: readonly ReadinessCheckName[]) =>
  readinessChecks
    .filter((check) => checks.includes(check))
    .map((check) => readinessCheckLabels[check]);

const toldNames = (
  { people, roles, crews }: NonNullable<RuleDraft["notify"]>,
  role: (role: Role) => string,
) => [
  ...crews.map((c) => c.name),
  ...roles.map(role),
  ...people.map((p) => p.name),
];

/** What a rule asks for: `4 × Shaft seal`. */
const askedFor = ({ part, quantity }: NonNullable<RuleDraft["purchase"]>) =>
  t("web.automationRules.does.asked", {
    quantity: quantity.trim(),
    part: part.name,
  });

/** Whether it can be asked for. One that isn't finished yet isn't in the preview. */
const canAsk = (
  purchase: RuleDraft["purchase"],
): purchase is NonNullable<RuleDraft["purchase"]> =>
  !!purchase && readRuleActions(rawActions.purchase(purchase)) !== null;

/** What the rule does, one phrase for each action. */
function doesPhrases({
  fill,
  readiness,
  checklist,
  raise,
  purchase,
  notify,
  webhooks,
}: RuleDraft) {
  const lead = fill?.fill_lead.name;
  const subType = fill?.fill_sub_type.name;
  const blanks = [
    lead && t("web.automationRules.does.lead", { name: lead }),
    fill?.fill_crew.name,
    subType && t("web.automationRules.with.subType", { name: subType }),
  ].filter((blank) => !!blank) as string[];
  return [
    blanks.length &&
      t("web.automationRules.does.fill", { names: andList(blanks) }),
    readiness &&
      t("web.automationRules.does.readiness", {
        count: readiness.length,
        checks: andList(checkNames(readiness)),
      }),
    checklist &&
      t("web.automationRules.does.checklist", { name: checklist.name }),
    raise?.work_type &&
      raise.urgency &&
      t("web.automationRules.does.raise", {
        title: raise.title.trim(),
        type: workTypeLabels[raise.work_type],
        urgency: urgencyLabels[raise.urgency],
      }),
    purchase &&
      t("web.automationRules.does.purchase", { asked: askedFor(purchase) }),
    notify &&
      t("web.automationRules.does.tell", {
        who: andList(
          toldNames(notify, (role) =>
            t("web.automationRules.every", { role: roleName(role) }),
          ),
        ),
      }),
    webhooks.length &&
      t("web.automationRules.does.call", {
        webhooks: andList(webhooks.map((w) => w.name)),
      }),
  ].filter((phrase) => !!phrase) as string[];
}

/** The whole rule in one sentence, or null until it starts and does something. */
export function ruleSentence(draft: RuleDraft): string | null {
  const { event } = draft;
  const problems = ruleProblems(draft);
  // One action that isn't finished leaves the sentence out.
  const parts = [
    "raise_title",
    "raise_work_type",
    "raise_urgency",
    "part",
    "quantity",
    ...draft.webhooks.map((w) => w.key),
  ];
  if (
    !event ||
    ["actions", ...ACTION_ROWS, ...parts].some((part) => problems[part])
  )
    return null;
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
  const does = andList(doesPhrases(draft));
  return raisers.length
    ? t("web.automationRules.sentenceDoesRaisedBy", {
        start,
        name: andList(raisers.map((p) => p.name)),
        does,
      })
    : t("web.automationRules.sentenceDoes", { start, does });
}

function conditionValue(row: ConditionDraft): string {
  const { kind, value, name, reading } = row;
  if (reading) {
    const { of } = reading;
    const meter =
      of && "meter_kind" in of ? anyMeter[of.meter_kind][0] : of && name;
    const is =
      reading.is === "over"
        ? t("web.automationRules.over")
        : t("web.automationRules.under");
    return [meter, is, reading.limit, of?.unit].filter(Boolean).join(" ");
  }
  if (kind === "work_type" && isWorkType(value)) return workTypeLabels[value];
  if (kind === "urgency")
    return urgencyLabels[urgencies.find((u) => u === value) ?? "normal"];
  return name || value;
}

/** What each action row has, in the order they are done; an unfinished one keeps what it has. */
const actionValues = (draft: RuleDraft): [ActionRow, string[]][] => {
  const { fill, readiness, checklist, raise, purchase, notify } = draft;
  const every = (role: Role) =>
    t("web.automationRules.every", { role: roleName(role) });
  const rows: [ActionRow, string[] | null][] = [
    ["fill", fill && FILL_KINDS.map((kind) => fill[kind].name)],
    ["readiness", readiness && checkNames(readiness)],
    ["checklist", checklist && [checklist.name]],
    [
      "raise",
      raise && [
        raise.title,
        raise.work_type && workTypeLabels[raise.work_type],
        raise.urgency && urgencyLabels[raise.urgency],
      ],
    ],
    ["purchase", purchase && [purchase.part.name, purchase.quantity]],
    ["notify", notify && toldNames(notify, every)],
  ];
  return rows.flatMap(([row, values]) => (values ? [[row, values]] : []));
};

/**
 * The rule as its page has it, in words that can be read and copied, for
 * someone who may not change it any more. What was typed stays as it was typed.
 */
export function plainRule(
  draft: RuleDraft,
): { label: string; values: string[] }[] {
  const line = (label: string, value: string) =>
    value ? t("web.automationRules.plain", { label, value }) : label;
  const conditions = draft.conditions.flatMap((row) =>
    row.kind ? [line(conditionLabels[row.kind], conditionValue(row))] : [],
  );
  const actions = actionValues(draft).map(([row, values]) =>
    line(actionLabels[row], values.filter(Boolean).join(", ")),
  );
  const calls = draft.webhooks.map(({ name }) =>
    line(t("web.automationRules.webhook"), name),
  );
  return [
    { label: t("web.automationRules.name"), values: [draft.name || "—"] },
    {
      label: t("web.automationRules.when"),
      values: [draft.event ? eventName(draft.event) : "—"],
    },
    {
      label: t("web.automationRules.if"),
      values: conditions.length
        ? conditions
        : [t("web.automationRules.every.time")],
    },
    {
      label: t("web.automationRules.then"),
      values: actions.length + calls.length ? [...actions, ...calls] : ["—"],
    },
  ];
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
    case "lead":
      return t("web.automationRules.gone.lead", { name });
    case "checklist_template":
      return t("web.automationRules.gone.checklist", { name });
    case "meter":
      return t("web.automationRules.gone.meter", { name });
    case "part":
      return t("web.automationRules.gone.part", { name });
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
export const refWarnings = (
  rule: AutomationRule,
  choices?: AutomationRuleChoices | undefined,
): string[] => [
  ...new Set([
    ...rule.refs.flatMap(({ kind, name, gone, state }) => {
      if (!gone) return webhookOffText(state, name) ?? [];
      return kind === "meter" && choices ? [] : goneText(kind, name);
    }),
    // A meter can still be there and count in another unit.
    ...draftOfRule(rule).conditions.flatMap(
      (row) => (choices && row.reading && goneCondition(row, choices)) || [],
    ),
  ]),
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
  { matches, days, unknown, raises, calls = [] }: Omit<RulePreviewView, "key">,
  timeZone: string,
  { purchase }: Pick<RuleDraft, "purchase"> = { purchase: null },
): {
  answer: string;
  /** How much work it would have raised, at the least. */
  raised: string | null;
  /** How many purchase requests it would have suggested. */
  suggested: string | null;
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
    raised: !(raises && count)
      ? null
      : raises.at_least
        ? t("web.automationRules.preview.raised", { count: raises.at_least })
        : t("web.automationRules.preview.raisedNone"),
    suggested:
      canAsk(purchase) && count > 0
        ? t("web.automationRules.preview.suggested", { count })
        : null,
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

/** What one planning action filled, in the draft's own names. */
function filledText(
  action: PlanningAction,
  { fill, checklist }: RuleDraft,
): string {
  switch (action.kind) {
    case "apply_readiness":
      return checkNames(action.checks).join(", ");
    case "apply_checklist":
      return checklist?.id === action.value ? checklist.name : "";
    default: {
      const named = fill?.[action.kind];
      return named?.id === action.value ? named.name : "";
    }
  }
}

/** What raising would have done at one match. */
function raiseText(raise: NonNullable<RuleMatch["raise"]>): string {
  if (raise.did === "nothing")
    return raise.why === "asset_retired"
      ? t("web.automationRules.preview.assetRetired")
      : t("web.automationRules.preview.noAsset");
  return raise.did === "raised"
    ? t("web.automationRules.preview.didRaise")
    : t("web.automationRules.preview.didMatchAgain");
}

export function exampleText(
  { code, title, at, planning, reading, raise, voided_since }: RuleMatch,
  draft: RuleDraft,
  timeZone: string,
  calls: readonly RulePreviewCall[] = [],
): string {
  const plans = draft.fill || draft.readiness || draft.checklist;
  const filled = planning.map((a) => filledText(a, draft)).filter(Boolean);
  const { purchase } = draft;
  const asks = canAsk(purchase) ? askedFor(purchase) : null;
  const told = draft.notify ? toldNames(draft.notify, roleName).join(", ") : "";
  const called = calls
    .filter((call) => !call.skipped)
    .map((call) => call.name)
    .join(", ");
  return [
    code ?? title ?? t("web.automationRules.unnamed"),
    reading && code ? title : null,
    siteDayTime(at, timeZone),
    reading ? readingText(reading.value, reading.unit) : null,
    voided_since ? t("web.automationRules.preview.voided") : null,
    ...(plans && !planning.length
      ? [t("web.automationRules.preview.nothingToFill")]
      : filled),
    raise ? raiseText(raise) : null,
    asks,
    ...(told && (plans || raise)
      ? [t("web.automationRules.preview.tells", { who: told }), called]
      : [[told, called].filter(Boolean).join(", ")]),
  ]
    .filter(Boolean)
    .join(" · ");
}

export const runText = (
  { code, name, at, did }: AutomationRuleRun,
  timeZone: string,
): string =>
  [code ?? name, siteDayTime(at, timeZone), did].filter(Boolean).join(" · ");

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

/** A higher rule that fills the same gap, and the words that say so. */
export interface OverlapNote {
  key: string;
  above: string;
  text: string;
}

const overlapText = (
  target: PlanningOverlap["target"],
  number: number,
): string => {
  switch (target) {
    case "lead_id":
      return t("web.automationRules.overlap.lead", { number });
    case "crew_id":
      return t("web.automationRules.overlap.crew", { number });
    case "sub_type_id":
      return t("web.automationRules.overlap.subType", { number });
    case "checklist":
      return t("web.automationRules.overlap.checklist", { number });
    default:
      return t("web.automationRules.overlap.readiness", { number });
  }
};

/**
 * What to warn about on each rule, by its id: the rules that are on above it
 * and may fill the same gap on the same work. `draft` stands for a rule as it
 * would be saved, on or not, in the place it would have. A rule Hum can't read
 * keeps its number and warns of nothing.
 */
export function overlapNotes(
  rules: readonly (AutomationRule | UnavailableRule)[],
  choices: AutomationRuleChoices,
  draft?: { id: string; rule: RulePreviewAsk; index: number },
): Map<string, OverlapNote[]> {
  const others = rules.filter((rule) => rule.id !== draft?.id);
  const listed: (PlanningRule | UnavailableRule)[] = others.map((rule) => {
    if ("position" in rule) return rule;
    const { id, name, event, conditions, actions, state } = rule;
    return {
      id,
      name,
      event,
      conditions,
      actions: state.kind === "on" ? actions.filter(isPlanningAction) : [],
    };
  });
  if (draft)
    listed.splice(draft.index, 0, {
      ...draft.rule,
      id: draft.id,
      name: "",
      actions: draft.rule.actions.filter(isPlanningAction),
    });
  const numbers = new Map(listed.map((rule, index) => [rule.id, index + 1]));
  const parents = new Map(choices.location.map((l) => [l.id, l.parent_id]));
  const notes = new Map<string, OverlapNote[]>();
  for (const { target, first, second } of planningOverlaps(
    listed.filter((rule): rule is PlanningRule => !("position" in rule)),
    parents,
  )) {
    const text = overlapText(target, numbers.get(first.id) ?? 0);
    const mine = notes.get(second.id) ?? [];
    // Several checks that both choose make one line.
    if (!mine.some((note) => note.text === text))
      mine.push({ key: `${first.id} ${text}`, above: first.id, text });
    notes.set(second.id, mine);
  }
  return notes;
}

/** A change answers without the choices, or whether a rule can be described, so what was last read stays. */
export function latestView(
  was: AutomationRulesView | null,
  now: AutomationRulesView,
): AutomationRulesView {
  if (now.choices) return now;
  return {
    ...now,
    choices: was?.choices,
    ...(was?.can_describe ? { can_describe: true as const } : {}),
  };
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
