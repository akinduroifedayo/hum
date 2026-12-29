import { t } from "@hum/i18n/web";
import {
  AI_FEATURES,
  type AutomationRule,
  type AutomationRuleChoices,
  aiOverviewCopy,
  MAX_RULE_REQUEST,
  type Role,
  type RuleAction,
  type RuleDraftDecisionRequest,
  type RuleDraftFields,
  type RuleDraftReply,
  type RuleDraftUnsettled,
  type RuleRefKind,
} from "@hum/session";
import type { DraftRefused } from "./automation-rules-api.ts";
import {
  type ConditionDraft,
  chooseLabels,
  draftOfRule,
  emptyCondition,
  isDirty,
  misfitNote,
  type Named,
  type RuleDraft,
  ruleInput,
  ruleProblems,
  thingKind,
} from "./automation-rules-model.ts";

/** A draft nobody has decided yet, beside the fields the person may be changing. */
export interface Drafted {
  proof: string;
  /** Of the rule it becomes: the same for every try at confirming this draft. */
  id: string;
  /** The fields as Hum filled them, with an empty one where it left a part open. */
  filled: RuleDraft;
  fields: RuleDraftFields;
  unsettled: readonly RuleDraftUnsettled[];
  /** Hum can't confirm it any more, so only `Reject` ends it. */
  dead: boolean;
  /** A Reject may have landed. Retry that choice without losing any hints. */
  rejectPending?: boolean;
  /** What the server said was open, for exactly this rule. */
  refused: { rule: RuleDraft; open: RuleDraftUnsettled[] } | null;
}

/** Every action a rule can take now, so words about another change with it. */
const TAKES = {
  notify: true,
  fill_lead: true,
  fill_crew: true,
  fill_sub_type: true,
  apply_readiness: true,
  apply_checklist: true,
  raise_work_order: true,
  suggest_purchase: true,
} satisfies Record<RuleAction["kind"], true>;

/** Everyone the actions tell. A draft's only ever tell people. */
const toldBy = (actions: readonly RuleAction[]) => {
  const told = actions.filter((a) => a.kind === "notify");
  return {
    people: told.flatMap((a) => a.people),
    roles: told.flatMap((a): Role[] => a.roles),
    crews: told.flatMap((a) => a.crews),
  };
};

export const wordsProblem = (words: string): string | null =>
  words.length > MAX_RULE_REQUEST
    ? t("web.ruleDraft.tooLong", { max: MAX_RULE_REQUEST.toLocaleString("en") })
    : null;

/** What `Draft it` sends, in the words the AI settings use. */
export const ruleDraftSends = (): string =>
  aiOverviewCopy.sends(AI_FEATURES.rule_drafts.sends.map((s) => s.label));

const isRecipient = (kind: RuleDraftUnsettled["kind"]) =>
  kind === "person" || kind === "crew" || kind === "role";
const isReported = ({ reason }: RuleDraftUnsettled) =>
  reason === "not_available" || reason === "by_hand";

/** How many new parts the items like `item` need between them. */
function needed(
  { field, kind }: RuleDraftUnsettled,
  unsettled: readonly RuleDraftUnsettled[],
): number {
  const alike = unsettled.filter((u) => u.field === field && u.kind === kind);
  const clashing = alike.filter((u) => u.reason === "more_than_one").length;
  return alike.length - Math.max(0, clashing - 1);
}

export function draftedFrom(
  { proof, draft, unsettled }: Extract<RuleDraftReply, { kind: "draft" }>,
  choices: AutomationRuleChoices,
  id: string,
): Drafted {
  const nameOf = (kind: RuleRefKind, at: string) =>
    choices[kind].find((c) => c.id === at)?.name ??
    t("web.automationRules.unnamed");
  const named = (kind: RuleRefKind, ids: string[]): Named[] =>
    [...new Set(ids)].map((at) => ({ id: at, name: nameOf(kind, at) }));
  const blanks = unsettled.flatMap((item, at): ConditionDraft[] => {
    const { field, kind, reason } = item;
    const like = unsettled.filter((u) => u.field === field && u.kind === kind);
    const own = Object.keys(chooseLabels).find((k) => k === kind);
    // A kind that can't go with the event would only have to be taken away.
    if (field !== "conditions" || !own || reason === "does_not_fit_event")
      return [];
    if (like.indexOf(item) >= needed(item, unsettled)) return [];
    return [
      {
        key: `open-${at}`,
        ...emptyCondition(own as keyof typeof chooseLabels),
      },
    ];
  });
  const told = toldBy(draft.actions);
  const tells =
    draft.actions.length > 0 ||
    unsettled.some(
      (u) =>
        u.field === "actions" && (isRecipient(u.kind) || u.kind === "notify"),
    );
  return {
    proof,
    id,
    fields: draft,
    unsettled,
    dead: false,
    refused: null,
    filled: {
      ...draftOfRule(null),
      name: draft.name ?? "",
      event: draft.event ?? "",
      conditions: [
        ...draft.conditions.map(({ kind, value }, at): ConditionDraft => {
          const thing = thingKind(kind);
          return {
            key: `drafted-${at}`,
            kind,
            value: String(value),
            name: thing ? nameOf(thing, String(value)) : "",
          };
        }),
        ...blanks,
      ],
      notify: tells
        ? {
            people: named("person", told.people),
            roles: [...new Set(told.roles)],
            crews: named("crew", told.crews),
          }
        : null,
    },
  };
}

const ids = (list: readonly Named[] = []) => list.map((n) => n.id).sort();
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

export interface DraftMarks {
  name: boolean;
  event: boolean;
  /** The keys of the conditions. */
  conditions: string[];
  people: boolean;
  roles: boolean;
  crews: boolean;
}

/** The fields that still hold what Hum drafted. One the person changed isn't. */
export function draftMarks(
  drafted: Drafted | null,
  draft: RuleDraft,
): DraftMarks {
  const was = drafted?.filled;
  const told = was?.notify;
  const now = draft.notify;
  const still = (a: readonly unknown[] = [], b: readonly unknown[] = []) =>
    a.length > 0 && same(a, b);
  return {
    name: !!was?.name && was.name === draft.name,
    event: !!was?.event && was.event === draft.event,
    conditions: draft.conditions
      .filter((row) =>
        was?.conditions.some(
          (c) =>
            c.key === row.key &&
            c.value !== "" &&
            c.kind === row.kind &&
            c.value === row.value,
        ),
      )
      .map((row) => row.key),
    people: still(ids(told?.people), ids(now?.people)),
    roles: still(
      [...(told?.roles ?? [])].sort(),
      [...(now?.roles ?? [])].sort(),
    ),
    crews: still(ids(told?.crews), ids(now?.crews)),
  };
}

/**
 * What the server would still refuse to confirm, by its own count: only a new
 * part of the same kind settles an item, and one part settles one. What it
 * last answered for this very rule comes first.
 */
export function openInDraft(
  drafted: Drafted,
  draft: RuleDraft,
): RuleDraftUnsettled[] {
  const { fields, unsettled, refused } = drafted;
  if (refused && !isDirty(draft, refused.rule)) return refused.open;
  const problems = ruleProblems(draft);
  const added = (has: readonly string[], had: readonly string[]) =>
    new Set(has.filter((at) => !had.includes(at))).size;
  const { people = [], roles = [], crews = [] } = draft.notify ?? {};
  const told = {
    person: added(ids(people), toldBy(fields.actions).people),
    crew: added(ids(crews), toldBy(fields.actions).crews),
    role: added(roles, toldBy(fields.actions).roles),
  };
  const supplied = ({ field, kind }: RuleDraftUnsettled): number => {
    if (field === "conditions")
      return added(
        draft.conditions
          .filter((c) => c.kind === kind && !problems[c.key])
          .map((c) => c.value.trim()),
        fields.conditions
          .filter((c) => c.kind === kind)
          .map((c) => String(c.value)),
      );
    if (kind === "person" || kind === "crew" || kind === "role")
      return told[kind];
    // With no action in the words, any the person adds will do.
    if (kind === null && actionsBeside(draft)) return 1;
    const named = unsettled.filter(
      (u) => u.field === "actions" && isRecipient(u.kind),
    ).length;
    return told.person + told.crew + told.role - named;
  };
  return unsettled.filter((item) => {
    const { field, reason } = item;
    if (isReported(item)) return false;
    if (reason === "not_used" || reason === "any_status") return true;
    if (field === "name") return problems.name !== undefined;
    if (field === "event") return !draft.event;
    return supplied(item) < needed(item, unsettled);
  });
}

/** Whether the rule does something besides telling people. */
const actionsBeside = (draft: RuleDraft): boolean =>
  !!(
    draft.fill ||
    draft.readiness ||
    draft.checklist ||
    draft.raise ||
    draft.purchase
  );

/** Whether something here could still take the place of what `item` asks for. */
function canSupply(
  item: RuleDraftUnsettled,
  { fields, unsettled }: Drafted,
  choices: AutomationRuleChoices,
): boolean {
  const { field, kind } = item;
  if (field !== "conditions" && kind !== "crew" && kind !== "person")
    return true;
  const thing =
    kind === "person" ? kind : thingKind(kind as ConditionDraft["kind"]);
  if (!thing) return true;
  const had =
    field === "conditions"
      ? fields.conditions.map((c) => String(c.value))
      : [...toldBy(fields.actions).people, ...toldBy(fields.actions).crews];
  const others = choices[thing].filter((c) => !had.includes(c.id));
  return others.length >= needed(item, unsettled);
}

/** Why the draft left it open, and what to do about it. */
function wordsFor(
  item: RuleDraftUnsettled,
  drafted: Drafted,
  choices: AutomationRuleChoices,
): { why: string | null; ask: string } {
  const { field, kind, reason, said } = item;
  const redo = t("web.ruleDraft.ask.redo");
  const why = (): string | null => {
    if (!said) return null;
    switch (reason) {
      case "not_found":
        return t("web.ruleDraft.why.notFound", { said });
      case "ambiguous":
        return t("web.ruleDraft.why.ambiguous", { said });
      case "unconfirmed":
        return t("web.ruleDraft.why.unconfirmed", { said });
      case "does_not_fit_event":
        return t("web.ruleDraft.why.doesNotFit", { said });
      case "any_status":
        return t("web.ruleDraft.why.anyStatus", { said });
      case "not_used":
        return t("web.ruleDraft.why.notUsed", { said });
      case "more_than_one":
        return t("web.ruleDraft.why.moreThanOne");
      default:
        return null;
    }
  };
  const ask = (): string => {
    if (
      reason === "not_used" ||
      reason === "any_status" ||
      field === "request" ||
      !canSupply(item, drafted, choices)
    )
      return redo;
    if (field === "name") return t("web.automationRules.noName");
    if (field === "event") return t("web.automationRules.noEvent");
    if (reason === "does_not_fit_event")
      return t("web.ruleDraft.ask.anotherEvent");
    if (kind === "role") return t("web.ruleDraft.ask.role");
    if (kind === "person") return chooseLabels.raised_by;
    if (kind === null) return t("web.automationRules.noAction");
    return kind in chooseLabels
      ? chooseLabels[kind as keyof typeof chooseLabels]
      : t("web.automationRules.noRecipient");
  };
  return { why: why(), ask: ask() };
}

export interface DraftNotes {
  request: string[];
  name: string | null;
  event: string | null;
  /** Under an empty condition, by its key. */
  rows: Record<string, string>;
  conditions: string[];
  actions: string[];
  people: string[];
  roles: string[];
  crews: string[];
  /** What the draft leaves out, which holds nothing. */
  left: string[];
}

const leftText = ({ kind, said }: RuleDraftUnsettled): string =>
  kind !== "call_webhook"
    ? t("web.ruleDraft.why.notUsed", { said: said ?? "" })
    : "call_webhook" in TAKES
      ? t("web.ruleDraft.left.webhook")
      : t("web.ruleDraft.left.webhookNotYet", { said: said ?? "" });

/** Each open item in words, under the field or the group it belongs to. */
export function draftNotes(
  drafted: Drafted | null,
  draft: RuleDraft,
  choices: AutomationRuleChoices,
): DraftNotes {
  const notes: DraftNotes = {
    request: [],
    name: null,
    event: null,
    rows: {},
    conditions: [],
    actions: [],
    people: [],
    roles: [],
    crews: [],
    left: drafted?.unsettled.filter(isReported).map(leftText) ?? [],
  };
  if (!drafted || drafted.dead) return notes;
  const add = (list: string[], text: string) => {
    if (!list.includes(text)) list.push(text);
  };
  for (const item of openInDraft(drafted, draft)) {
    const { why, ask } = wordsFor(item, drafted, choices);
    const text = [why, ask].filter(Boolean).join(" ");
    const { field, kind } = item;
    if (field === "request") add(notes.request, text);
    else if (field === "name") notes.name = text;
    else if (field === "event") notes.event = text;
    else if (field === "conditions") {
      const blanks = draft.conditions.filter(
        (row) => row.kind === kind && row.value === "",
      );
      const free = blanks.find((row) => !notes.rows[row.key]);
      if (free) notes.rows[free.key] = text;
      else if (blanks.length === 0) add(notes.conditions, text);
    } else if (
      draft.notify &&
      kind === "crew" &&
      // With no crew to choose from, the page has no list of them.
      choices.crew.length + draft.notify.crews.length > 0
    )
      add(notes.crews, text);
    else if (draft.notify && kind === "person") add(notes.people, text);
    else if (draft.notify && kind === "role") add(notes.roles, text);
    else add(notes.actions, text);
  }
  return notes;
}

/** The line under a condition. Only what doesn't fit or is gone is a warning. */
export function rowLine({
  misfit,
  gone,
  note,
}: {
  misfit: boolean;
  gone: string | null;
  /** What a draft left open there. */
  note: string | undefined;
}): { text: string; warns: boolean } | null {
  const warning = misfit ? t("web.automationRules.misfit") : gone;
  if (warning) return { text: warning, warns: true };
  return note ? { text: note, warns: false } : null;
}

/**
 * Each choice the rule still needs, in the words that ask for it. A name the
 * person cleared isn't one: that is checked when they confirm.
 */
export function draftMissing(
  drafted: Drafted,
  draft: RuleDraft,
  choices: AutomationRuleChoices,
): string[] {
  const open = drafted.dead ? [] : openInDraft(drafted, draft);
  const { rows } = draftNotes(drafted, draft, choices);
  const { name: _, ...problems } = ruleProblems(draft, choices);
  const asked = (key: string) =>
    key in rows ||
    open.some(
      ({ field }) => field === key || (field === "actions" && key === "notify"),
    );
  const misfit = misfitNote(draft);
  return [
    ...new Set([
      ...open.map((item) => wordsFor(item, drafted, choices).ask),
      ...Object.entries(problems).flatMap(([key, ask]) =>
        asked(key) ? [] : [ask],
      ),
      ...(misfit ? [misfit] : []),
    ]),
  ];
}

export interface DraftPreview {
  kind: "answer" | "missing" | "typing" | "offline" | "failed" | "working";
  /** In the answer's place, or null when the answer itself is shown. */
  answer: string | null;
  lines: string[];
}

/** What the preview says beside a draft: its own answer, or why there is none. */
export function draftPreview({
  missing,
  typing,
  online,
  failed,
  current,
}: {
  missing: readonly string[];
  /** Words are being typed; the preview waits until the field is left. */
  typing: boolean;
  online: boolean;
  /** Hum couldn't work it out for the rule on screen. */
  failed: boolean;
  /** There is an answer for exactly the rule on screen, young enough to use. */
  current: boolean;
}): DraftPreview {
  const waits = t("web.automationRules.preview.waits");
  if (missing.length)
    return {
      kind: "missing",
      answer: t("web.ruleDraft.preview.missing"),
      lines: [...missing],
    };
  if (typing)
    return {
      kind: "typing",
      answer: waits,
      lines: [t("web.ruleDraft.preview.typing")],
    };
  if (current) return { kind: "answer", answer: null, lines: [] };
  const offline = t("web.automationRules.preview.offline");
  if (failed)
    return {
      kind: "failed",
      answer: t("web.automationRules.preview.failed"),
      lines: online ? [] : [offline],
    };
  return online
    ? {
        kind: "working",
        answer: waits,
        lines: [t("web.automationRules.preview.working")],
      }
    : { kind: "offline", answer: waits, lines: [offline] };
}

/** Which of `Draft it`, `Reject` and `Confirm draft` do something when pressed. */
export function draftButtons({
  drafted,
  words,
  online,
  busy,
  drafting,
  preview,
}: {
  drafted: Drafted | null;
  words: string;
  online: boolean;
  /** Something is being saved or decided. */
  busy: boolean;
  drafting: boolean;
  /** Null without a draft. */
  preview: DraftPreview | null;
}): { draft: boolean; reject: boolean; confirm: boolean } {
  const free = online && !busy && !drafting;
  return {
    draft: free && !drafted && !!words.trim() && wordsProblem(words) === null,
    reject: free && drafted !== null,
    confirm:
      free &&
      drafted !== null &&
      !drafted.dead &&
      !drafted.rejectPending &&
      preview?.kind === "answer",
  };
}

/** On a site-wide call, not_found also means the site is no longer visible. */
export function lostRuleAccess(failure: DraftRefused): boolean {
  return (
    failure.error === "role_refused" ||
    failure.error === "not_found" ||
    (failure.error === "server_error" &&
      (failure.status === 401 || failure.status === 403))
  );
}

/** The busy button names the decision in progress for the other button.
 * Otherwise a waiting button points only to a reason present in the foot. */
export function decisionDescriptions(
  id: string,
  can: Pick<ReturnType<typeof draftButtons>, "confirm" | "reject">,
  deciding: "confirm" | "reject" | null,
  footId: string | undefined,
) {
  if (deciding === "confirm")
    return { confirm: undefined, reject: `${id}-confirm` };
  if (deciding === "reject")
    return { confirm: `${id}-reject`, reject: undefined };
  return {
    confirm: can.confirm ? undefined : footId,
    reject: can.reject ? undefined : footId,
  };
}

/**
 * An empty list alone cannot settle a Reject. A different server may still
 * accept a Confirm. Only a verified expiry or decision permits recovery.
 */
export function afterReject(
  failure: DraftRefused,
  drafted: Drafted,
  rules: readonly AutomationRule[] | null,
):
  | { kind: "refused" }
  | { kind: "ended" }
  | { kind: "made"; rule: AutomationRule }
  | { kind: "kept"; why: string; drafted: Drafted } {
  if (lostRuleAccess(failure)) return { kind: "refused" };
  const keep = (why: string) => ({
    kind: "kept" as const,
    why,
    drafted: { ...drafted, rejectPending: true },
  });
  switch (failure.error) {
    case "draft_decided":
    case "draft_expired": {
      if (!rules) return keep(t("web.automationRules.loadFailed"));
      const saved =
        failure.error === "draft_decided" ? failure.rule_id : drafted.id;
      const rule = rules.find((r) => r.id === saved);
      return rule ? { kind: "made", rule } : { kind: "ended" };
    }
    case "no_connection":
      return keep(t("web.ruleDraft.rejectUncertain"));
    case "server_error": {
      // A malformed success or a server failure can follow a committed Reject.
      const { status } = failure;
      return (status >= 200 && status < 300) || (status >= 500 && status < 600)
        ? keep(t("web.ruleDraft.rejectUncertain"))
        : keep(t("web.states.tryAgain"));
    }
    default:
      return keep(t("web.states.tryAgain"));
  }
}

/** What to say when no draft came. The words stay in the box. */
export function replyText(
  reply: Exclude<RuleDraftReply, { kind: "draft" }>,
): string {
  if (reply.kind === "none")
    return reply.reason === "ai_off"
      ? t("web.ruleDraft.aiOff")
      : t("web.ruleDraft.unavailable");
  switch (reply.reason) {
    case "stock":
      return t("web.ruleDraft.declined.stockV2");
    case "purchasing":
      return t("web.ruleDraft.declined.purchasingV2");
    case "request_decision":
      return t("web.ruleDraft.declined.request_decisionV2");
    case "status":
      return t("web.ruleDraft.declined.statusV3");
    case "priority":
      return t("web.ruleDraft.declined.priorityV2");
    case "readiness_met":
      return t("web.ruleDraft.declined.readiness_metV2");
    case "safety":
      return t("web.ruleDraft.declined.safety");
    case "delete":
      return t("web.ruleDraft.declined.deleteV2");
    case "overwrite":
      return t("web.ruleDraft.declined.overwriteV2");
    case "secret":
      return t("web.ruleDraft.declined.secret");
    case "not_a_rule":
      return t("web.ruleDraft.declined.not_a_rule");
  }
}

/** Whether a new draft would take the place of something the person entered. */
export const replacesTyped = (draft: RuleDraft): boolean =>
  isDirty(draft, draftOfRule(null));

export const confirmBody = (
  { proof, id }: Drafted,
  draft: RuleDraft,
  previewKey: string,
) =>
  ({
    proof,
    rule: { ...ruleInput(draft), id },
    preview_key: previewKey,
  }) satisfies RuleDraftDecisionRequest;

/**
 * The rule an earlier try at this draft made, whose answer was lost. With
 * changes since, its first version, so that saving over it tells about
 * anyone else's.
 */
export function madeBy(
  { id }: Drafted,
  draft: RuleDraft,
  rules: readonly AutomationRule[],
): { rule: AutomationRule; changed: boolean } | null {
  const rule = rules.find((r) => r.id === id);
  if (!rule) return null;
  const changed = isDirty(draft, draftOfRule(rule));
  return { rule: changed ? { ...rule, version: 1 } : rule, changed };
}
