import {
  type AutomationRuleChoices,
  type AutomationRuleInput,
  criticalityLevels,
  MAX_RULE_REQUEST,
  NOTIFICATION_EVENTS,
  plainQuoteText,
  priorities,
  type Role,
  type RuleAction,
  type RuleChoice,
  type RuleCondition,
  type RuleDraftActionKind,
  type RuleDraftFields,
  type RuleDraftRefusal,
  type RuleDraftUnsettled,
  type RuleEventKind,
  type RuleRefKind,
  readAutomationRuleInput,
  readRuleTrigger,
  readsAsSafety,
  ruleDraftRefusals,
  ruleEventConditions,
  ruleEventLabel,
  ruleRecipientRoles,
  urgencies,
  urgencyLabels,
  workOrderStatusLabels,
  workTypeLabels,
  workTypes,
} from "@hum/session";

/**
 * Reads what a person asked a rule to do, and what the provider made of it
 * (#1505, Automation rules 4 and 11). The provider never names a record: it
 * quotes the person's words, and Hum finds the record in them itself. It reads
 * and writes nothing else.
 */

const MAX_QUOTE_WORDS = 12;
const MAX_PARTS = 50;

/**
 * What the draft does with each action of rule 3. It only ever drafts who is
 * told: a person adds any other action in the editor. `call_webhook` stays
 * `by_hand`: it sends data out of Hum.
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
  RuleDraftActionKind,
  "draft" | "not_available" | "by_hand"
>;
type ActionKind = RuleDraftActionKind;

/** The kinds of thing a draft can name. The words never fill in the rest, which only an action or a reading takes. */
const NAMED = [
  "sub_type",
  "asset",
  "asset_type",
  "location",
  "crew",
  "shift",
  "raised_by",
  "person",
] as const satisfies readonly RuleRefKind[];

/** What the site's provider is sent, by the names `AI_FEATURES` must list. */
export type RuleDraftPayload = Record<
  "request" | "work_types" | "crews" | "places" | "assets",
  string | string[]
>;

interface Span {
  start: number;
  end: number;
}
/** A place in the request where the name of one or more records stands. */
interface Mention extends Span {
  records: { kind: RuleRefKind; choice: RuleChoice }[];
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

const isWordEnd = (before: string, after: string) =>
  !/[\p{L}\p{M}\p{N}]$/u.test(before) || !/^[\p{L}\p{M}\p{N}]/u.test(after);

/** Where `wanted` stands in `within`, whole words only. Both are plain and folded. */
function placesOf(wanted: string, within: string): Span[] {
  const spans: Span[] = [];
  if (!/[\p{L}\p{N}]/u.test(wanted)) return spans;
  for (
    let start = within.indexOf(wanted);
    start !== -1;
    start = within.indexOf(wanted, start + 1)
  ) {
    const end = start + wanted.length;
    // Two units hold any one letter.
    if (
      isWordEnd(within.slice(Math.max(0, start - 2), start), wanted) &&
      isWordEnd(wanted, within.slice(end, end + 2))
    )
      spans.push({ start, end });
  }
  return spans;
}
const spansOf = (words: string, request: string) =>
  placesOf(fold(plain(words)), fold(request));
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
  const within = fold(request);
  const named = new Map<string, Mention["records"]>();
  for (const kind of NAMED)
    for (const choice of choices[kind])
      for (const name of [choice.name, choice.code ?? ""]) {
        const wanted = fold(plain(name));
        if (wanted.length < 2 || !within.includes(wanted)) continue;
        const records = named.get(wanted);
        if (records) records.push({ kind, choice });
        else named.set(wanted, [{ kind, choice }]);
      }
  let reached = 0;
  return [...named]
    .flatMap(([wanted, records]) =>
      placesOf(wanted, within).map((span): Mention => ({ ...span, records })),
    )
    .sort((a, b) => a.start - b.start || b.end - a.end)
    .filter(({ end }) => {
      const outermost = end > reached;
      if (outermost) reached = end;
      return outermost;
    });
}

/** Where a demand starts, so "a closed work order" isn't one to close it. */
const DEMAND =
  /(?:^|[.,;:!?]\s*|\b(?:then|and|or|to|please|should|must|will|can|automatically|auto|hum|also)[ -]+)/u;
/**
 * The verb of the event itself, up to the first comma or "and": "when a work
 * order is put on hold". A second verb there is a demand and stays.
 */
const MOVED =
  /(\b(?:when|whenever|if|once|after|(?:each|every) time|as soon as)\b(?:(?!\b(?:and|then|is|are|was|were|make|ensure|sure)\b)[^,.;:!?])*?)\b(?:(?:is|are|was|were|gets?|got|(?:has|have) been)\s+(?:put|set|moved|changed|marked)|moves|goes|changes)\b(?:\s+to\s+complete\b)?/giu;
const RAISED =
  /(\b(?:when|whenever|if|once|after|(?:each|every) time|as soon as)\b(?:(?!\b(?:and|then|is|are|was|were)\b)[^,.;:!?])*?)\braise\b(?=[^,.;:!?]{0,30}\bpriority\s+(?:work|jobs?|breakdowns?)\b)/giu;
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
    /\b(?:adjust|change|reduce|increase|update|set|issue(?!\s+(?:is|was|gets|has)\b)|deduct|move|transfer|add to|take from)\b[^.;]{0,40}\bstock\b/iu,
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
/** A link, anything that names a password or key, a labelled token, or a long run of letters and digits. */
const SECRET =
  /\w+:\/\/|(?<![\p{L}\p{N}])(?:passwords?|passwd|pwd|passcode|passphrase|secret|credentials?|(?:api|access|private)[ _-]?key|(?:access|auth|api|bearer)[ _-]?token)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])(?:token|bearer)(?:\s+is\b|\s*[:=]|\s+\S*\d)|(?=[\w+/=-]*\d)(?=[\w+/=-]*[a-z])[\w+/=-]{24,}/iu;

/** The words as Hum reads and sends them, why they are declined unsent, or null when they can't be read. */
export function readRuleRequest(
  value: unknown,
): { request: string } | { refused: RuleDraftRefusal } | null {
  if (typeof value !== "string" || value.length > MAX_RULE_REQUEST) return null;
  const request = plain(value);
  if (!/\p{L}/u.test(request) || request.length > MAX_RULE_REQUEST) return null;
  if (readsAsSafety(request)) return { refused: "safety" };
  if (SECRET.test(request)) return { refused: "secret" };
  const asked = request.replace(MOVED, "$1").replace(RAISED, "$1");
  const never = NEVER.find(([, pattern]) => pattern.test(asked));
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
        .flatMap((m) => m.records)
        .filter((r) => r.kind === kind)
        .map((r) => r.choice.name)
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
  /^(?:when|whenever|if|every|time|each|any|a|an|the|and|then|is|are|on|at|in|of|to|for|with|that|this|please|there|it|hum|s)$/u;
/** Words that turn, narrow or widen what is asked, which no condition says. */
const TURNS =
  /^(?:.*n't|cannot|not|no|non|none|nor|neither|never|nobody|nothing|or|either|else|otherwise|other|except|excepting|excluding|exclude|excludes|apart|besides|unless|until|without|outside|unlike|but|only|just|instead|rather)$/u;
/** Words that start the place, time or limit of something. */
const SCOPE =
  /\b(?:on|in|at|for|from|by|with|under|near|inside|within|during|before|after|while|where|when|whenever|if|then|and)\b/u;

const TOKENS = /[\p{L}\p{M}\p{N}]+(?:'t(?![\p{L}\p{N}]))?/gu;
const escaped = (text: string) =>
  fold(plain(text)).replace(/[$()*+./?[\\\]^{|}]/g, "\\$&");
/** Where whole words or phrases stand in folded text. */
const standing = (words: string, folded: string): Span[] =>
  [
    ...folded.matchAll(
      new RegExp(
        `(?<![\\p{L}\\p{M}\\p{N}])(?:${words})(?![\\p{L}\\p{M}\\p{N}])`,
        "gu",
      ),
    ),
  ].map(({ 0: found, index }) => ({ start: index, end: index + found.length }));
const meets = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

type ValueKind = "work_type" | "urgency" | "priority" | "criticality" | "role";
const LEVEL = /(?: is| of| level)?/u.source;
const CRITICALITY = /(?:criticality|crit)/u.source;
/** A level only counts beside its own noun: "high" alone could be a priority. */
const level = (noun: string, value: string) =>
  `${value}[ -]${noun}|${noun}${LEVEL} ${value}`;
/** The words that mean each value: Hum's own label, and a few ordinary ones. */
function meanings(kind: ValueKind): [value: string | number, words: string][] {
  switch (kind) {
    case "work_type":
      return workTypes.map((type) => [
        type,
        `${escaped(workTypeLabels[type])}s?`,
      ]);
    case "urgency":
      return urgencies.map((urgency) => {
        const said = level("urgency", escaped(urgencyLabels[urgency]));
        const alone = { emergency: /emergency|emergencies/u, high: /urgent/u };
        return [
          urgency,
          urgency === "emergency" || urgency === "high"
            ? `${said}|${alone[urgency].source}`
            : said,
        ];
      });
    case "priority":
      // i18n-ignore: a pattern to look for, never shown
      return priorities.map((n) => [n, `priority${LEVEL} ${n}|p${n}`]);
    case "criticality":
      return criticalityLevels.map((l) => [
        l,
        `${CRITICALITY}${LEVEL} ${l.toLowerCase()}`,
      ]);
    case "role":
      return ruleRecipientRoles.map((role) => {
        const said = `${escaped(role)}s?`;
        // i18n-ignore: role codes
        if (role === "Admin") return [role, `${said}|administrators?`];
        // i18n-ignore: role codes
        return [role, role === "Team lead" ? `${said}|team leaders?` : said];
      });
  }
}
const VALUE_KINDS = [
  "work_type",
  "urgency",
  "priority",
  "criticality",
  "role",
] as const satisfies readonly ValueKind[];

const WORK_ORDER = /work orders?|jobs?/u.source;
const NOUNS: readonly (readonly [string, string])[] = [
  ["work_order", WORK_ORDER],
  ["asset", /assets?|machines?|equipment/u.source],
  ["location", /locations?|places?|areas?/u.source],
  ["pm", /pms?|preventive maintenance/u.source],
  ["meter_reading", /(?:meter )?readings?/u.source],
];
const NOUN_OF: Partial<Record<RuleRefKind, string>> = {
  asset: "asset",
  asset_type: "asset",
  location: "location",
  sub_type: "work_order",
};
const CREATED = /creat(?:es?|ed)|rais(?:es?|ed)|add(?:s|ed)?|log(?:s|ged)|new/u
  .source;
const CHANGED =
  /chang(?:es?|ed)|edit(?:s|ed)?|updat(?:es?|ed)|modif(?:y|ies|ied)/u.source;
const STATUS = /status(?: of)?/u.source;
const MOVED_TO = /mov(?:es?|ed)/u.source;
/** Beside a status, not one itself. */
const MOVES = /put|set|goes|gets|marked/u.source;
const SOMEONE = /someone|somebody|anyone|anybody|people|a person/u.source;
/** A pattern for whole words, with `IS`, `RAISED`, `A` and `ORDER` for the words they stand for. */
const words = (pattern: RegExp) =>
  pattern.source
    .replaceAll(" IS", /(?: (?:is|are|was|were|gets?|got))?/u.source)
    .replaceAll("RAISED", /(?:created|raised|logged)/u.source)
    .replaceAll("A ORDER", /(?:(?:a|the|any|each|every) )?ORDER/u.source)
    .replaceAll("ORDER", `(?:${WORK_ORDER})`);
/**
 * More words for an event than its own label, which always counts. `says`
 * needs its record named beside it, and `whole` says all of it. An event of the
 * registry (`ruleEventConditions`) that isn't here is known by its label alone,
 * so one added later is never guessed: other words leave it to the person.
 */
const EVENT_WORDS: Partial<
  Record<RuleEventKind, { says?: string; whole?: string }>
> = {
  approval_waiting: {
    says: words(/(?:waits?|waiting|awaiting|needs?)(?: for)? approval/u),
  },
  approval_approved: { whole: words(/approvals? IS approved/u) },
  approval_rejected: { whole: words(/approvals? IS rejected/u) },
  approval_reassigned: { whole: words(/approvals? IS reassigned/u) },
  work_on_hold: { says: words(/(?:put )?on hold/u) },
  work_cancelled: { says: words(/cancell?ed/u) },
  breakdown_on_the_spot: {
    whole: words(/breakdowns? IS RAISED on the spot/u),
  },
  safety_on_the_spot: {
    whole: words(/safety (?:work|ORDER) IS RAISED on the spot/u),
  },
  priority_one_created: {
    whole: words(/(?:priority (?:1|one)|p1) ORDER IS RAISED/u),
  },
  work_commented: {
    says: words(/comments? IS (?:added|posted|left)|comments|commented/u),
  },
  pm_work_order_created: { whole: words(/pm ORDER IS created/u) },
  // Assigned and due are known by their label: "assigned to Crew B" or "overdue"
  // alone is narrower than the event, and no condition says it.
  work_rescheduled: {
    whole: words(/ORDER's? day or shift(?: changes| IS changed)/u),
  },
  work_parts_moved: {
    whole: words(
      /reserved parts IS moved to another ORDER|part reservations? IS moved/u,
    ),
  },
  work_parts_short: {
    whole: words(/not enough parts for A ORDER|ORDER IS short of parts/u),
  },
  work_parts_issued: { whole: words(/parts IS issued to A ORDER/u) },
  work_parts_returned: {
    whole: words(
      /parts from A ORDER IS returned to stock|parts IS returned from A ORDER/u,
    ),
  },
  work_parts_picked: {
    whole: words(
      /parts for A ORDER IS picked|reserved parts IS picked to staging/u,
    ),
  },
  work_parts_kit_ready: {
    whole: words(
      /ORDER's? parts IS ready to collect|parts kit IS marked ready/u,
    ),
  },
  pm_cycle_outcome_recorded: {
    whole: words(/(?:pm )?cycle outcomes? IS recorded/u),
  },
  meter_reading_confirmed: {
    whole: words(/(?:meter )?readings? IS confirmed/u),
  },
};
const RULE_EVENTS = Object.keys(ruleEventConditions) as RuleEventKind[];
/** An event said by its record and a plain verb, not by words of its own. */
const isPlain = (event: RuleEventKind) =>
  NOUNS.some(([noun]) =>
    ["created", "changed", "status_moved"].some(
      (verb) => event === `${noun}_${verb}`,
    ),
  );

const CLAUSE_ENDS = /[,.;:!?]|\b(?:when|whenever|if|once|after|time|then)\b/gu;
const statuses = () =>
  [
    ...Object.values(workOrderStatusLabels).map(escaped),
    /completed|canceled/u.source,
  ].join("|");

/** Words that start the part of a request about what happens. */
const STARTS =
  /when|whenever|if|as|once|after|while|upon|(?:every|each|any) time/u.source;
/** Where that part may start when none of those stand in the request. */
const ABOUT = /about|of|on|for|every|each|any|who|that/u.source;
const TELLS = /tells?|notif(?:y|ies)|alerts?|inform|let|send|message/u.source;
/** What stands before a verb that asks Hum to act, unlike "when people raise". */
const OPENS =
  /(?:^|[,.;:!?]|\bthen\b)\s*(?:(?:and|then|please|also|hum|to|can|you)\s+)*$/u;
const NOTIFY =
  /tells?|notif(?:y|ies)|alerts?|inform|let|know|send|message|notification/u
    .source;
const TITLE =
  /titled?|contain(?:s|ing)?|has|includ(?:es|ing)|say(?:s|ing)|mention(?:s|ing)|words?/u
    .source;
/**
 * An action the draft only reports: the verb that starts it, and the records
 * its own object may name. Without the verb its quote answers for nothing.
 */
const REPORTED: Record<
  Exclude<ActionKind, "notify">,
  { verb: RegExp; names: readonly RuleRefKind[] }
> = {
  fill_blanks: {
    verb: /fill(?: in| out)?|assign|set/u,
    names: ["crew", "person", "sub_type"],
  },
  choose_readiness: { verb: /choose|tick|require/u, names: [] },
  use_checklist: { verb: /use|apply|attach/u, names: [] },
  raise_work_order: { verb: /raise|create|open/u, names: [] },
  suggest_purchase: { verb: /suggest|propose/u, names: [] },
  call_webhook: { verb: /call|trigger/u, names: [] },
};

/**
 * The draft that the words themselves support, with everything else left to
 * the person. Null when a quote isn't in the words or a value isn't one a rule
 * can have: then nothing of the answer is used. Each part answers only for the
 * words Hum knows for it, whatever else its quote holds.
 */
export function settleRuleDraft(
  request: string,
  answer: Extract<RuleDraftAnswer, { outcome: "draft" }>,
  choices: AutomationRuleChoices,
): { draft: RuleDraftFields; unsettled: RuleDraftUnsettled[] } | null {
  const mentions = mentionsIn(request, choices);
  const folded = fold(request);
  const used: Span[] = [];
  const unsettled = new Map<string, RuleDraftUnsettled>();
  const leave = (
    field: RuleDraftUnsettled["field"],
    kind: RuleDraftUnsettled["kind"],
    said: string | null,
    reason: RuleDraftUnsettled["reason"],
  ) =>
    unsettled.set(JSON.stringify([field, kind, said, reason]), {
      field,
      kind,
      said,
      reason,
    });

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
  }

  /** Where the words stand, except as part of a longer record name. */
  const heard = (words: string) =>
    standing(words, folded).filter(
      (s) =>
        !mentions.some((m) => holds(m, s) && m.end - m.start > s.end - s.start),
    );
  const heardIn = (words: string, quotes: readonly Span[]) =>
    heard(words).filter((s) => quotes.some((q) => meets(q, s)));

  const status = statuses();
  const verbs = [
    ["created", CREATED],
    ["changed", CHANGED],
    ["status_moved", `${STATUS}|${MOVED_TO}|${status}`],
  ].flatMap(([verb = "", words = ""]) =>
    heard(words).map((span) => ({ ...span, verb })),
  );
  const nouns = [
    ...NOUNS.flatMap(([noun, words]) =>
      heard(words).map((span) => ({ ...span, noun, generic: true })),
    ),
    ...meanings("work_type").flatMap(([, words]) =>
      heard(words).map((span) => ({
        ...span,
        noun: "work_order",
        generic: false,
      })),
    ),
    ...mentions.flatMap(({ start, end, records }) =>
      [...new Set(records.map((r) => NOUN_OF[r.kind]))].flatMap((noun) =>
        noun ? [{ start, end, noun, generic: false }] : [],
      ),
    ),
  ];

  /** The stretches about what happens. The rest is what Hum should do. */
  const eventParts = (): Span[] => {
    const asks = [
      ...heard(TELLS).map((span) => ({ ...span, tells: true })),
      ...Object.values(REPORTED).flatMap(({ verb }) =>
        heard(verb.source).map((span) => ({ ...span, tells: false })),
      ),
    ]
      .map((ask) => ({ ...ask, before: folded.slice(0, ask.start) }))
      .sort((a, b) => a.start - b.start);
    /** Where the first thing asked of Hum starts. "raise" may still be the event. */
    const endFrom = (start: number) => {
      const after = asks.filter((a) => a.start >= start);
      const opened = after.find((a) => {
        const said = { start, end: a.start };
        return (
          OPENS.test(a.before) &&
          (a.tells ||
            (start === 0 && !/[,.;:!?]|then/u.test(a.before)) ||
            (verbs.some((v) => holds(said, v)) &&
              nouns.some((n) => holds(said, n))))
        );
      });
      const bare = after.filter(
        (a) => a.tells && !/\b(?:a|an|the) $/u.test(a.before),
      );
      const last =
        bare.findLast((a) => !a.before.endsWith(" and ")) ?? bare.at(-1);
      return (opened ?? last)?.start ?? folded.length;
    };
    const found: Span[] = [];
    let start: number | undefined = 0;
    while (start !== undefined) {
      const end = endFrom(start);
      if (end > start) found.push({ start, end });
      start = heard(STARTS).find((s) => s.start >= end)?.start;
    }
    const about = heard(ABOUT)[0];
    return found.length === 0 && about
      ? [{ start: about.start, end: folded.length }]
      : found;
  };
  const events = eventParts();
  const inEvent = (span: Span) => events.some((e) => meets(e, span));

  /** Where the quote asks Hum for an action the draft only reports, by its verb. */
  const reportedIn = (kind: Exclude<ActionKind, "notify">, said: string) =>
    spansOf(said, request).flatMap((quote) => {
      const verb = heardIn(REPORTED[kind].verb.source, [quote])[0];
      const before = folded.slice(0, verb?.start);
      const asks =
        verb &&
        events.length > 0 &&
        !inEvent(quote) &&
        (OPENS.test(before) || before.endsWith(" and ")) &&
        !SCOPE.test(
          folded
            .slice(quote.start, verb.start)
            .replace(/^(?:(?:and|then) )+/u, ""),
        );
      return asks ? [{ quote, verb }] : [];
    });
  /**
   * The webhook in "call Line board" can share its name with the account it
   * runs as, which can raise work. Right after the verb it is the webhook.
   * A name that is also someone to tell, or any other record, stays open.
   */
  const webhookNames = new Set(choices.webhook.map((w) => fold(plain(w.name))));
  const called = answer.actions
    .flatMap(({ kind, said }) =>
      kind === "call_webhook" ? reportedIn(kind, said) : [],
    )
    .flatMap(({ quote, verb }) =>
      mentions.filter(
        (m) =>
          holds(quote, m) &&
          /^ (?:the )?(?:webhook )?["']?$/u.test(
            folded.slice(verb.end, m.start),
          ) &&
          webhookNames.has(folded.slice(m.start, m.end)) &&
          m.records.every((r) => r.kind === "raised_by"),
      ),
    );

  const claims = new Map<string, Span>();
  /** The one place a part answers for. Another place of the same words stays open. */
  const claim = (part: string, places: readonly Span[]): Span | null => {
    if (claims.has(part)) return null;
    const free = places.find(
      (p) => ![...claims.values()].some((c) => meets(c, p)),
    );
    if (free) claims.set(part, free);
    return free ?? null;
  };

  /** Whether the quote says this value and no other of its kind. */
  const says = (kind: ValueKind, value: unknown, said: string): boolean => {
    const quotes = spansOf(said, request);
    const found = meanings(kind).filter(([meant, words]) => {
      let spans = heardIn(words, quotes);
      if (kind === "role") {
        spans = spans.filter((s) => !inEvent(s));
        const place = claim(`role:${meant}`, spans);
        if (place) used.push(place);
      } else used.push(...spans);
      return spans.length > 0;
    });
    if (kind === "work_type") used.push(...heardIn(WORK_ORDER, quotes));
    // A crew called "Planners" could be meant as well as the role.
    const named =
      kind !== "work_type" &&
      found.some(([, words]) =>
        heardIn(words, quotes).some((s) => mentions.some((m) => holds(m, s))),
      );
    return !named && found.length === 1 && found[0]?.[0] === value;
  };

  /** Words of the quote that could be a name: not one Hum knows as something else. */
  const coverUnknown = (
    quote: Span,
    from: number,
    known: readonly string[],
    allowed: readonly RuleRefKind[],
  ) => {
    const spans = known.flatMap((words) => heard(words));
    const named = mentions.filter(
      (m) =>
        !holds(m, quote) && !m.records.some((r) => allowed.includes(r.kind)),
    );
    const text = folded.slice(from, quote.end);
    const stop = /[,.;:!?]/u.exec(text)?.index ?? text.length;
    const scope = SCOPE.exec(text)?.index ?? text.length;
    for (const { 0: word, index } of text
      .slice(0, Math.min(stop, scope))
      .matchAll(TOKENS)) {
      const span = { start: from + index, end: from + index + word.length };
      if (
        !TURNS.test(word) &&
        ![...spans, ...named].some((s) => meets(s, span))
      )
        used.push(span);
    }
  };
  const valueWords = () =>
    VALUE_KINDS.flatMap((kind) => meanings(kind).map(([, words]) => words));

  /** Whether the words could be someone to tell. */
  const tellable = (span: Span) =>
    mentions.some(
      (m) =>
        meets(m, span) &&
        m.records.some((r) => r.kind === "crew" || r.kind === "person"),
    ) ||
    meanings("role").some(([, words]) =>
      heard(words).some((s) => meets(s, span)),
    );

  /** The one record of `kind` the quote names. The quote answers for that name alone. */
  const recordIn = (
    field: "conditions" | "actions",
    kind: RuleRefKind,
    said: string,
  ): string | null => {
    const quotes = spansOf(said, request);
    const named = mentions.filter(
      (m) =>
        quotes.some((q) => holds(q, m)) &&
        m.records.some((r) => r.kind === kind),
    );
    const own = named.filter((n) =>
      field === "actions"
        ? !inEvent(n)
        : inEvent(n) || !(tellable(n) || called.includes(n)),
    );
    if (named.length > 0 && own.length === 0) {
      leave(field, kind, said, "unconfirmed");
      return null;
    }
    for (const { start, end } of own) {
      const name = folded.slice(start, end);
      const place = claim(
        `${field} ${kind} ${name}`,
        own.filter((n) => folded.slice(n.start, n.end) === name),
      );
      if (!place) continue;
      used.push(place);
      if (kind === "raised_by" && folded.slice(0, place.start).endsWith(" by "))
        used.push({ start: place.start - 3, end: place.start - 1 });
    }
    const ids = new Set(
      own.flatMap((m) =>
        m.records.filter((r) => r.kind === kind).map((r) => r.choice.id),
      ),
    );
    const [id] = ids;
    if (ids.size === 1 && id) return id;
    if (ids.size === 0) {
      const quote = claim(
        `${field} ${kind} ${fold(plain(said))}`,
        quotes.filter((q) => inEvent(q) === (field === "conditions")),
      );
      if (quote) {
        const first = [
          ...folded.slice(quote.start, quote.end).matchAll(TOKENS),
        ].find(([word]) => !JOINERS.test(word));
        if (first)
          coverUnknown(
            quote,
            quote.start + first.index,
            [
              ...valueWords(),
              TITLE,
              statuses(),
              ...NOUNS.map(([, words]) => words),
              CREATED,
              CHANGED,
            ],
            [],
          );
      }
    }
    leave(field, kind, said, ids.size === 0 ? "not_found" : "ambiguous");
    return null;
  };

  /** The words up to the nearest comma, "when" or "then" on either side. */
  const clauseOf = (cue: Span): Span => {
    const ends = [...folded.matchAll(CLAUSE_ENDS)].filter(
      ({ index }) => !mentions.some((m) => m.start <= index && index < m.end),
    );
    const before = ends.findLast(({ index }) => index < cue.start);
    return {
      start: before ? before.index + before[0].length : 0,
      end: ends.find(({ index }) => index >= cue.end)?.index ?? folded.length,
    };
  };

  /** What a stretch is about: its last noun before any "on", "in" or "with" outside `verb`. */
  const headOf = (start: number, end: number, verb: readonly Span[]) => {
    const stop = standing(SCOPE.source, folded).find(
      (s) =>
        s.start >= start &&
        s.end <= end &&
        !verb.some((v) => holds(v, s)) &&
        !mentions.some((m) => holds(m, s)),
    );
    const within = nouns.filter((n) =>
      holds({ start, end: stop?.start ?? end }, n),
    );
    const last = Math.max(...within.map((n) => n.end));
    return within.filter((n) => n.end === last);
  };

  /** Where the event's own words stand in the clause, with the record they are about. */
  const ownWords = (event: RuleEventKind, clause: Span) => {
    const noun = NOTIFICATION_EVENTS[event].record;
    const { says: more, whole } = EVENT_WORDS[event] ?? {};
    const label = escaped(ruleEventLabel(event));
    const phrases = [
      ...(whole ? heard(whole) : []).map((span) => ({ span, needs: false })),
      ...heard(more ? `${more}|${label}` : label).map((span) => ({
        span,
        // A label can name its record itself: "PM work order created".
        needs: !nouns.some((n) => n.noun === noun && holds(span, n)),
      })),
    ];
    for (const { span, needs } of phrases) {
      if (!holds(clause, span) || !inEvent(span)) continue;
      // "moves from on hold" is the opposite.
      if (/\bfrom $/u.test(folded.slice(0, span.start))) continue;
      if (!needs) return { span, about: [] };
      const before = headOf(clause.start, span.start, [span]);
      const after = nouns.find((n) => n.start >= span.end && holds(clause, n));
      const about = before.length > 0 ? before : after ? [after] : [];
      if (about.length > 0 && about.every((n) => n.noun === noun))
        return { span, about };
    }
    return null;
  };

  /** Whether the quote and its clause say an event that has words of its own, and no other. */
  const saysOwnEvent = (event: RuleEventKind, quotes: readonly Span[]) => {
    for (const quote of quotes) {
      const clause = clauseOf(quote);
      const own = ownWords(event, clause);
      if (!own || !meets(own.span, quote)) continue;
      const { span, about } = own;
      const others = RULE_EVENTS.some((other) => {
        if (other === event || isPlain(other)) return false;
        const said = ownWords(other, clause);
        return said !== null && !holds(span, said.span);
      });
      const inClause = heard(STATUS).filter((s) => holds(clause, s));
      // "its status changes to on hold" is one move; any other verb is another event.
      const spare = verbs.filter((v) => holds(clause, v) && !meets(v, span));
      const moves = spare.filter(
        (v) =>
          inClause.some((s) => holds(s, v)) ||
          (inClause.length > 0 && v.verb === "changed"),
      );
      if (others || spare.length > moves.length) return false;
      used.push(
        span,
        ...moves,
        ...about.filter((n) => n.generic),
        ...heard(`${SOMEONE}|${MOVES}`).filter(
          (s) => holds(clause, s) && s.start <= span.start,
        ),
      );
      return true;
    }
    return false;
  };

  /** Whether the quote and the clause it stands in say this event and no other. */
  const saysEvent = (event: RuleEventKind, said: string): boolean => {
    const quotes = spansOf(said, request);
    if (!isPlain(event)) return saysOwnEvent(event, quotes);
    const cue = verbs.find((v) => quotes.some((q) => meets(q, v)));
    if (!cue) return false;
    const clause = clauseOf(cue);
    const here = verbs.filter((v) => holds(clause, v));
    const kinds = new Set(here.map((v) => v.verb));
    // A status changes: one move, not a change of the record.
    if (heard(STATUS).some((s) => holds(clause, s))) kinds.delete("changed");
    if (kinds.size !== 1) return false;
    const [verb] = kinds;
    // "put on hold" has an event of its own, so it isn't any move of the status.
    const narrower = RULE_EVENTS.some((other) => {
      const own = isPlain(other) ? null : ownWords(other, clause);
      return (
        own && !(verb === "created" && here.some((v) => meets(own.span, v)))
      );
    });
    if (narrower) return false;

    const lastStart = Math.max(...here.map((v) => v.start));
    const lastEnd = Math.max(...here.map((v) => v.end));
    const subject = headOf(clause.start, lastStart, here);
    const about =
      subject.length > 0 ? subject : headOf(lastEnd, clause.end, here);
    const agrees =
      new Set(about.map((n) => n.noun)).size === 1 &&
      `${about[0]?.noun}_${verb}` === event;

    used.push(...about.filter((n) => n.generic));
    const isLabel = (v: Span) =>
      standing(status, folded).some((s) => holds(s, v));
    used.push(...here.filter((v) => agrees || !isLabel(v)));
    if (agrees) {
      const spare = verb === "status_moved" ? `${SOMEONE}|${MOVES}` : SOMEONE;
      used.push(
        ...heard(spare).filter((s) => holds(clause, s) && s.start <= lastStart),
      );
    }
    return agrees;
  };

  let event: RuleDraftFields["event"] = null;
  if (answer.event) {
    const { value, said } = answer.event;
    const read = readRuleTrigger({ event: value, conditions: [] });
    if ("field" in read) return null;
    if (saysEvent(read.trigger.event, said)) {
      event = read.trigger.event;
      if (event === "work_order_status_moved" && heard(statuses()).length > 0)
        leave("event", null, said, "any_status");
    } else leave("event", null, said, "unconfirmed");
  } else leave("event", null, null, "missing");

  /** Whether the quote says these are words in the title. */
  const saysTitle = (value: string, said: string): boolean => {
    const quotes = spansOf(said, request);
    const titles = spansOf(value, request).filter((w) =>
      quotes.some((q) => holds(q, w)),
    );
    const cues = heardIn(TITLE, quotes).filter(
      (s) => !titles.some((w) => meets(w, s)),
    );
    const exact = titles.every(
      ({ start, end }) =>
        /["']$/u.test(request.slice(0, start)) &&
        /^["']/u.test(request.slice(end)),
    );
    // Outside quotation marks, a place or a record's name may not be the title's.
    const open =
      !exact &&
      titles.some(
        (w) =>
          SCOPE.test(folded.slice(w.start, w.end)) ||
          mentions.some((m) => meets(m, w)),
      );
    if (
      titles.length === 0 ||
      open ||
      !cues.some((s) => folded.startsWith("title", s.start))
    )
      return false;
    used.push(...cues);
    for (const { start, end } of titles)
      for (const { 0: word, index } of folded
        .slice(start, end)
        .matchAll(TOKENS))
        if (exact || !TURNS.test(word))
          used.push({
            start: start + index,
            end: start + index + word.length,
          });
    return true;
  };

  const conditions: { said: string; condition: RuleCondition }[] = [];
  for (const { kind, value, said } of answer.conditions) {
    const fitting = Object.entries(ruleEventConditions).filter(([, kinds]) =>
      (kinds as readonly string[]).includes(kind),
    );
    const known = fitting[0];
    if (!known) return null;
    const ref = NAMED.find((k) => k === kind);
    if (ref && value !== undefined) return null;
    // A limit past a meter's reading is never drafted, whatever the answer says it is.
    if (kind === "reading") {
      leave("conditions", kind, said, "unconfirmed");
      continue;
    }
    const held = ref ? recordIn("conditions", ref, said) : value;
    if (held === null) continue;
    const read = readRuleTrigger({
      event: known[0],
      conditions: [{ kind, value: held }],
    });
    const condition = "trigger" in read ? read.trigger.conditions[0] : null;
    if (!condition) return null;
    const valued = VALUE_KINDS.find((k) => k === condition.kind);
    if (
      (valued && !says(valued, condition.value, said)) ||
      (condition.kind === "title_words" && !saysTitle(condition.value, said))
    )
      leave("conditions", condition.kind, said, "unconfirmed");
    else if (event && !fitting.some(([name]) => name === event))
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
    if (how !== "draft" && kind !== "notify") {
      const { names } = REPORTED[kind];
      for (const { quote, verb } of reportedIn(kind, said)) {
        used.push(
          verb,
          ...mentions.filter(
            (m) =>
              holds(quote, m) &&
              (called.includes(m) ||
                m.records.some((r) => names.includes(r.kind))),
          ),
        );
        coverUnknown(
          quote,
          verb.end,
          kind === "raise_work_order" ? [] : valueWords(),
          names,
        );
      }
      leave("actions", kind, said, how);
      continue;
    }
    used.push(
      ...heardIn(NOTIFY, spansOf(said, request)).filter((s) => !inEvent(s)),
    );
    const notify = {
      kind,
      people: [] as string[],
      roles: [] as Role[],
      crews: [] as string[],
    };
    for (const recipient of recipients) {
      if (recipient.kind === "role") {
        const role = ruleRecipientRoles.find((r) => r === recipient.value);
        if (!role) return null;
        if (says("role", role, recipient.said)) notify.roles.push(role);
        else leave("actions", "role", recipient.said, "unconfirmed");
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
    unsettled: [...unsettled.values()],
  };
}

/** Who or what a rule tells, by kind of recipient. */
const recipientsOf = (actions: readonly RuleAction[]) => {
  const told = actions.filter((a) => a.kind === "notify");
  return {
    person: told.flatMap((a) => a.people),
    crew: told.flatMap((a) => a.crews),
    role: told.flatMap((a): string[] => a.roles),
  };
};

/**
 * What the draft left open that the confirmed rule still doesn't supply. Only
 * a new part of the same kind settles one, and one part settles one item.
 * Leftover words and a move to one status are never settled by an edit. An
 * action a person adds by hand holds nothing.
 */
export function openInRule(
  drafted: RuleDraftFields,
  unsettled: readonly RuleDraftUnsettled[],
  rule: AutomationRuleInput,
): RuleDraftUnsettled[] {
  const had = recipientsOf(drafted.actions);
  const has = recipientsOf(rule.actions);
  const added = (kind: keyof typeof has) =>
    new Set(has[kind].filter((id) => !had[kind].includes(id))).size;
  const supplied = ({ field, kind }: RuleDraftUnsettled): number => {
    if (field === "conditions")
      return new Set(
        rule.conditions
          .filter(
            (c) =>
              c.kind === kind &&
              !drafted.conditions.some(
                (d) => d.kind === c.kind && d.value === c.value,
              ),
          )
          .map((c) => c.value),
      ).size;
    if (kind === "person" || kind === "crew" || kind === "role")
      return added(kind);
    // With no action in the words, any the person adds will do.
    if (kind === null && rule.actions.some((a) => a.kind !== "notify"))
      return 1;
    // What names no recipient takes one the named kinds don't need.
    const named = unsettled.filter(
      (u) =>
        u.field === "actions" && /^(?:person|crew|role)$/.test(String(u.kind)),
    ).length;
    return added("person") + added("crew") + added("role") - named;
  };
  return unsettled.filter((item) => {
    const { field, kind, reason } = item;
    if (reason === "not_available" || reason === "by_hand") return false;
    if (reason === "not_used" || reason === "any_status") return true;
    if (field === "name" || field === "event") return !rule[field];
    const alike = unsettled.filter((u) => u.field === field && u.kind === kind);
    const clashing = alike.filter((u) => u.reason === "more_than_one").length;
    return supplied(item) < alike.length - Math.max(0, clashing - 1);
  });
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

/** The stretches of the request the draft doesn't answer for, beyond joining words. */
function unusedIn(request: string, used: readonly Span[]): string[] {
  const stretches: string[] = [];
  let from: number | null = null;
  let to = 0;
  for (const { 0: word, index } of request.matchAll(TOKENS)) {
    const span = { start: index, end: index + word.length };
    if (used.some((u) => holds(u, span))) {
      if (from !== null) stretches.push(request.slice(from, to));
      from = null;
    } else if (!JOINERS.test(fold(word))) {
      from ??= span.start;
      to = span.end;
    }
  }
  if (from !== null) stretches.push(request.slice(from, to));
  return stretches;
}
