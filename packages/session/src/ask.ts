import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  type BacklogOrder,
  type BacklogPlace,
  backlogCopy,
  backlogPriorityText,
  parseBacklogOrder,
} from "./backlog.ts";
import { readPriorityWords } from "./backlog-change.ts";
import {
  type BacklogDrilldown,
  type BacklogFilterField,
  type BacklogFilters,
  type BacklogView,
  backlogFilterFields,
  backlogReport,
  backlogReportCopy,
  isBacklogFiltered,
  openingBacklogView,
} from "./backlog-report.ts";
import { parseBacklogFilters } from "./backlog-view.ts";
import { labourTotal } from "./labour-estimate.ts";
import { bool, isObject, SessionViewError, str } from "./parse.ts";
import type { ReportResult } from "./report-builder.ts";
import type { ReportPick } from "./report-connections.ts";
import { sitePhotoTime } from "./sites.ts";
import { creditedWords, type TitleBy, titleByOf } from "./words-by.ts";
import { isPriority, type Priority } from "./work-order-priority.ts";
import { titleProblem } from "./work-orders.ts";

export const askFilterSources = [
  "home",
  "reports",
  "backlog",
  "first_week",
] as const;
export type AskFilterSource = (typeof askFilterSources)[number];

/** The times a source shows. Hum reads both again for whoever asks. */
export interface AskDates {
  /** The date the source compares with, or null. */
  from: string | null;
  /** The time to answer as of. Left out, answers are as of now. */
  to?: string;
}

/** What a conversation is about, from where it started. It never changes in place. */
export type AskScope =
  | ({
      source: Exclude<AskFilterSource, "backlog">;
      filters: BacklogFilters;
    } & AskDates)
  | ({
      source: "backlog";
      filters: BacklogFilters;
      listed?: BacklogDrilldown;
    } & AskDates)
  | { source: "asset"; id: string }
  | { source: "work_order"; id: string };

/** A bar the report closed after a refresh no longer narrows the page. */
export function askBacklogView(
  view: BacklogView,
  orders: readonly BacklogOrder[],
): BacklogView {
  if (view.listed === null || view.listed === "missing") return view;
  return {
    ...view,
    listed: backlogReport(orders, view).open?.priority ?? null,
  };
}

/** Only the report parameters that determine which jobs are listed. */
export function askBacklogScope(
  {
    filters,
    listed,
    presentation,
  }: Pick<BacklogView, "filters" | "listed" | "presentation">,
  dates: AskDates,
): Extract<AskScope, { source: "backlog" }> {
  return {
    source: "backlog",
    filters,
    ...dates,
    ...(listed !== null && (listed === "missing" || presentation === "bars")
      ? { listed }
      : {}),
  };
}

export const askHasFilters = (scope: AskScope): boolean =>
  ("filters" in scope && isBacklogFiltered(scope.filters)) ||
  (scope.source === "backlog" && scope.listed !== undefined);

export const askDrilldownText = (listed: BacklogDrilldown): string =>
  listed === "missing"
    ? backlogCopy.missingOrders
    : backlogPriorityText(listed);

export interface AskRequest {
  scope: AskScope;
  /** The stamp of the first reply, so any later change of access shows. */
  access: string | null;
  /** The whole thread, oldest first: every answer is worked out again. */
  questions: string[];
}

export interface AskDraft {
  source: { id: string; code: string; title: string } & TitleBy;
  title: string;
  asset_id: string | null;
  location_id: string | null;
}

export const firstWeekQuestions = perLanguage(() => ({
  pms_off: t("session.ask.whichPms"),
  no_pm: t("session.ask.whichAssets"),
}));

/** Asks what a list's conversation covers, or takes its filters off. */
export const askSelectionQuestions = perLanguage(() => ({
  inspect: t("session.ask.question.selection"),
  clear: t("session.ask.question.clear"),
}));

export type FirstWeekQuestion = keyof typeof firstWeekQuestions;

export interface AskEvidence extends BacklogPlace {
  critical: boolean;
}

/** What a list's conversation covers, apart from the jobs that match. */
export interface AskSelection {
  /** The filters on, by name as they are now. */
  filters: { field: BacklogFilterField; name: string }[];
  /** The Backlog list when narrowed by a bar or missing estimates. */
  listed?: BacklogDrilldown;
  /** Every job in Backlog then, so the rest are what the filters leave out. */
  total: number;
  /** Whether it is held to the scope's own time rather than read as of now. */
  dated: boolean;
  /** Whether the person asked to clear the filters. */
  cleared: boolean;
}

export type AskAnswer =
  | { kind: FirstWeekQuestion; records: AskEvidence[] }
  | {
      kind: "jobs";
      levels: Priority[] | null;
      orders: BacklogOrder[];
      /** Null `count`: the records then are incomplete, which isn't zero. */
      before: { as_of: string; count: number | null } | null;
      /**
       * Only when asked about the selection. An app that predates it still
       * reads the count and the jobs.
       */
      selection?: AskSelection;
    }
  | { kind: "draft"; draft: AskDraft }
  | { kind: "unsupported" | "not_allowed" | "unavailable" };

export type AskReply =
  | {
      state: "ready";
      access: string;
      /** The scope's records by name, read now. */
      names: string[];
      as_of: string;
      answers: AskAnswer[];
    }
  | { state: "changed" | "ai_off" };

/** A reply, or why there is none. `unverified` proves nothing about access. */
export type AskOutcome =
  | AskReply
  | { state: "no_access" }
  | { state: "unverified" }
  | { state: "signed_out"; error: "signed_out" | "session_ended" };

export type AskRefusal = Exclude<AskOutcome, { state: "ready" }>;

/**
 * Reads again what a conversation was started from, such as a chart in a
 * shared report: its names as they are now, or why the person can't open it.
 */
export type AskSource = () => Promise<
  { state: "open"; names: string[] } | AskRefusal
>;

export type AskQuestion =
  | { kind: FirstWeekQuestion }
  | {
      kind: "jobs";
      /** `asset` when a work order's conversation asks about its asset. */
      subject: "scope" | "asset";
      levels: Priority[] | null;
    }
  | { kind: "selection"; clear: boolean }
  | { kind: "draft"; title: string };

export const MAX_ASK_QUESTIONS = 10;
export const MAX_ASK_QUESTION_LENGTH = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DRAFT = /^draft (?:a )?follow[- ]?up(?: work order| job)?\s*:(.*)$/is;
const SUBJECT = /\bthis (asset|location|site|job|work order)\b/gi;
const NAMES_JOBS = /\b(?:backlog|jobs?|orders?)\b/i;

// i18n-ignore: words matched in what a person types, never shown
const SCOPE_WORDS = new Set([
  "about",
  "at",
  "concern",
  "concerns",
  "for",
  "here",
  "on",
]);

// i18n-ignore: words matched in what a person types, never shown
const ABOUT_SELECTION =
  /\b(?:selected|selection|filters?|excluded|exclusions?|left out|dates?)\b/;
// i18n-ignore: words matched in what a person types, never shown
const SELECTION_WORDS =
  /^(?:selected|selection|filters?|excluded|exclusions?|left|out|dates?|what|whats|which|why|how|is|are|does|do|the|this|these|it|my|me|i|have|current|currently|active|conversation|backlog|jobs?|work|orders?|cover|covers|covered|show|tell|list|about|from|for|in|on|and|by|of|now|here|please)$/;
// i18n-ignore: words matched in what a person types, never shown
const CLEAR_SELECTION =
  /^(?:please )?(?:clear|remove|reset) (?:all )?(?:(?:the|my|these|this) )?(?:current )?(?:filters?|selection)(?: please)?$/;

/** A question about what the conversation covers, or null at any word that asks for more. */
function readSelectionQuestion(asked: string): AskQuestion | null {
  const given = asked.toLowerCase();
  const { inspect, clear } = askSelectionQuestions;
  if (given === inspect.toLowerCase())
    return { kind: "selection", clear: false };
  if (given === clear.toLowerCase()) return { kind: "selection", clear: true };
  const plain = given
    .replace(/[’']/g, "")
    .replace(/[,\s]+/g, " ")
    .replace(/[ .?!]+$/, "");
  if (CLEAR_SELECTION.test(plain)) return { kind: "selection", clear: true };
  return ABOUT_SELECTION.test(plain) &&
    plain.split(" ").every((word) => SELECTION_WORDS.test(word))
    ? { kind: "selection", clear: false }
    : null;
}

/** The same dates with no filters on, when `question` clears any; else null. */
export function askClearedScope(
  scope: AskScope,
  question: string,
): AskScope | null {
  const asked = readAskQuestion(question, scope);
  if (
    !("filters" in scope) ||
    asked?.kind !== "selection" ||
    !asked.clear ||
    !askHasFilters(scope)
  )
    return null;
  const { source, from, to } = scope;
  return {
    source,
    filters: openingBacklogView.filters,
    from,
    ...(to === undefined ? {} : { to }),
  };
}

function subjectOf(scope: AskScope, named: string): "scope" | "asset" | null {
  if (scope.source === "work_order")
    return named === "asset"
      ? "asset"
      : named === "job" || named === "work order"
        ? "scope"
        : null;
  if (scope.source === "asset") return named === "asset" ? "scope" : null;
  const { filters } = scope;
  const matches =
    named === "site"
      ? Object.values(filters).every((chosen) => chosen === null)
      : (named === "asset" && filters.asset !== null) ||
        (named === "location" && filters.location !== null);
  return matches ? "scope" : null;
}

/** What a typed question asks of its scope, or null rather than a guess. */
export function readAskQuestion(
  question: string,
  scope: AskScope,
): AskQuestion | null {
  const asked = question.trim();
  if (asked.length > MAX_ASK_QUESTION_LENGTH) return null;
  if (scope.source === "first_week") {
    for (const kind of ["pms_off", "no_pm"] as const)
      if (
        asked === kind ||
        asked.toLowerCase() === firstWeekQuestions[kind].toLowerCase()
      )
        return { kind };
  }
  if ("filters" in scope && scope.source !== "first_week") {
    const selection = readSelectionQuestion(asked);
    if (selection) return selection;
  }
  const drafted = DRAFT.exec(asked)?.[1];
  if (drafted !== undefined) {
    const title = drafted.trim().replace(/\s+/g, " ");
    return scope.source === "work_order" && titleProblem(title) === null
      ? { kind: "draft", title }
      : null;
  }
  const named = [...asked.matchAll(SUBJECT)].map((match) =>
    (match[1] ?? "").toLowerCase(),
  );
  if (named.length > 1) return null;
  const [name] = named;
  const subject = name === undefined ? "scope" : subjectOf(scope, name);
  const levels = readPriorityWords(asked.replace(SUBJECT, " "), SCOPE_WORDS);
  if (subject === null || levels === null) return null;
  if (levels.length === 0 && named.length === 0 && !NAMES_JOBS.test(asked))
    return null;
  return {
    kind: "jobs",
    subject,
    levels: levels.length > 0 ? levels : null,
  };
}

function textOrNull(value: unknown, path: string): string | null {
  return value === null ? null : str(value, path);
}

function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value;
}

function time(value: unknown, path: string): string {
  const at = str(value, path);
  if (Number.isNaN(Date.parse(at)))
    throw new SessionViewError(`${path} is not a time`);
  return at;
}

function parseDrilldown(value: unknown): BacklogDrilldown {
  if (value === "missing" || isPriority(value)) return value;
  throw new SessionViewError("listed is not a Backlog drilldown");
}

function parseScope(value: unknown): AskScope {
  if (!isObject(value)) throw new SessionViewError("scope is not a scope");
  const { source } = value;
  if ("listed" in value && source !== "backlog")
    throw new SessionViewError("only Backlog has a drilldown");
  if (source === "asset" || source === "work_order") {
    const id = str(value.id, "scope.id");
    if (!UUID.test(id)) throw new SessionViewError("scope.id is not an id");
    return { source, id: id.toLowerCase() };
  }
  const known = askFilterSources.find((each) => each === source);
  if (!known) throw new SessionViewError("scope.source is not a source");
  const parameters = {
    filters: parseBacklogFilters(value.filters),
    from: textOrNull(value.from, "scope.from"),
    ...(value.to === undefined ? {} : { to: time(value.to, "scope.to") }),
  };
  return known === "backlog" && "listed" in value
    ? { source: known, ...parameters, listed: parseDrilldown(value.listed) }
    : { source: known, ...parameters };
}

/** The times behind a dated Backlog chart's figures; any other is asked about now. */
export function askDatesOf(result: ReportResult): AskDates {
  if (result.source !== "backlog" || result.period?.dates.state !== "dated")
    return { from: null };
  const { previous } = result.period;
  return {
    from: previous?.source === "backlog" ? previous.backlog.as_of : null,
    to: result.backlog.as_of,
  };
}

/**
 * A chart's chosen group as the Backlog filter that means the same, if any.
 * One the chart already filters another way has none: it would replace `held`.
 */
export function askGroupFilter(
  { field, key }: ReportPick,
  held: {
    readonly asset?: string | null | undefined;
    readonly priority?: string | null | undefined;
  },
): { asset: string } | { priority: string } | null {
  if (key === null || (field !== "asset" && field !== "priority")) return null;
  if ((held[field] ?? key) !== key) return null;
  return field === "asset" ? { asset: key } : { priority: key };
}

/** Whether a reply is as of the scope's own time. A server that predates `to` answers as of now. */
export const askAnswersScope = (scope: AskScope, as_of: string): boolean =>
  !("filters" in scope) ||
  scope.to === undefined ||
  Date.parse(scope.to) === Date.parse(as_of);

export function parseAskRequest(body: unknown): AskRequest {
  if (!isObject(body)) throw new SessionViewError("ask is not a request");
  const questions = list(body.questions, "questions").map((question) =>
    str(question, "question"),
  );
  if (
    questions.length > MAX_ASK_QUESTIONS ||
    questions.some((question) => question.length > MAX_ASK_QUESTION_LENGTH)
  )
    throw new SessionViewError("questions are too long");
  return {
    scope: parseScope(body.scope),
    access: textOrNull(body.access, "access"),
    questions,
  };
}

function parseLevels(value: unknown): Priority[] | null {
  if (value === null) return null;
  const levels = list(value, "levels");
  if (levels.length === 0 || !levels.every(isPriority))
    throw new SessionViewError("levels is not priorities");
  return levels;
}

function parseBefore(value: unknown): { as_of: string; count: number | null } {
  if (!isObject(value)) throw new SessionViewError("before is not a count");
  const { count } = value;
  if (count !== null && (typeof count !== "number" || !Number.isInteger(count)))
    throw new SessionViewError("before.count is not a count");
  return { as_of: time(value.as_of, "before.as_of"), count };
}

function parseSelection(value: unknown, matching: number): AskSelection {
  if (!isObject(value)) throw new SessionViewError("selection is not one");
  const { total } = value;
  if (typeof total !== "number" || !Number.isInteger(total) || total < matching)
    throw new SessionViewError("selection.total is not a count");
  return {
    filters: list(value.filters, "selection.filters").map((each) => {
      const field =
        isObject(each) && backlogFilterFields.find((one) => one === each.field);
      if (!isObject(each) || !field)
        throw new SessionViewError("selection.filters is not filters");
      return { field, name: str(each.name, "selection.filters.name") };
    }),
    ...("listed" in value ? { listed: parseDrilldown(value.listed) } : {}),
    total,
    dated: bool(value.dated, "selection.dated"),
    cleared: bool(value.cleared, "selection.cleared"),
  };
}

function parseDraft(value: unknown): AskDraft {
  if (!isObject(value) || !isObject(value.source))
    throw new SessionViewError("draft is not a draft");
  const { source } = value;
  return {
    source: {
      id: str(source.id, "draft.source.id"),
      code: str(source.code, "draft.source.code"),
      title: str(source.title, "draft.source.title"),
      ...titleByOf(source),
    },
    title: str(value.title, "draft.title"),
    asset_id: textOrNull(value.asset_id, "draft.asset_id"),
    location_id: textOrNull(value.location_id, "draft.location_id"),
  };
}

function parseAnswer(value: unknown): AskAnswer {
  if (!isObject(value)) throw new SessionViewError("answer is not an answer");
  const { kind } = value;
  if (
    kind === "unsupported" ||
    kind === "not_allowed" ||
    kind === "unavailable"
  )
    return { kind };
  if (kind === "draft") return { kind, draft: parseDraft(value.draft) };
  if (kind === "pms_off" || kind === "no_pm") {
    const records = list(value.records, "records").map((row) => {
      if (!isObject(row)) throw new SessionViewError("invalid evidence");
      const id = str(row.id, "id");
      if (!UUID.test(id)) throw new SessionViewError("invalid evidence id");
      return {
        id,
        code: textOrNull(row.code, "code"),
        name: str(row.name, "name"),
        critical: bool(row.critical, "critical"),
      };
    });
    return { kind, records };
  }
  if (kind !== "jobs") throw new SessionViewError("answer has no kind");
  const orders = list(value.orders, "orders").map(parseBacklogOrder);
  return {
    kind,
    levels: parseLevels(value.levels),
    orders,
    before: value.before === null ? null : parseBefore(value.before),
    ...(value.selection !== undefined && {
      selection: parseSelection(value.selection, orders.length),
    }),
  };
}

export function parseAskReply(body: unknown): AskReply {
  if (!isObject(body)) throw new SessionViewError("ask is not a reply");
  const { state } = body;
  if (state === "changed" || state === "ai_off") return { state };
  if (state !== "ready") throw new SessionViewError("ask has no state");
  return {
    state,
    access: str(body.access, "access"),
    names: list(body.names, "names").map((name) => str(name, "name")),
    as_of: time(body.as_of, "as_of"),
    answers: list(body.answers, "answers").map(parseAnswer),
  };
}

/** What a refused or failed call says about the conversation, on every client. */
export function askFailure(error: string): AskRefusal {
  if (error === "signed_out" || error === "session_ended")
    return { state: "signed_out", error };
  return {
    state:
      error === "not_found" || error === "role_refused"
        ? "no_access"
        : "unverified",
  };
}

const askSources: Record<AskFilterSource, string> = perLanguage(() => ({
  home: t("session.ask.source.home"),
  reports: t("session.ask.source.reports"),
  backlog: t("session.ask.source.backlog"),
  first_week: t("session.ask.source.firstWeek"),
}));

export const askCopy = perLanguage(() => ({
  draftHelp: t("session.ask.draftHelp"),
  unverified: t("session.ask.unverified"),
  ended: {
    changed: t("session.ask.ended.changed"),
    ai_off: t("session.ask.ended.ai_off"),
    no_access: t("session.ask.ended.no_access"),
    signed_out: t("session.ask.ended.signed_out"),
  },
}));

/** The conversation's label: `Line 3 · Backlog`, or the record it is about. */
export const askScopeText = (
  scope: AskScope,
  names: readonly string[],
): string =>
  [...names, ...("filters" in scope ? [askSources[scope.source]] : [])].join(
    " · ",
  );

export const askRecordText = ({
  code,
  name,
}: Pick<BacklogPlace, "code" | "name">): string =>
  [code, name].filter(Boolean).join(" · ");

type JobsAnswer = Extract<AskAnswer, { kind: "jobs" }>;

function jobsText(
  { orders, before }: JobsAnswer,
  as_of: string,
  timeZone: string,
): string {
  const found = t("session.ask.jobs", {
    count: orders.length,
    at: sitePhotoTime(as_of, timeZone),
  });
  if (before === null) return found;
  const at = sitePhotoTime(before.as_of, timeZone);
  const { count } = before;
  return [
    found,
    count === null
      ? t("session.ask.noHistory", { at })
      : t("session.ask.before", { count, at }),
  ].join(" ");
}

/** One line each: the filters, the dates and count, estimates, then what is left out and why. */
function selectionText(
  { filters, listed, total, dated, cleared }: AskSelection,
  orders: readonly BacklogOrder[],
  counted: string,
): string {
  const { missing } = labourTotal(orders);
  const names = filters.map(({ field, name }) =>
    t("session.ask.selection.filter", {
      field: backlogReportCopy.fields[field],
      name,
    }),
  );
  if (listed !== undefined) names.push(askDrilldownText(listed));
  const on =
    names.length > 0
      ? t("session.ask.selection.filters", { filters: names.join(", ") })
      : t("session.ask.selection.whole");
  return [
    cleared ? `${on} ${t("session.ask.selection.cleared")}` : on,
    `${counted} ${dated ? t("session.ask.selection.dated") : t("session.ask.selection.live")}`,
    orders.length === 0
      ? null
      : missing > 0
        ? t("session.ask.selection.missing", { count: missing })
        : t("session.ask.selection.estimated"),
    names.length > 0
      ? t("session.ask.selection.leftOut", { count: total - orders.length })
      : null,
    t("session.ask.selection.outside"),
  ]
    .filter((line) => line !== null)
    .join("\n");
}

export function askAnswerText(
  answer: AskAnswer,
  as_of: string,
  timeZone: string,
): string {
  switch (answer.kind) {
    case "no_pm":
      return t("session.ask.noPm", { count: answer.records.length });
    case "pms_off": {
      const count = answer.records.length;
      const off = t("session.ask.off", { count });
      return count
        ? [
            off,
            t("session.ask.onCritical", {
              count: answer.records.filter((row) => row.critical).length,
            }),
          ].join(" ")
        : off;
    }
    case "unsupported":
      return t("session.ask.unsupported");
    case "not_allowed":
      return t("session.ask.notAllowed");
    case "unavailable":
      return t("session.ask.unavailable");
    case "draft": {
      const { code, title, title_by } = answer.draft.source;
      return t("session.ask.draft", {
        source: askRecordText({ code, name: creditedWords(title, title_by) }),
      });
    }
    case "jobs": {
      const counted = jobsText(answer, as_of, timeZone);
      return answer.selection
        ? selectionText(answer.selection, answer.orders, counted)
        : counted;
    }
  }
}
