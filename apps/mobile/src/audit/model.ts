import { t } from "@hum/i18n/mobile";
import {
  auditActivityName,
  auditSourceName,
  roleName,
  siteDay,
  whenParts,
} from "@hum/session";
import { timeZoneLabel } from "../auth/first-run.ts";
import { entry as entryCopy, filters as filterCopy, trail } from "./copy.ts";
import {
  type AuditEntryView,
  type AuditField,
  type AuditFilter,
  type AuditKind,
  type AuditPage,
  type AuditSource,
  type AuditTable,
  auditActivityKinds,
} from "./types.ts";

/** Phone rows are 72pt/dp; the next page loads 5 rows from the end (DESIGN.md #56). */
export const PHONE_ROW = 72;
export const ROWS_FROM_END = 5;

const queryKeys = [
  "q",
  "actor",
  "record",
  "table",
  "kind",
  "source",
  "from",
  "to",
  "activity",
  "cursor",
] as const satisfies readonly (keyof AuditFilter)[];

/** The page request's query string, empty filters left out; search needs 2 characters. */
export function auditQuery(filter: AuditFilter): string {
  const params = new URLSearchParams();
  for (const key of queryKeys) {
    const raw = filter[key];
    const value = typeof raw === "string" ? raw.trim() : "";
    if (value === "" || (key === "q" && value.length < 2)) continue;
    params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** One cached answer per filter set, whatever page it has reached. */
export function filterKey(filter: AuditFilter): string {
  const { cursor: _, ...rest } = filter;
  const query = auditQuery(rest);
  return query === "" ? "all" : query.slice(1);
}

export type DateRange = keyof typeof filterCopy.ranges;
export const dateRanges = Object.keys(filterCopy.ranges) as DateRange[];

function isoDay(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Inclusive `from` and `to` days in the site's time zone. */
export function dateBounds(
  range: DateRange,
  now: Date,
  timeZone: string,
): { from?: string; to?: string } {
  if (range === "any") return {};
  const to = isoDay(now, timeZone);
  const back = range === "today" ? 0 : range === "week" ? 6 : 29;
  // Noon keeps the step back clear of daylight-saving edges.
  const noon = new Date(`${to}T12:00:00Z`);
  const from = new Date(noon.getTime() - back * DAY_MS)
    .toISOString()
    .slice(0, 10);
  return { from, to };
}

export type RecordTable = AuditTable | "pm";

/** A PM's Activity is one kind (`Work`), so it shows no kind chips. */
const activityKinds = (table: RecordTable): readonly string[] =>
  table === "pm" ? [] : auditActivityKinds[table];

export interface RecordPick {
  id: string;
  table?: RecordTable;
  label: string;
}

/** What the person picked on the site trail. */
export interface TrailFilters {
  q: string;
  range: DateRange;
  actor: string | null;
  record: RecordPick | null;
  kind: AuditKind | null;
  sources: AuditSource[];
}

export const noFilters: TrailFilters = {
  q: "",
  range: "any",
  actor: null,
  record: null,
  kind: null,
  sources: [],
};

export function toAuditFilter(
  f: TrailFilters,
  now: Date,
  timeZone: string,
): AuditFilter {
  const q = f.q.trim();
  return {
    ...(q.length >= 2 ? { q } : {}),
    ...(f.actor ? { actor: f.actor } : {}),
    ...(f.record ? { record: f.record.id } : {}),
    ...(f.record?.table ? { table: f.record.table } : {}),
    ...(f.kind ? { kind: f.kind } : {}),
    ...(f.sources.length > 0 ? { source: f.sources.join(",") } : {}),
    ...dateBounds(f.range, now, timeZone),
  };
}

/** The chips (not the search) narrow the trail. */
export function chipsActive(f: TrailFilters): number {
  return [
    f.range !== "any",
    f.actor !== null,
    f.record !== null,
    f.kind !== null,
    f.sources.length > 0,
  ].filter(Boolean).length;
}

export function toggleSource(
  picked: readonly AuditSource[],
  source: AuditSource,
  order: readonly AuditSource[],
): AuditSource[] {
  const next = picked.includes(source)
    ? picked.filter((s) => s !== source)
    : [...picked, source];
  return order.filter((s) => next.includes(s));
}

/** Entries loaded for one filter set, every page so far, oldest page last. */
export interface Trail {
  key: string;
  entries: AuditEntryView[];
  total: number;
  nextCursor: string | null;
  timeZone: string;
  people: { id: string; name: string }[];
  activityCounts: Record<string, number>;
  /** When Hum last answered for this filter set. */
  loadedAt: number;
}

export function trailFrom(key: string, page: AuditPage, at: number): Trail {
  return {
    key,
    entries: page.entries,
    total: page.total,
    nextCursor: page.nextCursor,
    timeZone: page.timeZone,
    people: page.people,
    activityCounts: page.activityCounts,
    loadedAt: at,
  };
}

/** The next page goes under the loaded ones; an entry already shown stays once. */
export function withOlder(trail: Trail, page: AuditPage, at: number): Trail {
  const seen = new Set(trail.entries.map((e) => e.id));
  return {
    ...trail,
    entries: [...trail.entries, ...page.entries.filter((e) => !seen.has(e.id))],
    total: page.total,
    nextCursor: page.nextCursor,
    loadedAt: at,
  };
}

export type Older = "idle" | "loading" | "failed";
export type Footer = "more" | "loading" | "failed" | "offline" | "end";

export function trailFooter(
  t: Pick<Trail, "nextCursor">,
  older: Older,
  online: boolean,
): Footer {
  if (t.nextCursor === null) return "end";
  if (older === "loading") return "loading";
  if (older === "failed") return "failed";
  return online ? "more" : "offline";
}

/** Load the next page by itself only when there is one and nothing is in the way. */
export function shouldLoadOlder(
  t: Pick<Trail, "nextCursor"> | null,
  older: Older,
  online: boolean,
): boolean {
  return t !== null && t.nextCursor !== null && older === "idle" && online;
}

export interface ScrollSpot {
  layoutMeasurement: { height: number };
  contentOffset: { y: number };
  contentSize: { height: number };
}

/** True once the person is within `rows` phone rows of the end. */
export function nearEnd(
  spot: ScrollSpot,
  rows = ROWS_FROM_END,
  rowHeight = PHONE_ROW,
): boolean {
  return (
    spot.layoutMeasurement.height + spot.contentOffset.y >=
    spot.contentSize.height - rows * rowHeight
  );
}

/** A Made offline entry sorts and shows by when it was made, unless the device clock ran ahead. */
export function shownAt(e: AuditEntryView): string {
  return e.clockAhead ? e.receivedAt : e.madeAt;
}

/** `Manager (company)` for a company-level role, never a role the person holds now. */
export function roleText(e: AuditEntryView): string | null {
  if (!e.actorRole) return null;
  return e.companyRole
    ? entryCopy.company(roleName(e.actorRole))
    : roleName(e.actorRole);
}

/** `08:05` today, `2 Dec · 08:05` before, in the site's time zone. */
export function timeText(iso: string, now: Date, timeZone: string): string {
  const when = whenParts(iso, now, timeZone);
  return when.today ? when.time : `${when.day} · ${when.time}`;
}

/** Entry detail always includes the calendar date and the site's time zone. */
export function entryMoment(iso: string, timeZone: string): string {
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
  return `${day} · ${clockText(date.getTime(), timeZone)} · ${timeZoneLabel(timeZone)}`;
}

/** `<Name>, <Role> · <time>`; an automatic source is named by what it is. */
export function entryMeta(
  e: AuditEntryView,
  now: Date,
  timeZone: string,
): string {
  return `${entryWho(e)} · ${timeText(shownAt(e), now, timeZone)}`;
}

export function entryWho(e: AuditEntryView): string {
  if (e.source === "Hum") return t("mobile.audit.model.entryWho");
  if (e.source !== "Person")
    return [auditSourceName(e.source), e.actorName].filter(Boolean).join(" · ");
  const role = roleText(e);
  return role ? `${e.actorName}, ${role}` : e.actorName;
}

const weekday = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short" }).format(at);

/** `Today · Wed 2 Dec`, or `Tue 1 Dec`. */
export function dayHeader(iso: string, now: Date, timeZone: string): string {
  const at = new Date(iso);
  const day = `${weekday(at, timeZone)} ${whenParts(iso, now, timeZone).day}`;
  return siteDay(at, timeZone, now).kind === "today"
    ? `${trail.today} · ${day}`
    : day;
}

export type TrailRow =
  | { kind: "day"; key: string; title: string }
  | { kind: "entry"; key: string; entry: AuditEntryView };

/** Entries under day headers, in the order the server sent them. */
export function trailRows(
  entries: readonly AuditEntryView[],
  now: Date,
  timeZone: string,
): TrailRow[] {
  const rows: TrailRow[] = [];
  let last: string | null = null;
  for (const e of entries) {
    const title = dayHeader(shownAt(e), now, timeZone);
    if (title !== last) {
      rows.push({ kind: "day", key: `day:${title}:${e.id}`, title });
      last = title;
    }
    rows.push({ kind: "entry", key: e.id, entry: e });
  }
  return rows;
}

export function auditFieldHasBefore(
  field: AuditField,
  clash: boolean,
): boolean {
  return clash || (field.before !== null && field.before !== "");
}

/** A row shows two fields, then `+N more fields · <next>`. */
export function shownFields(
  fields: readonly AuditField[],
  max = 2,
): { shown: AuditField[]; more: { count: number; first: string } | null } {
  const shown = fields.slice(0, max);
  const rest = fields.slice(max);
  return {
    shown,
    more: rest[0] ? { count: rest.length, first: rest[0].name } : null,
  };
}

/** Long values show 3 lines until the person asks for the rest. */
export const LONG_VALUE = 140;

export interface KindChip {
  value: string | null;
  label: string;
  /** None until Hum has said how many. */
  count: number | null;
}

/** `All 86` first, then every kind for the record type, `0` included. */
export function kindChips(
  table: RecordTable,
  counts: Record<string, number> | null,
  all: number | null,
  comments?: number,
): KindChip[] {
  const kinds = activityKinds(table);
  return [
    { value: null, label: t("mobile.audit.model.kindChips.label"), count: all },
    ...kinds.map((k) => ({
      value: k,
      label: auditActivityName(k),
      count:
        k === "Comments" && comments !== undefined
          ? comments
          : counts && (counts[k] ?? 0),
    })),
  ];
}

function trailTotal(
  shown: Trail | null,
  filtered: boolean,
  cachedAll: Trail | null,
): number | null {
  if (!shown || (cachedAll && cachedAll.loadedAt > shown.loadedAt))
    return cachedAll?.total ?? null;
  if (!filtered) return shown.total;
  const counts = Object.values(shown.activityCounts);
  return counts.length > 0
    ? counts.reduce((total, count) => total + count, 0)
    : (cachedAll?.total ?? null);
}

/** Every change and comment on a record, or null until Hum has said how many changes. */
export function recordActivityTotal(
  shown: Trail | null,
  filtered: boolean,
  cachedAll: Trail | null,
  comments = 0,
): number | null {
  const changes = trailTotal(shown, filtered, cachedAll);
  return changes === null ? null : changes + comments;
}

/** A selected kind the record type doesn't have falls back to All. */
export function validKind(
  table: RecordTable,
  kind: string | null,
): string | null {
  return kind !== null && activityKinds(table).includes(kind) ? kind : null;
}

/** HH:MM in the site's time zone, for `as of` and `loaded at`. */
export function clockText(at: number, timeZone: string): string {
  return whenParts(new Date(at).toISOString(), new Date(at), timeZone).time;
}
