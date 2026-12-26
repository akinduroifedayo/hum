import {
  type AutomationRuleChoices,
  type AutomationRuleInput,
  plainQuoteText,
  type RuleAction,
  type RuleChoice,
  type RuleCondition,
  type RuleRefKind,
  readAutomationRuleInput,
  readRuleTrigger,
  readsAsSafety,
  ruleEventConditions,
  ruleRefKinds,
  workOrderStatusLabels,
} from "@hum/session";

/**
 * Reads what a person asked a rule to do, and what the provider made of it
 * (#1505, Automation rules 4 and 11). The provider never names a record: it
 * quotes the person's words, and Hum finds the record in them itself. It reads
 * and writes nothing else.
 */

export const MAX_RULE_REQUEST = 1000;
const MAX_QUOTE_WORDS = 12;
const MAX_PARTS = 50;

/** What a rule never does (rule 4, AI rule 5), and why a request is declined. */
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

type LaterAction =
  | "fill_blanks"
  | "choose_readiness"
  | "use_checklist"
  | "raise_work_order"
  | "suggest_purchase"
  | "call_webhook";
/**
 * What the draft does with each action of rule 3. A new `RuleAction` kind
 * doesn't compile until it is here. `call_webhook` stays `by_hand`: it sends
 * data out of Hum, so a person adds it.
 */
const ACTIONS = {
  notify: "draft",
  fill_blanks: "not_available",
  choose_readiness: "not_available",
  use_checklist: "not_available",
  raise_work_order: "not_available",
  suggest_purchase: "not_available",
  call_webhook: "by_hand",
} as const satisfies Record<
  RuleAction["kind"] | LaterAction,
  "draft" | "not_available" | "by_hand"
>;
type ActionKind = keyof typeof ACTIONS;

/** Something the person asked for that the draft leaves to them. */
export interface RuleDraftUnsettled {
  field: keyof AutomationRuleInput | "request";
  /** The condition, action or kind of recipient, when there is one. */
  kind: RuleCondition["kind"] | ActionKind | RuleRefKind | null;
  /** The person's own words. */
  said: string | null;
  reason:
    | "missing"
    /** No usable record here has the name. */
    | "not_found"
    /** More than one record has it. */
    | "ambiguous"
    | "does_not_fit_event"
    /** Two values for one condition: "or" is a second rule (rule 2). */
    | "more_than_one"
    /** The event is any move of the status; a rule can't name one. */
    | "any_status"
    | "not_available"
    | "by_hand"
    /** Words no part of the draft rests on. */
    | "not_used";
}

/** The three groups and the name; what isn't settled is null or absent. */
export interface RuleDraftFields {
  name: string | null;
  event: AutomationRuleInput["event"] | null;
  conditions: RuleCondition[];
  actions: RuleAction[];
}

/** What the site's provider is sent, by the names `AI_FEATURES` must list. */
export type RuleDraftPayload = Record<
  "request" | "work_types" | "crews" | "places" | "assets",
  string | string[]
>;

interface Span {
  start: number;
  end: number;
}
interface Mention extends Span {
  kind: RuleRefKind;
  choice: RuleChoice;
}

/** Lower case that keeps every letter's length, so positions still match. */
const fold = (text: string) =>
  text.replace(/\p{Lu}/gu, (letter) => {
    const lower = letter.toLowerCase();
    return lower.length === letter.length ? lower : letter;
  });
const plain = (text: string) =>
  plainQuoteText(
    text.replace(/[\p{Cf}\p{Cc}]/gu, (c) => (/\s/.test(c) ? c : "")),
  );

/** Where `words` stand in `text`, whole words only. */
function spansOf(words: string, text: string): Span[] {
  const [wanted, within] = [fold(plain(words)), fold(text)];
  const spans: Span[] = [];
  if (!/[\p{L}\p{N}]/u.test(wanted)) return spans;
  const joins = (a = "", b = "") =>
    /[\p{L}\p{M}\p{N}]$/u.test(a) && /^[\p{L}\p{M}\p{N}]/u.test(b);
  for (
    let start = within.indexOf(wanted);
    start !== -1;
    start = within.indexOf(wanted, start + 1)
  ) {
    const end = start + wanted.length;
    if (
      !joins(within.slice(0, start), wanted) &&
      !joins(wanted, within.slice(end))
    )
      spans.push({ start, end });
  }
  return spans;
}
const holds = (outer: Span, inner: Span) =>
  outer.start <= inner.start && inner.end <= outer.end;

/**
 * The records the words name by their whole name or code. A name inside a
 * longer one doesn't count: "Line 3 packer" isn't "Line 3".
 */
function mentionsIn(
  request: string,
  choices: AutomationRuleChoices,
): Mention[] {
  const found = ruleRefKinds.flatMap((kind) =>
    choices[kind].flatMap((choice) =>
      [choice.name, choice.code ?? ""]
        .filter((name) => plain(name).length > 1)
        .flatMap((name) => spansOf(name, request))
        .map((span): Mention => ({ ...span, kind, choice })),
    ),
  );
  return found.filter(
    (m) => !found.some((n) => holds(n, m) && n.end - n.start > m.end - m.start),
  );
}

/** Where a demand starts, so "a closed work order" isn't one to close it. */
const DEMAND =
  /(?:^|[.,;:!?]\s*|\b(?:then|and|or|to|please|should|must|will|can|automatically|auto|hum|also)[ -]+)/u;
const demand = (verbs: RegExp) =>
  new RegExp(`${DEMAND.source}(?:${verbs.source})`, "iu");
/** What rule 4 refuses, in English. The provider refuses it in any language. */
const NEVER: readonly (readonly [RuleDraftRefusal, RegExp])[] = [
  [
    "priority",
    /\b(?:set|change|raise|lower|increase|reduce|bump|override|make|give)\b[^.;]{0,40}\bpriority\b/iu,
  ],
  ["readiness_met", /\bmark\b[^.;]{0,60}\b(?:met|ready)\b/iu],
  [
    "status",
    /\b(?:mark|move|set|change|put)\b[^.;]{0,60}\b(?:status|done|completed?|closed|cancell?ed|on hold|in progress|planned|scheduled|approved)\b/iu,
  ],
  [
    "stock",
    /\b(?:adjust|change|reduce|increase|update|set|issue|deduct|move|transfer|add to|take from)\b[^.;]{0,40}\bstock\b/iu,
  ],
  [
    "request_decision",
    demand(
      /(?:approve|accept|reject|decline|dismiss)\b[^.;]{0,40}\brequests?\b/u,
    ),
  ],
  ["purchasing", demand(/(?:order|buy|purchase|receive|approve)\b/u)],
  [
    "status",
    demand(/(?:close|cancel|complete|finish|reopen|start|schedule|hold)\b/u),
  ],
  ["delete", demand(/(?:delete|remove|erase|archive|retire)\b/u)],
  ["overwrite", demand(/(?:overwrite|override|replace)\b/u)],
];
/** A link, a labelled secret, or a long run of letters and digits. */
const SECRET =
  /\w+:\/\/|\b(?:password|passwd|secret|token|api[ _-]?key|bearer)\b\s*(?:is\b|[:=])?\s*\S*\d|(?=[\w+/=-]*\d)(?=[\w+/=-]*[a-z])[\w+/=-]{24,}/iu;

/** The words as Hum reads and sends them, why they are declined unsent, or null when they can't be read. */
export function readRuleRequest(
  value: unknown,
): { request: string } | { refused: RuleDraftRefusal } | null {
  if (typeof value !== "string" || value.length > MAX_RULE_REQUEST) return null;
  const request = plain(value);
  if (!/\p{L}/u.test(request) || request.length > MAX_RULE_REQUEST) return null;
  if (readsAsSafety(request)) return { refused: "safety" };
  if (SECRET.test(request)) return { refused: "secret" };
  const never = NEVER.find(([, pattern]) => pattern.test(request));
  return never ? { refused: never[0] } : { request };
}

/**
 * The words typed, and only the names among them that the settings say are
 * sent. A person, a shift or an asset type is never listed.
 */
export function ruleDraftPayload(
  request: string,
  choices: AutomationRuleChoices,
): RuleDraftPayload {
  const mentions = mentionsIn(request, choices);
  const names = (kind: RuleRefKind) => [
    ...new Set(
      mentions
        .filter((m) => m.kind === kind)
        .map((m) => m.choice.name)
        .filter((name) => !readsAsSafety(name) && !SECRET.test(name)),
    ),
  ];
  return {
    request,
    work_types: names("sub_type"),
    crews: names("crew"),
    places: names("location"),
    assets: names("asset"),
  };
}

/**
 * The provider's answer. `said` is always the person's own words, and between
 * them the parts quote all of the request. A record has no `value`. Anything
 * rule 4 refuses makes the whole answer `declined`, never a draft without it.
 */
export type RuleDraftAnswer =
  | { outcome: "declined"; reason: (typeof ruleDraftRefusals)[number] }
  | {
      outcome: "draft";
      name: string | null;
      event: { value: string; said: string } | null;
      conditions: { kind: string; value?: string | number; said: string }[];
      actions: {
        kind: ActionKind;
        said: string;
        /** For `notify`; a role has a `value`. */
        recipients?: { kind: string; value?: string; said: string }[];
      }[];
    };

const isObject = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw);
const only = (raw: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(raw).every((key) => keys.includes(key));
const isQuoted = (
  raw: unknown,
  keys: readonly string[],
): raw is { said: string } & Record<string, unknown> =>
  isObject(raw) && only(raw, [...keys, "said"]) && typeof raw.said === "string";
const isKind = (value: unknown): value is ActionKind =>
  typeof value === "string" && Object.hasOwn(ACTIONS, value);
const isList = (value: unknown): value is unknown[] =>
  Array.isArray(value) && value.length <= MAX_PARTS;

/** The answer in its exact shape, or null: an extra key or advice refuses all of it. */
export function readRuleDraftAnswer(raw: unknown): RuleDraftAnswer | null {
  if (!isObject(raw)) return null;
  if (raw.outcome === "declined") {
    const reason = ruleDraftRefusals.find((r) => r === raw.reason);
    return reason && only(raw, ["outcome", "reason"])
      ? { outcome: "declined", reason }
      : null;
  }
  const { name, event, conditions, actions } = raw;
  const valid =
    raw.outcome === "draft" &&
    only(raw, ["outcome", "name", "event", "conditions", "actions"]) &&
    (name === null || typeof name === "string") &&
    (event === null ||
      (isQuoted(event, ["value"]) && typeof event.value === "string")) &&
    isList(conditions) &&
    conditions.every(
      (c) => isQuoted(c, ["kind", "value"]) && typeof c.kind === "string",
    ) &&
    isList(actions) &&
    actions.every(
      (a) =>
        isQuoted(a, ["kind", "recipients"]) &&
        isKind(a.kind) &&
        (a.kind === "notify"
          ? isList(a.recipients) &&
            a.recipients.every(
              (r) =>
                isQuoted(r, ["kind", "value"]) && typeof r.kind === "string",
            )
          : a.recipients === undefined),
    );
  return valid ? (raw as RuleDraftAnswer) : null;
}

/** Words that join the parts of a request and ask for nothing. */
const JOINERS =
  /^(?:when|whenever|if|every|time|each|any|a|an|the|and|then|is|are|on|at|in|of|to|for|with|that|this|please|there|it|hum)$/u;

/**
 * The draft that the words themselves support, with everything else left to
 * the person. Null when a quote isn't in the words or a value isn't one a rule
 * can have: then nothing of the answer is used.
 */
export function settleRuleDraft(
  request: string,
  answer: Extract<RuleDraftAnswer, { outcome: "draft" }>,
  choices: AutomationRuleChoices,
): { draft: RuleDraftFields; unsettled: RuleDraftUnsettled[] } | null {
  const mentions = mentionsIn(request, choices);
  const used: Span[] = [];
  const unsettled: RuleDraftUnsettled[] = [];
  const leave = (
    field: RuleDraftUnsettled["field"],
    kind: RuleDraftUnsettled["kind"],
    said: string | null,
    reason: RuleDraftUnsettled["reason"],
  ) => unsettled.push({ field, kind, said, reason });

  const quoted = [
    ...(answer.event ? [answer.event] : []),
    ...answer.conditions,
    ...answer.actions,
    ...answer.actions.flatMap((a) => a.recipients ?? []),
  ];
  for (const { said } of quoted) {
    const spans = spansOf(said, request);
    if (spans.length === 0 || plain(said).split(" ").length > MAX_QUOTE_WORDS)
      return null;
    used.push(...spans);
  }

  /** The one record of `kind` the quote names. */
  const recordIn = (
    field: "conditions" | "actions",
    kind: RuleRefKind,
    said: string,
  ): string | null => {
    const spans = spansOf(said, request);
    const ids = new Set(
      mentions
        .filter((m) => m.kind === kind && spans.some((s) => holds(s, m)))
        .map((m) => m.choice.id),
    );
    const [id] = ids;
    if (ids.size === 1 && id) return id;
    leave(field, kind, said, ids.size === 0 ? "not_found" : "ambiguous");
    return null;
  };

  let event: RuleDraftFields["event"] = null;
  if (answer.event) {
    const read = readRuleTrigger({ event: answer.event.value, conditions: [] });
    if ("field" in read) return null;
    event = read.trigger.event;
    if (event === "work_order_status_moved") {
      const named = Object.values(workOrderStatusLabels).find((label) =>
        spansOf(label, request).some(
          (span) => !mentions.some((m) => holds(m, span)),
        ),
      );
      if (named) leave("event", null, answer.event.said, "any_status");
    }
  } else leave("event", null, null, "missing");

  const conditions: { said: string; condition: RuleCondition }[] = [];
  for (const { kind, value, said } of answer.conditions) {
    const fitting = Object.entries(ruleEventConditions).filter(([, kinds]) =>
      (kinds as readonly string[]).includes(kind),
    );
    const known = fitting[0];
    if (!known) return null;
    const ref = ruleRefKinds.find((k) => k === kind);
    if (ref && value !== undefined) return null;
    if (kind === "title_words" && spansOf(String(value), request).length === 0)
      return null;
    const held = ref ? recordIn("conditions", ref, said) : value;
    if (held === null) continue;
    const read = readRuleTrigger({
      event: known[0],
      conditions: [{ kind, value: held }],
    });
    const condition = "trigger" in read ? read.trigger.conditions[0] : null;
    if (!condition) return null;
    if (event && !fitting.some(([name]) => name === event))
      leave("conditions", condition.kind, said, "does_not_fit_event");
    else conditions.push({ said, condition });
  }
  const single = conditions.filter(({ said, condition }) => {
    const { kind, value } = condition;
    const clash =
      kind !== "title_words" &&
      conditions.some(
        ({ condition: c }) => c.kind === kind && c.value !== value,
      );
    if (clash) leave("conditions", kind, said, "more_than_one");
    return !clash;
  });

  const actions: RuleAction[] = [];
  for (const { kind, said, recipients = [] } of answer.actions) {
    const how = ACTIONS[kind];
    if (how !== "draft") {
      leave("actions", kind, said, how);
      continue;
    }
    const notify = {
      kind,
      people: [] as string[],
      roles: [] as unknown[],
      crews: [] as string[],
    };
    for (const recipient of recipients) {
      if (recipient.kind === "role") {
        notify.roles.push(recipient.value);
        continue;
      }
      const to = (["person", "crew"] as const).find(
        (k) => k === recipient.kind,
      );
      if (!to || recipient.value !== undefined) return null;
      const id = recordIn("actions", to, recipient.said);
      if (id) notify[to === "person" ? "people" : "crews"].push(id);
    }
    if (recipients.length === 0) leave("actions", kind, said, "missing");
    if (notify.people.length + notify.roles.length + notify.crews.length === 0)
      continue;
    const read = readAutomationRuleInput({
      name: "draft",
      event: "work_order_created",
      conditions: [],
      actions: [notify],
    });
    if ("field" in read) return null;
    actions.push(...read.rule.actions);
  }
  if (answer.actions.length === 0) leave("actions", null, null, "missing");

  const name = nameFrom(answer.name, request);
  if (!name) leave("name", null, null, "missing");

  for (const said of unusedIn(request, used))
    leave("request", null, said, "not_used");
  const seen = new Set<string>();
  return {
    draft: {
      name,
      event,
      conditions: single
        .map((c) => c.condition)
        .filter((c) => {
          const key = JSON.stringify([c.kind, c.value]);
          return !seen.has(key) && seen.add(key);
        }),
      actions,
    },
    unsettled,
  };
}

/** The provider's name for the rule, when its words are the person's own, give or take a plural. */
function nameFrom(value: string | null, request: string): string | null {
  const words = (text: string) =>
    fold(plain(text)).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const singular = (word: string) => word.replace(/s$/u, "");
  const own = new Set(words(request).map(singular));
  const read = readAutomationRuleInput({
    name: value && plain(value),
    event: "work_order_created",
    conditions: [],
    actions: [{ kind: "notify", people: [], roles: ["Planner"], crews: [] }],
  });
  if ("field" in read) return null;
  const { name } = read.rule;
  return words(name).every((word) => own.has(singular(word))) ? name : null;
}

/** The stretches of the request no quote covers, beyond joining words. */
function unusedIn(request: string, used: readonly Span[]): string[] {
  const stretches: string[] = [];
  let from: number | null = null;
  let to = 0;
  for (const { 0: word, index } of request.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
    const span = { start: index, end: index + word.length };
    if (used.some((u) => holds(u, span))) {
      if (from !== null) stretches.push(request.slice(from, to));
      from = null;
    } else if (from !== null || !JOINERS.test(fold(word))) {
      from ??= span.start;
      to = span.end;
    }
  }
  if (from !== null) stretches.push(request.slice(from, to));
  return stretches;
}
