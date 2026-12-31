import { t } from "@hum/i18n/web";
import {
  auditActivityKinds,
  auditDisplayFields,
  auditDisplayWords,
  auditEntryTitle,
  auditNamedValue,
  creditedWords,
  mayHere,
  readinessCheckLabels,
  roleName,
  type Session,
  type WordsBy,
  workOrderStatusLabels,
} from "@hum/session";
import {
  type AuditEntryView,
  type AuditExport,
  type AuditField,
  type AuditFilter,
  type AuditKind,
  type AuditPage,
  type AuditSource,
  type AuditTable,
  auditSources,
  auditTables,
  parseAuditEntry,
} from "./audit-api.ts";
import { auditCopy as words } from "./audit-copy.ts";
import type { KeyValueStore } from "./device.ts";
import type { IconId } from "./shell-model.ts";
import { timeZoneOptions } from "./site-fields.ts";

// Who may see what (approved role table, DESIGN.md "Role permissions").

/** `Manage › Audit trail`, `Export CSV` and `Open in audit trail`: Manager and Admin. */
export function mayOpenTrail(session: Session): boolean {
  return mayHere(session, "exportAuditTrail");
}

/** A record's `Activity · N`: every role but Requester. */
export function maySeeActivity(session: Session): boolean {
  return mayHere(session, "seeAuditTrail");
}

/** Emails show to an Admin only; a Manager sees names (Foundation rule 13). */
export function showsEmails(session: Session): boolean {
  return mayHere(session, "managePeople");
}

// Filters. The search is the server's: from 2 characters, 250ms after typing stops.

export const SEARCH_DELAY_MS = 250;
export const PAGE_SIZE = 50;
/** Over this many entries the export is prepared in the background; never shown. */
export const BACKGROUND_OVER = 5000;

export type DateRange = "any" | "today" | "week" | "month";
export const dateRanges: readonly DateRange[] = [
  "any",
  "today",
  "week",
  "month",
];

export interface RecordRef {
  id: string;
  /** Set when the filter came from a record's Activity, so its words can name it. */
  table: AuditTable | null;
  label: string;
}

export interface TrailFilters {
  query: string;
  date: DateRange;
  actor: string | null;
  record: RecordRef | null;
  kind: AuditKind | null;
  sources: readonly AuditSource[];
}

export const NO_FILTERS: TrailFilters = {
  query: "",
  date: "any",
  actor: null,
  record: null,
  kind: null,
  sources: [],
};

/** The query the server is asked, or null under 2 characters. */
export function searchTerm(query: string): string | null {
  const term = query.trim();
  return term.length >= 2 ? term : null;
}

/** `YYYY-MM-DD` in the site's time zone, `back` days before `now`. */
export function siteDate(now: Date, timeZone: string, back = 0): string {
  const at = new Date(now.getTime() - back * 86_400_000);
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

const rangeBack: Record<Exclude<DateRange, "any">, number> = {
  today: 0,
  week: 6,
  month: 29,
};

/** The server filter for the site trail; `record` without `table` (contract). */
export function serverFilter(
  filters: TrailFilters,
  now: Date,
  timeZone: string,
): AuditFilter {
  const filter: AuditFilter = {};
  const q = searchTerm(filters.query);
  if (q) filter.q = q;
  if (filters.actor) filter.actor = filters.actor;
  if (filters.record) filter.record = filters.record.id;
  if (filters.kind) filter.kind = filters.kind;
  if (filters.sources.length > 0)
    filter.source = auditSources
      .filter((s) => filters.sources.includes(s))
      .join(",");
  if (filters.date !== "any") {
    filter.from = siteDate(now, timeZone, rangeBack[filters.date]);
    filter.to = siteDate(now, timeZone);
  }
  return filter;
}

/** Chips in use beside the search (for `More filters (N)` and `Clear filters`). */
export function activeFilterCount(filters: TrailFilters): number {
  return [
    filters.date !== "any",
    filters.actor !== null,
    filters.record !== null,
    filters.kind !== null,
    filters.sources.length > 0,
  ].filter(Boolean).length;
}

export function isFiltered(filters: TrailFilters): boolean {
  return activeFilterCount(filters) > 0 || searchTerm(filters.query) !== null;
}

export function toggleSource(
  sources: readonly AuditSource[],
  source: AuditSource,
): AuditSource[] {
  return sources.includes(source)
    ? sources.filter((s) => s !== source)
    : auditSources.filter((s) => s === source || sources.includes(s));
}

// Who is asking for what: answers and saved copies never cross organisation,
// person, site or filters.

export function trailScope(
  identity: { organisationId: string; personId: string },
  siteId: string,
  maySeeSignIns: boolean,
): string {
  return `${identity.organisationId}/${identity.personId}/${siteId}/${maySeeSignIns ? "admin" : "regular"}`;
}

export function requestKey(scope: string, filter: AuditFilter): string {
  const { cursor: _cursor, ...rest } = filter;
  return `${scope}?${JSON.stringify(rest)}`;
}

/**
 * One ask for a record's Activity: its request key after `writes` answered
 * writes (`writeSignal` in `api-call.ts`). Only the newest ask's answer shows.
 */
export function activityAsk(key: string, writes: number): string {
  return `${key}@${writes}`;
}

// Pages. Every answer names the key it was asked for; only answers for the
// open key are taken, so a slow reply for another site or filter never shows.

export interface TrailState {
  key: string | null;
  status: "loading" | "loaded" | "failed";
  more: "idle" | "loading" | "failed";
  entries: AuditEntryView[];
  total: number;
  nextCursor: string | null;
  timeZone: string | null;
  people: { id: string; name: string }[];
  activityCounts: Record<string, number>;
  /** When the shown entries came from this browser's saved copy, when it was saved. */
  savedAt: string | null;
  loadedAt: string | null;
  /** Which read said the record isn't available (`gone`); absent otherwise. */
  gone?: number;
}

export const EMPTY_TRAIL: TrailState = {
  key: null,
  status: "loading",
  more: "idle",
  entries: [],
  total: 0,
  nextCursor: null,
  timeZone: null,
  people: [],
  activityCounts: {},
  savedAt: null,
  loadedAt: null,
};

export type TrailEvent =
  | { type: "open"; key: string; saved?: SavedTrail | null }
  | { type: "more"; key: string }
  | {
      type: "loaded";
      key: string;
      page: AuditPage;
      append: boolean;
      at?: string;
    }
  | { type: "failed"; key: string; append: boolean }
  /** One record's Activity only: the site's trail never sends it. */
  | { type: "gone"; key: string; read: number };

export function trailReducer(state: TrailState, event: TrailEvent): TrailState {
  switch (event.type) {
    case "open": {
      if (
        event.key === state.key &&
        state.status === "loaded" &&
        !state.savedAt
      )
        return state;
      const saved = event.saved ?? null;
      return saved
        ? {
            ...EMPTY_TRAIL,
            key: event.key,
            status: "loaded",
            entries: saved.entries,
            total: saved.total,
            timeZone: saved.timeZone,
            people: saved.people,
            nextCursor: null,
            savedAt: saved.savedAt,
            loadedAt: saved.savedAt,
          }
        : { ...EMPTY_TRAIL, key: event.key };
    }
    case "more":
      if (event.key !== state.key || state.nextCursor === null) return state;
      return { ...state, more: "loading" };
    case "loaded": {
      if (event.key !== state.key) return state;
      const { page } = event;
      if (event.append) {
        if (state.more !== "loading") return state;
        const seen = new Set(state.entries.map((e) => e.id));
        return {
          ...state,
          more: "idle",
          entries: [
            ...state.entries,
            ...page.entries.filter((e) => !seen.has(e.id)),
          ],
          total: page.total,
          nextCursor: page.nextCursor,
          people: page.people,
          activityCounts: page.activityCounts,
          loadedAt: event.at ?? state.loadedAt,
        };
      }
      return {
        key: state.key,
        status: "loaded",
        more: "idle",
        entries: page.entries,
        total: page.total,
        nextCursor: page.nextCursor,
        timeZone: page.timeZone,
        people: page.people,
        activityCounts: page.activityCounts,
        savedAt: null,
        loadedAt: event.at ?? null,
      };
    }
    case "failed":
      if (event.key !== state.key) return state;
      if (event.append)
        return state.more === "loading" ? { ...state, more: "failed" } : state;
      // A saved copy stays up when a refresh fails; nothing else to show is an error.
      return state.status === "loaded" ? state : { ...state, status: "failed" };
    case "gone":
      if (event.key !== state.key) return state;
      return {
        ...EMPTY_TRAIL,
        key: state.key,
        status: "failed",
        gone: event.read,
      };
  }
}

/** Hum answered that this record isn't available, not that a read failed. */
export function recordGone(failure: { error: string }): boolean {
  return failure.error === "not_found";
}

/**
 * Whether a record's page reads its record again, so its own words take over
 * once its Activity finds the record gone, and give way once it is back.
 * `asked` is the read of Activity it last asked for, null when none.
 * Typing on the page holds it: those words would go with the page.
 */
export function pageRead(
  asked: number | null,
  activity: { gone: number | null; loaded: boolean; typing: boolean },
): { asked: number | null; read: boolean } {
  if (activity.gone !== null)
    return activity.typing || activity.gone === asked
      ? { asked, read: false }
      : { asked: activity.gone, read: true };
  return activity.loaded && asked !== null
    ? { asked: null, read: true }
    : { asked, read: false };
}

// Saved copy: the unfiltered trail as last loaded, per organisation, person,
// site and role, so it reads offline (`Showing entries loaded before 11:52`).
// Emails are never kept: whether they show is decided again on screen.
// v2: copies from before the role was in the scope may hold Admin rows.

const SAVED_PREFIX = "hum.audit.v2.";
const OLD_PREFIX = "hum.audit.";
const SAVED_MAX = 200;

export interface SavedTrail {
  entries: AuditEntryView[];
  total: number;
  timeZone: string;
  people: { id: string; name: string }[];
  savedAt: string;
}

export function readSavedTrail(
  store: KeyValueStore,
  scope: string,
): SavedTrail | null {
  let raw: string | null;
  try {
    if (store.getItem(OLD_PREFIX + scope))
      store.setItem(OLD_PREFIX + scope, "");
    raw = store.getItem(SAVED_PREFIX + scope);
  } catch {
    return null;
  }
  if (raw === null || raw === "") return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (
      !Array.isArray(value.entries) ||
      typeof value.total !== "number" ||
      typeof value.timeZone !== "string" ||
      typeof value.savedAt !== "string"
    )
      return null;
    const people = Array.isArray(value.people)
      ? value.people.filter(
          (p): p is { id: string; name: string } =>
            typeof p === "object" &&
            p !== null &&
            typeof p.id === "string" &&
            typeof p.name === "string",
        )
      : [];
    return {
      entries: value.entries.map(parseAuditEntry).map(withoutEmail),
      total: value.total,
      timeZone: value.timeZone,
      people,
      savedAt: value.savedAt,
    };
  } catch {
    return null;
  }
}

const isEmail = (name: string) => /e-?mail/i.test(name);

/** Drops `actorEmail`, any other email on the entry and changed email fields. */
function withoutEmail(entry: AuditEntryView): AuditEntryView {
  const kept = Object.fromEntries(
    Object.entries(entry).filter(([key]) => !isEmail(key)),
  ) as AuditEntryView;
  return { ...kept, fields: entry.fields.filter((f) => !isEmail(f.name)) };
}

export function savedFrom(state: TrailState, at: Date): SavedTrail | null {
  if (state.status !== "loaded" || state.savedAt || state.timeZone === null)
    return null;
  return {
    entries: state.entries.slice(0, SAVED_MAX).map(withoutEmail),
    total: state.total,
    timeZone: state.timeZone,
    people: state.people,
    savedAt: at.toISOString(),
  };
}

export function writeSavedTrail(
  store: KeyValueStore,
  scope: string,
  saved: SavedTrail | null,
): void {
  try {
    store.setItem(SAVED_PREFIX + scope, saved ? JSON.stringify(saved) : "");
  } catch {
    // A browser that refuses storage still works online; it just can't read offline.
  }
}

// Time. Entries show and sort by the time made, or the time received when the
// device clock was ahead (Foundation rule 13).

export function shownTime(entry: AuditEntryView): string {
  return entry.clockAhead ? entry.receivedAt : entry.madeAt;
}

function format(
  iso: string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone, ...options }).format(
      at,
    );
  } catch {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      ...options,
    }).format(at);
  }
}

/** `09:40`, 24-hour, site time. */
export function clockText(iso: string, timeZone: string): string {
  return format(iso, timeZone, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

/** `Wed 2 Dec`. */
export function dayLabel(iso: string, timeZone: string): string {
  return format(iso, timeZone, {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).replace(",", "");
}

/** `24 Dec`. */
export function dateText(iso: string, timeZone: string): string {
  return format(iso, timeZone, { day: "numeric", month: "short" });
}

export function auditZoneLabel(timeZone: string): string {
  return timeZoneOptions([timeZone], "en-US")[0]?.label ?? timeZone;
}

export function momentText(iso: string, timeZone: string): string {
  const day = format(iso, timeZone, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const zone = auditZoneLabel(timeZone);
  return `${day} · ${clockText(iso, timeZone)} · ${zone}`;
}

/** `2 Dec 09:40` (or `Today 09:40`), for Activity meta lines. */
export function shortWhen(iso: string, timeZone: string, now: Date): string {
  const day = siteDate(new Date(iso), timeZone);
  const today = siteDate(now, timeZone);
  const date = day === today ? words.today : dateText(iso, timeZone);
  return `${date} ${clockText(iso, timeZone)}`;
}

export interface DayGroup<T = AuditEntryView> {
  key: string;
  label: string;
  entries: T[];
}

/** Day headers in site time (`Today · Wed 2 Dec`), entries kept in server order. */
export function dayGroups(
  entries: readonly AuditEntryView[],
  timeZone: string,
  now: Date,
): DayGroup[] {
  return groupBySiteDay(entries, timeZone, now, shownTime);
}

export function groupBySiteDay<T>(
  entries: readonly T[],
  timeZone: string,
  now: Date,
  timeOf: (entry: T) => string,
): DayGroup<T>[] {
  const today = siteDate(now, timeZone);
  const groups: DayGroup<T>[] = [];
  for (const entry of entries) {
    const at = timeOf(entry);
    const key = siteDate(new Date(at), timeZone);
    let group = groups.at(-1);
    if (!group || group.key !== key) {
      group = {
        key,
        label: words.dayHeader(key === today, dayLabel(at, timeZone)),
        entries: [],
      };
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups;
}

// Who.

/** `Manager (company)`, `Planner`, or null when no role was recorded. */
export function roleText(entry: AuditEntryView): string | null {
  if (!entry.actorRole) return null;
  return entry.companyRole
    ? words.companyRole(roleName(entry.actorRole))
    : roleName(entry.actorRole);
}

/** `Dana Reyes, Planner`, the Activity meta line's person. */
export function whoLine(entry: AuditEntryView): string {
  const role = roleText(entry);
  return role ? `${entry.actorName}, ${role}` : entry.actorName;
}

/** A title split at `name`, which keeps its quote marks, or null when it isn't there. */
export function splitAtName(
  title: string,
  name: string,
): [before: string, quoted: string, after: string] | null {
  const marked = title.lastIndexOf(`“${name}”`);
  if (marked >= 0) {
    const end = marked + name.length + 2;
    return [title.slice(0, marked), title.slice(marked, end), title.slice(end)];
  }
  const at = title.lastIndexOf(name);
  if (at < 0) return null;
  const from = at - (title.slice(0, at).match(/\S*$/)?.[0].length ?? 0);
  const end = at + name.length;
  const to = end + (title.slice(end).match(/^\S*/)?.[0].length ?? 0);
  return [title.slice(0, from), title.slice(from, to), title.slice(to)];
}

export function isPerson(entry: AuditEntryView): boolean {
  return entry.source === "Person";
}

// Values.

export type ValueText = { empty: true } | { empty: false; text: string };

export function valueText(value: string | null): ValueText {
  return value === null || value === ""
    ? { empty: true }
    : { empty: false, text: value };
}

export interface AuditFieldRow {
  field: AuditField;
  label: string;
  beforeLabel: string | null;
  afterLabel: string;
  also: boolean;
}

/**
 * A field set for the first time has nothing before it: it shows Now only,
 * never a `Was Empty` line (#257). A clash keeps both sides.
 */
export function firstValue(field: AuditField): boolean {
  return valueText(field.before).empty;
}

export function showAuditFieldName(entry: AuditEntryView): boolean {
  // Webhook secrets arrive as site settings, without the source table or raw action.
  const [field] = entry.fields;
  return (
    auditNamedValue(entry) ||
    (entry.table === "site" &&
      entry.kind === "Settings" &&
      entry.fields.length === 1 &&
      field?.name === t("web.webhooks.secret.title") &&
      field.before === null &&
      field.after === entry.action &&
      entry.action === t("web.audit.signingSecretAdded"))
  );
}

/** Shapes each Was/Now field, including nameplate AI labels (`· confirmed as read`, `Hum`/`Now`, `Also added`). */
export function auditFieldRows(
  fields: readonly AuditField[],
  clash = false,
): AuditFieldRow[] {
  return fields.map((field) => {
    switch (field.nameplate) {
      case "confirmed":
        return {
          field,
          label: `${field.name} · ${words.confirmedAsRead}`,
          beforeLabel: null,
          afterLabel: words.now,
          also: false,
        };
      case "edited":
        return {
          field,
          label: `${field.name} · ${words.edited}`,
          beforeLabel: words.hum,
          afterLabel: words.now,
          also: false,
        };
      case "cleared":
        return {
          field,
          label: `${field.name} · ${words.cleared}`,
          beforeLabel: words.hum,
          afterLabel: words.now,
          also: false,
        };
      case "typed":
        return {
          field,
          label: `${field.name} · ${words.typedNotRead}`,
          beforeLabel: firstValue(field) ? null : words.was,
          afterLabel: words.now,
          also: false,
        };
      case "also":
        return {
          field,
          label: field.name,
          beforeLabel: null,
          afterLabel: words.now,
          also: true,
        };
      default:
        return {
          field,
          label: field.name,
          beforeLabel: clash
            ? words.alreadyInHum
            : firstValue(field)
              ? null
              : words.was,
          afterLabel: clash ? words.entered : words.now,
          also: false,
        };
    }
  });
}

/** The ledger's one-line Before → After: the first field, then `+N more fields · …`. */
export function changeSummary(entry: AuditEntryView): {
  field: AuditField | null;
  more: string | null;
} {
  const [field, ...rest] = entry.fields;
  return {
    field: field ?? null,
    more:
      rest.length === 0 || !rest[0]
        ? null
        : words.moreFields(rest.length, rest[0].name),
  };
}

const BRIEF_CHANGES = 2;

/**
 * What a work order's short entry leaves unsaid: the check and its state, the
 * new status, the integration a decided proposal came from, the step and its
 * result, or the step and what was decided about its finding. Names two
 * changes, then `N more`.
 */
export function briefChange(entry: AuditEntryView): string | null {
  const fields = auditDisplayFields(entry);
  if (
    entry.table === "checklist_result" ||
    entry.table === "checklist_finding_response"
  )
    return (
      fields
        .filter(({ name }) => name !== auditDisplayWords.note)
        .flatMap(({ after }) => after ?? [])
        .join(" · ") || null
    );
  if (entry.table !== "work_order" || entry.created) return null;
  const checks = Object.values(readinessCheckLabels);
  const statuses = Object.values(workOrderStatusLabels);
  const title = auditEntryTitle(entry).toLowerCase();
  const changes = fields.flatMap(({ name, after, program }) => {
    if (after === null) return [];
    if (program === "integration") return `${name} ${after}`;
    const said = title.includes(after.toLowerCase());
    if (checks.includes(name))
      return said ? name : t("web.orderPage.change", { name, value: after });
    return statuses.includes(after) && !said ? after : [];
  });
  const more = changes.length - BRIEF_CHANGES;
  return (
    [
      ...changes.slice(0, BRIEF_CHANGES),
      ...(more > 0 ? [t("web.orderPage.moreChanges", { count: more })] : []),
    ].join(" · ") || null
  );
}

const LONG_VALUE = 180;
export function isLongValue(value: string | null): boolean {
  return (
    value !== null &&
    (value.length > LONG_VALUE || value.split("\n").length > 3)
  );
}

// Records.

/**
 * Each record kind's icon, the one its place in Hum uses: Assets, Work
 * orders, Manage › Sites (a site, its crews and shifts, the organisation),
 * People, Asset types. A crew's or shift's entry is on its site.
 */
const recordIcons: Record<AuditTable, IconId> = {
  request: "note",
  asset: "motor",
  meter_reading: "reading",
  location: "pin",
  asset_type: "cube",
  site: "building",
  person: "person",
  equipment_flag: "flag",
  work_order: "doc",
  part: "cube",
  vendor: "building",
  organisation: "building",
};

/** Entries the server names by their own table: a work order's files, time and close-out, and label prints. */
const otherIcons: Record<string, IconId> = {
  media: "doc",
  work_order_time: "doc",
  work_order_closeout: "doc",
  label_print: "printer",
};

export function recordIcon(table: string): IconId {
  return isAuditTable(table)
    ? recordIcons[table]
    : (otherIcons[table] ?? "history");
}

export function isAuditTable(value: string): value is AuditTable {
  return (auditTables as readonly string[]).includes(value);
}

/**
 * A work order or asset code is drawn as the Asset-tag ID chip (DESIGN.md
 * Hum accents); a location or site code stays plain mono. The code's own
 * record decides, so a timer row (work_order_time) shows its work order's
 * code as the chip too (#647).
 */
export function recordCodeClass(entry: {
  table: string;
  code: string | null;
  codeTable?: string;
}): "hum-tag-id" | "is-mono" {
  const owner = entry.codeTable ?? entry.table;
  return owner === "work_order" || owner === "asset" || owner === "pm"
    ? "hum-tag-id"
    : "is-mono";
}

/** `AST-03 Drive Motor`, or the name alone. */
export function recordLabel(entry: {
  code: string | null;
  name: string;
  name_by?: WordsBy;
}): string {
  const name = creditedWords(entry.name, entry.name_by);
  return entry.code ? `${entry.code} ${name}` : name;
}

/** Records in the loaded entries, newest first, for the `Record` chip's menu. */
export function recordChoices(
  entries: readonly AuditEntryView[],
  limit = 20,
): RecordRef[] {
  const seen = new Map<string, RecordRef>();
  for (const entry of entries) {
    if (seen.size >= limit) break;
    if (!seen.has(entry.recordId))
      seen.set(entry.recordId, {
        id: entry.recordId,
        table: isAuditTable(entry.table) ? entry.table : null,
        label: recordLabel(entry),
      });
  }
  return [...seen.values()];
}

// Header count and footer.

export function countText(
  state: TrailState,
  filters: TrailFilters,
  asOf: string | null,
): string {
  const count = isFiltered(filters)
    ? words.matches(state.total)
    : words.entries(state.total);
  return asOf ? `${count} · ${words.asOf(asOf)}` : count;
}

export type Footer =
  | { kind: "none" }
  | { kind: "more"; text: string }
  | { kind: "offline"; text: string }
  | { kind: "end"; text: string; further: boolean };

export function footer(
  state: TrailState,
  filters: TrailFilters,
  online: boolean,
): Footer {
  if (state.status !== "loaded" || state.entries.length === 0)
    return { kind: "none" };
  const more = state.nextCursor !== null || state.savedAt !== null;
  if (more && !online) return { kind: "offline", text: words.olderOffline };
  if (state.nextCursor !== null)
    return {
      kind: "more",
      text: words.showing(state.entries.length, state.total),
    };
  if (state.savedAt !== null && state.entries.length < state.total)
    return {
      kind: "more",
      text: words.showing(state.entries.length, state.total),
    };
  return {
    kind: "end",
    text: words.allShown(state.total),
    further: filters.date !== "any",
  };
}

// Empty states.

export type EmptyState =
  | { kind: "search"; title: string; body: string }
  | { kind: "filtered"; title: string; body: string }
  | { kind: "new"; title: string; body: string };

const listWords = (items: readonly string[]) =>
  items.length <= 1
    ? (items[0] ?? "")
    : t("web.audit-model.listWords", {
        join: items.slice(0, -1).join(", "),
        at: String(items.at(-1)),
      });

export function emptyState(
  filters: TrailFilters,
  siteName: string,
  personName: (id: string) => string | null,
): EmptyState {
  const term = searchTerm(filters.query);
  if (term)
    return {
      kind: "search",
      title: words.noHits(term),
      body: words.noHitsBody,
    };
  if (activeFilterCount(filters) === 0)
    return {
      kind: "new",
      title: words.newTitle,
      body: words.newBody(siteName),
    };
  const s = words.filterSentence;
  const automatic =
    filters.sources.length > 0 && !filters.sources.includes("Person");
  const sources = listWords(filters.sources.map((x) => x.toLowerCase()));
  const plain =
    !filters.kind &&
    !filters.record &&
    filters.sources.every(
      (x) => x === "Integration" || x === "Automation rule",
    );
  const who =
    automatic && filters.actor === null
      ? plain
        ? s.noProgram(sources, siteName)
        : s.noSource(sources, siteName)
      : filters.actor
        ? s.person(personName(filters.actor) ?? words.person)
        : s.anyone;
  const body = [
    who,
    filters.kind ? s.kind(filters.kind) : "",
    !automatic && filters.sources.length > 0 ? s.source(sources) : "",
    filters.record ? s.record(filters.record.label) : "",
    s.when[filters.date],
    ".",
  ].join("");
  return { kind: "filtered", title: words.noMatchTitle, body };
}

/** The export dialog's `Filters` line. */
export function filterSummary(
  filters: TrailFilters,
  personName: (id: string) => string | null,
): string {
  const parts: string[] = [];
  const term = searchTerm(filters.query);
  if (term) parts.push(`“${term}”`);
  if (filters.date !== "any") parts.push(words.dates[filters.date]);
  if (filters.actor) parts.push(personName(filters.actor) ?? words.person);
  if (filters.record) parts.push(filters.record.label);
  if (filters.kind) parts.push(filters.kind);
  if (filters.sources.length > 0) parts.push(filters.sources.join(", "));
  return parts.length === 0 ? words.noFilters : parts.join(" · ");
}

// Export. One per person at a time; over the threshold it is prepared in the background.

export function exportsInBackground(count: number): boolean {
  return count > BACKGROUND_OVER;
}

export type ExportStrip =
  | { kind: "none" }
  | { kind: "preparing"; title: string; body: string }
  | {
      kind: "ready";
      title: string;
      body: string;
      button: string;
      offline: boolean;
    }
  | { kind: "failed"; title: string; body: string; button: string }
  | { kind: "expired"; title: string; body: string; button: string };

export function exportStrip(
  job: AuditExport | null,
  timeZone: string,
  online: boolean,
  downloaded: boolean,
): ExportStrip {
  if (!job) return { kind: "none" };
  switch (job.state) {
    case "preparing":
      return {
        kind: "preparing",
        title: words.preparingTitle(job.count),
        body: words.preparingBody(clockText(job.startedAt, timeZone)),
      };
    case "ready":
      return {
        kind: "ready",
        title: words.readyTitle,
        body: words.readyBody(
          job.count,
          clockText(job.finishedAt ?? job.startedAt, timeZone),
        ),
        button: online
          ? downloaded
            ? words.downloadAgain
            : words.downloadCsv
          : words.downloadOffline,
        offline: !online,
      };
    case "failed":
      return {
        kind: "failed",
        title: words.failedTitle,
        body: words.failedBody,
        button: words.tryAgain,
      };
    case "expired":
      return {
        kind: "expired",
        title: words.expiredTitle,
        body: words.expiredBody,
        button: words.prepareAgain,
      };
  }
}

// Record Activity (Foundation rule 13, "Busy records").

const recordKinds: Partial<Record<string, readonly string[]>> = {
  asset: [
    // i18n-ignore: Activity filter code rendered through auditActivityName
    "Comments",
    t("web.audit-model.recordKinds.asset"),
    t("web.audit-model.recordKinds.asset.2"),
    t("web.audit-model.recordKinds.asset.3"),
    // Work orders, PMs and request decisions on the asset (#764).
    // i18n-ignore: Activity filter code rendered through auditActivityName
    "Work",
    // Meter readings and the decisions on them (#517).
    // i18n-ignore: Activity filter code rendered through auditActivityName
    "Readings",
    t("web.audit-model.recordKinds.asset.4"),
    t("web.audit-model.recordKinds.asset.5"),
  ],
  location: [
    t("web.audit-model.recordKinds.location"),
    t("web.audit-model.recordKinds.location.2"),
    t("web.audit-model.recordKinds.location.3"),
    t("web.audit-model.recordKinds.location.4"),
    t("web.audit-model.recordKinds.location.5"),
  ],
  asset_type: [
    t("web.audit-model.recordKinds.asset_type"),
    t("web.audit-model.recordKinds.asset_type.2"),
    t("web.audit-model.recordKinds.asset_type.3"),
    t("web.audit-model.recordKinds.asset_type.4"),
  ],
  person: [
    t("web.audit-model.recordKinds.person"),
    t("web.audit-model.recordKinds.person.2"),
  ],
};

export type ActivityTable = AuditTable | "pm";

/** Every kind for the record type, always shown, even at 0. */
export function activityKinds(table: ActivityTable): readonly string[] {
  if (table === "work_order" || table === "request")
    return auditActivityKinds[table];
  return recordKinds[table] ?? [];
}

export function activityTotal(
  counts: Record<string, number>,
  kinds: readonly string[],
  fallback: number,
): number {
  if (kinds.length === 0) return fallback;
  const sum = kinds.reduce((total, kind) => total + (counts[kind] ?? 0), 0);
  return Math.max(sum, fallback);
}

/** The record filter for one record's Activity: `table` and `record` together. */
export function activityFilter(
  table: ActivityTable,
  recordId: string,
  kind: string | null,
): AuditFilter {
  const filter: AuditFilter = { table, record: recordId };
  if (kind) filter.activity = kind;
  return filter;
}

/** What a failed audit call means for the screen. */
export type FailureEffect = "signed_out" | "refused" | "offline" | "failed";

export function failureEffect(failure: { error: string }): FailureEffect {
  switch (failure.error) {
    case "signed_out":
    case "session_ended":
      return "signed_out";
    case "role_refused":
    case "not_allowed":
    case "wrong_site":
    case "not_found":
      return "refused";
    case "no_connection":
      return "offline";
    default:
      return "failed";
  }
}
