import {
  creditedWords,
  notificationEventLabel,
  reportScheduleText,
  type WordsBy,
} from "@hum/session";
import { clockText, dayLabel, siteDate } from "../audit-model.ts";
import {
  type DeliveryChannel,
  type DeliveryEntry,
  type DeliveryFilters,
  type DeliveryLogPage,
  type DeliveryOutcome,
  type DeliveryRecipient,
  type DeliveryRecord,
  type DeliveryRecordKind,
  type DeliveryRecordTarget,
  type DeliverySchedule,
  deliveryOutcomes,
  type EmailFailure,
  NO_DELIVERY_FILTERS,
} from "../delivery-log-api.ts";
import type { IconId } from "../shell-model.ts";
import { deliveryLogCopy as words } from "./copy.ts";

// Dates and times.

export { clockText };

export interface DeliveryDay<T = DeliveryEntry> {
  /** The site's calendar day, `YYYY-MM-DD`. */
  key: string;
  label: string;
  entries: T[];
}

/** Newest first under `Today · Tue 8 Dec` / `Mon 7 Dec`, in site time. */
export function deliveryDays<T extends { created_at: string }>(
  entries: readonly T[],
  timeZone: string,
  now: Date,
): DeliveryDay<T>[] {
  const today = siteDate(now, timeZone);
  const days: DeliveryDay<T>[] = [];
  for (const entry of entries) {
    const at = new Date(entry.created_at);
    const key = Number.isNaN(at.getTime())
      ? entry.created_at.slice(0, 10)
      : siteDate(at, timeZone);
    let day = days.at(-1);
    if (!day || day.key !== key) {
      const label = dayLabel(entry.created_at, timeZone);
      day = {
        key,
        label: key === today ? words.dayToday(label) : label,
        entries: [],
      };
      days.push(day);
    }
    day.entries.push(entry);
  }
  return days;
}

// A row.

export function channelText(channel: DeliveryChannel): string {
  return channel === "push" ? words.push() : words.email();
}

export function channelIcon(channel: DeliveryChannel): IconId {
  return channel === "push" ? "phone" : "at";
}

/** The rule 3 event label as in the #409 matrix, or the account email's name. */
export function eventText(entry: DeliveryEntry): string {
  const event = entry.event;
  if (event === null) return words.noEvent();
  if (event === "invite") return words.invite();
  if (event === "password_reset") return words.passwordReset();
  if (event === "report_schedule") return words.scheduledReport();
  if (event === "full_export") return words.fullExport();
  if (
    entry.channel === "email" &&
    entry.recipient.id === null &&
    (event === "request_decided" || event === "requester_message")
  )
    return words.requesterUpdate();
  return notificationEventLabel(event);
}

export interface RecipientView {
  name: string;
  /** Email rows only. */
  address: string | null;
  outside: boolean;
}

export function recipientView(entry: DeliveryEntry): RecipientView {
  if (entry.channel === "push")
    return { name: entry.recipient.name, address: null, outside: false };
  const { id, name, address } = entry.recipient;
  return id === null || name === null
    ? { name: words.outsideHum(), address: null, outside: true }
    : { name, address, outside: false };
}

const recordIcons: Record<DeliveryRecordKind, IconId> = {
  work_order: "doc",
  asset: "motor",
  document: "doc",
  equipment_flag: "flag",
  request: "status-requested",
};

export interface RecordView {
  icon: IconId;
  /** `Request`: a request has no code, so it leads with its kind, in words. */
  kind: string | null;
  /** In mono: a work order's or an asset's code. */
  code: string | null;
  title: string | null;
  /** The program the title's words are, when they are a program's (#1475). */
  by?: WordsBy;
  /** For the tooltip and the accessible name. */
  label: string;
  target: DeliveryRecordTarget | null;
}

/** Null shows `—` (account emails, or a record the Admin can't see). */
export function recordView(record: DeliveryRecord | null): RecordView | null {
  if (!record) return null;
  const kind = record.kind === "request" ? words.request() : null;
  const code = kind ? null : record.code;
  const label = [
    kind ?? code,
    record.title && creditedWords(record.title, record.title_by),
  ]
    .filter(Boolean)
    .join(" · ");
  if (label === "") return null;
  return {
    icon: recordIcons[record.kind],
    kind,
    code,
    title: record.title,
    ...(record.title_by && { by: record.title_by }),
    label,
    target: record.target,
  };
}

export function scheduleText(schedule: DeliverySchedule): string {
  return words.reportSchedule(
    schedule.report_name,
    reportScheduleText(schedule),
  );
}

/** The row's record, or the report and schedule that sent it. */
export function entryRecordView(
  entry: DeliveryEntry,
  schedules: readonly DeliverySchedule[],
): RecordView | null {
  if (entry.channel === "push" || entry.schedule_id === null)
    return recordView(entry.record);
  const schedule = schedules.find((s) => s.id === entry.schedule_id);
  if (!schedule) return null;
  const label = scheduleText(schedule);
  return {
    icon: "reports",
    kind: null,
    code: null,
    title: label,
    label,
    target: { kind: "report", id: schedule.report_id },
  };
}

// Outcomes.

/** A state is its icon and its word. Failed is amber: nothing on a record broke. */
export const outcomeIcon: Record<DeliveryOutcome, IconId> = {
  sent: "send",
  delivered: "check-circle",
  failed: "warning",
  not_sent: "ban",
};

export interface OutcomeView {
  outcome: DeliveryOutcome;
  word: string;
  /** After ` · `, in `--ink2`; it wraps in full and never truncates. */
  detail: string | null;
  /** Values inside `detail` shown in mono (the server code, `host:port`). */
  mono: string[];
  /** `Tried N times`, only after a retry. */
  tried: string | null;
  sealed: boolean;
}

/** The reason and its fix hint, word for word wherever a send failed. */
export function emailReason(failure: EmailFailure): {
  text: string;
  mono: string[];
} {
  const { code, server } = failure;
  const mail = words.mail;
  const pair = (reason: string, hint: string) => words.reasonHint(reason, hint);
  switch (failure.reason) {
    case "connect":
      return {
        text: pair(mail.connect(server), mail.connectHint()),
        mono: server ? [server] : [],
      };
    case "timeout":
      return { text: pair(mail.timeout(), mail.timeoutHint()), mono: [] };
    case "auth":
      return {
        text: pair(mail.auth(code), mail.authHint()),
        mono: code ? [code] : [],
      };
    case "starttls":
      return {
        text: pair(mail.starttls(server), mail.starttlsHint()),
        mono: server ? [server] : [],
      };
    case "tls":
      return {
        text: pair(mail.tls(server), mail.tlsHint()),
        mono: server ? [server] : [],
      };
    case "certificate":
      return {
        text: pair(mail.certificate(), mail.certificateHint()),
        mono: [],
      };
    case "sender":
      return {
        text: pair(mail.sender(code), mail.senderHint()),
        mono: code ? [code] : [],
      };
    case "refused":
      return code
        ? { text: pair(mail.refused(code), mail.settingsHint()), mono: [code] }
        : { text: pair(mail.unknown(), mail.settingsHint()), mono: [] };
    case "interrupted":
      return {
        text: pair(mail.interrupted(), mail.interruptedHint()),
        mono: [],
      };
    case "unknown":
      return { text: pair(mail.unknown(), mail.settingsHint()), mono: [] };
  }
}

export function outcomeView(entry: DeliveryEntry): OutcomeView {
  const tried =
    entry.attempt_count !== null && entry.attempt_count > 1
      ? words.tried(entry.attempt_count)
      : null;
  const base = {
    outcome: entry.outcome,
    word: words.outcome[entry.outcome](),
    tried,
    sealed: entry.channel === "push" && entry.sealed,
  };
  if (entry.outcome === "not_sent")
    return {
      ...base,
      detail: entry.stopped ? null : words.mailOff(),
      mono: [],
    };
  if (entry.channel === "push") {
    if (entry.outcome === "delivered" && entry.sealed_key_missing === true)
      return { ...base, detail: words.noSealedKey(), mono: [] };
    if (entry.outcome === "failed" && entry.failure)
      return {
        ...base,
        detail: words.push_failure[entry.failure](),
        mono: [],
      };
    return { ...base, detail: null, mono: [] };
  }
  if (entry.outcome === "failed") {
    if (entry.restored && entry.failure?.reason === "interrupted")
      return { ...base, detail: words.mail.interruptedRestored(), mono: [] };
    const reason = emailReason(
      entry.failure ?? { reason: "unknown", code: null, server: null },
    );
    return { ...base, detail: reason.text, mono: reason.mono };
  }
  return { ...base, detail: null, mono: [] };
}

/** Splits `text` so each mono value can be wrapped; the rest stays plain. */
export function monoSegments(
  text: string,
  mono: readonly string[],
): { text: string; mono: boolean }[] {
  const tokens = mono.filter((m) => m !== "");
  if (tokens.length === 0) return text === "" ? [] : [{ text, mono: false }];
  const segments: { text: string; mono: boolean }[] = [];
  let rest = text;
  while (rest !== "") {
    let at = -1;
    let hit = "";
    for (const token of tokens) {
      const i = rest.indexOf(token);
      if (i !== -1 && (at === -1 || i < at || (i === at && token > hit))) {
        at = i;
        hit = token;
      }
    }
    if (at === -1) {
      segments.push({ text: rest, mono: false });
      break;
    }
    if (at > 0) segments.push({ text: rest.slice(0, at), mono: false });
    segments.push({ text: hit, mono: true });
    rest = rest.slice(at + hit.length);
  }
  return segments;
}

// Filters.

export function toggleOutcome(
  outcomes: readonly DeliveryOutcome[],
  outcome: DeliveryOutcome,
): DeliveryOutcome[] {
  const next = outcomes.includes(outcome)
    ? outcomes.filter((o) => o !== outcome)
    : [...outcomes, outcome];
  // Every outcome picked is the same as none.
  return next.length === deliveryOutcomes.length
    ? []
    : deliveryOutcomes.filter((o) => next.includes(o));
}

export function activeFilterCount(filters: DeliveryFilters): number {
  return (
    (filters.channel ? 1 : 0) +
    (filters.outcomes.length > 0 ? 1 : 0) +
    (filters.recipient ? 1 : 0) +
    (filters.reportId ? 1 : 0) +
    (filters.scheduleId ? 1 : 0)
  );
}

export function sameRecipient(
  a: DeliveryRecipient | null,
  b: DeliveryRecipient | null,
): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === "person" && b.kind === "person") return a.id === b.id;
  return a.kind === "outside" && b.kind === "outside";
}

export function sameFilters(a: DeliveryFilters, b: DeliveryFilters): boolean {
  return (
    a.channel === b.channel &&
    a.outcomes.length === b.outcomes.length &&
    a.outcomes.every((o) => b.outcomes.includes(o)) &&
    a.reportId === b.reportId &&
    a.scheduleId === b.scheduleId &&
    sameRecipient(a.recipient, b.recipient)
  );
}

export function outcomeChipLabel(outcomes: readonly DeliveryOutcome[]): string {
  const value =
    outcomes.length === 0
      ? words.filter.all()
      : deliveryOutcomes
          .filter((o) => outcomes.includes(o))
          .map((o) => words.outcome[o]())
          .join(", ");
  return words.filter.chip(words.filter.outcome(), value);
}

export function channelChipLabel(channel: DeliveryChannel | null): string {
  return words.filter.chip(
    words.filter.channel(),
    channel ? channelText(channel) : words.filter.all(),
  );
}

function recipientName(recipient: DeliveryRecipient): string {
  return recipient.kind === "person" ? recipient.name : words.outsideHum();
}

export function personChipLabel(recipient: DeliveryRecipient | null): string {
  return words.filter.chip(
    words.filter.person(),
    recipient ? recipientName(recipient) : words.filter.anyone(),
  );
}

export function reportChoices(
  schedules: readonly DeliverySchedule[],
): { id: string; name: string }[] {
  const names = new Map(schedules.map((s) => [s.report_id, s.report_name]));
  return [...names].map(([id, name]) => ({ id, name }));
}

/** The picked report's schedules, or every schedule with no report picked. */
export function scheduleChoices(
  schedules: readonly DeliverySchedule[],
  reportId: string | null,
): DeliverySchedule[] {
  return schedules.filter((s) => reportId === null || s.report_id === reportId);
}

/** Picking a report drops a picked schedule of another report. */
export function pickReport(
  filters: DeliveryFilters,
  schedules: readonly DeliverySchedule[],
  reportId: string | null,
): Pick<DeliveryFilters, "reportId" | "scheduleId"> {
  const kept = scheduleChoices(schedules, reportId).some(
    (s) => s.id === filters.scheduleId,
  );
  return { reportId, scheduleId: kept ? filters.scheduleId : null };
}

export function reportChipLabel(
  reportId: string | null,
  schedules: readonly DeliverySchedule[],
): string {
  const report = schedules.find((s) => s.report_id === reportId);
  return words.filter.chip(
    words.filter.report(),
    reportId === null
      ? words.filter.all()
      : (report?.report_name ?? words.filter.unavailable()),
  );
}

export function scheduleChipLabel(
  scheduleId: string | null,
  schedules: readonly DeliverySchedule[],
): string {
  const schedule = schedules.find((s) => s.id === scheduleId);
  return words.filter.chip(
    words.filter.schedule(),
    scheduleId === null
      ? words.filter.all()
      : schedule
        ? scheduleText(schedule)
        : words.filter.unavailable(),
  );
}

/** The Report and Schedule chips show once there is one to pick, or one picked. */
export function showsReportFilters(
  filters: DeliveryFilters,
  schedules: readonly DeliverySchedule[],
): boolean {
  return (
    schedules.length > 0 ||
    filters.reportId !== null ||
    filters.scheduleId !== null
  );
}

/**
 * The Channel chip shows once email is set up at the site, and stays while
 * the log is filtered to Email or shows email rows kept after the mail
 * service was turned off.
 */
export function showsChannelFilter(
  emailAvailable: boolean,
  filters: DeliveryFilters,
  entries: readonly DeliveryEntry[],
): boolean {
  return (
    emailAvailable ||
    filters.channel !== null ||
    entries.some((e) => e.channel === "email")
  );
}

// The page's state. Each load carries the number it was asked under, so an
// answer to an older filter, refresh or site never replaces a newer one.

export interface LogState {
  filters: DeliveryFilters;
  seq: number;
  status: "loading" | "loaded" | "failed";
  entries: DeliveryEntry[];
  total: number;
  matched: number;
  emailAvailable: boolean | null;
  /** From the latest answer, so a report the Admin lost loses its name. */
  schedules: DeliverySchedule[];
  next: string | null;
  more: "idle" | "loading" | "failed";
  /** When the shown rows were loaded, for the offline note. */
  loadedAt: string | null;
}

export type LogAction =
  | { type: "filters"; filters: DeliveryFilters }
  /** `Refresh` and `Try again`. */
  | { type: "reload" }
  /** The site switcher moved: a person or report picked at the old site doesn't apply. */
  | { type: "site" }
  | { type: "loaded"; seq: number; page: DeliveryLogPage; at: string }
  | { type: "failed"; seq: number }
  | { type: "more" }
  | {
      type: "moreLoaded";
      seq: number;
      before: string;
      page: DeliveryLogPage;
    }
  | { type: "moreFailed"; seq: number; before: string };

export function initialLog(
  filters: DeliveryFilters = NO_DELIVERY_FILTERS,
): LogState {
  return {
    filters,
    seq: 0,
    status: "loading",
    entries: [],
    total: 0,
    matched: 0,
    emailAvailable: null,
    schedules: [],
    next: null,
    more: "idle",
    loadedAt: null,
  };
}

function load(state: LogState, filters: DeliveryFilters): LogState {
  return {
    ...state,
    filters,
    seq: state.seq + 1,
    status: "loading",
    entries: [],
    next: null,
    more: "idle",
  };
}

export function logReducer(state: LogState, action: LogAction): LogState {
  switch (action.type) {
    case "filters":
      return sameFilters(state.filters, action.filters)
        ? state
        : load(state, action.filters);
    case "reload":
      return load(state, state.filters);
    case "site":
      return load(
        { ...state, emailAvailable: null, schedules: [] },
        {
          ...state.filters,
          recipient: null,
          reportId: null,
          scheduleId: null,
        },
      );
    case "loaded":
      if (action.seq !== state.seq) return state;
      return {
        ...state,
        status: "loaded",
        entries: action.page.entries,
        total: action.page.total,
        matched: action.page.matched,
        emailAvailable: action.page.email_available ?? state.emailAvailable,
        schedules: action.page.schedules,
        next: action.page.next,
        more: "idle",
        loadedAt: action.at,
      };
    case "failed":
      return action.seq === state.seq ? { ...state, status: "failed" } : state;
    case "more":
      return state.status !== "loaded" ||
        state.next === null ||
        state.more === "loading"
        ? state
        : { ...state, more: "loading" };
    case "moreLoaded": {
      if (
        action.seq !== state.seq ||
        action.before !== state.next ||
        state.more !== "loading"
      )
        return state;
      const key = (entry: DeliveryEntry) => `${entry.channel}:${entry.id}`;
      const ids = new Set(state.entries.map(key));
      return {
        ...state,
        entries: [
          ...state.entries,
          ...action.page.entries.filter((e) => !ids.has(key(e))),
        ],
        total: action.page.total,
        matched: action.page.matched,
        emailAvailable: action.page.email_available ?? state.emailAvailable,
        schedules: action.page.schedules,
        next: action.page.next,
        more: "idle",
      };
    }
    case "moreFailed":
      return action.seq === state.seq &&
        action.before === state.next &&
        state.more === "loading"
        ? { ...state, more: "failed" }
        : state;
  }
}

export type LogView =
  | "loading"
  | "failed"
  /** Offline before anything loaded. */
  | "offline"
  /** Nothing kept at the site: no chips, no Refresh. */
  | "empty"
  | "noMatches"
  | "list";

export function logView(state: LogState, online: boolean): LogView {
  if (state.status === "loading") return online ? "loading" : "offline";
  if (state.status === "failed") return online ? "failed" : "offline";
  if (state.total === 0) return "empty";
  if (state.entries.length === 0) return "noMatches";
  return "list";
}

export type LogFooter =
  | { kind: "none" }
  | { kind: "more"; text: string }
  | { kind: "end"; text: string };

export function logFooter(state: LogState): LogFooter {
  if (state.status !== "loaded" || state.entries.length === 0)
    return { kind: "none" };
  const text = words.showing(state.entries.length, state.matched);
  return state.next === null ? { kind: "end", text } : { kind: "more", text };
}

/** `1,284 entries`; filters add the mono match count beside Clear filters. */
export function countText(state: LogState): string {
  return words.entries(state.total);
}

export function matchText(state: LogState): string {
  return words.matches(state.matched);
}
