import {
  isRate,
  type LabourRateInput,
  type LabourRateTarget,
  type LabourSetting,
  type LabourSettingInput,
  type OtherCostCategories,
  type OtherCostCategoryInput,
  parseLabourSetting,
  parseOtherCostCategories,
  type RateSource,
  type TimeCategoryInput,
} from "@hum/session";
import {
  type Answer,
  type ApiOptions,
  apiCaller,
  type Fetch,
} from "../auth/api.ts";
import { credentialFetch, devBuild, humFetch } from "../auth/server.ts";

export interface LabourPerson {
  person_id: string;
  name: string;
  guest: boolean;
  rate: string;
  source: RateSource;
}

export interface LabourRate {
  kind: LabourRateTarget["kind"];
  person_id: string | null;
  rate: string | null;
  from: string;
}

/** `GET /api/sites/:siteId/labour`, as the web reads it (#583). */
export interface SiteLabour {
  currency: string;
  time_zone: string;
  setting: LabourSetting;
  people: LabourPerson[];
  rates: LabourRate[];
  may_edit: boolean;
}

const errors = [
  "signed_out",
  "session_ended",
  "not_found",
  "role_refused",
  "bad_request",
  "labour_changed",
  "labour_rate_backdated",
  "labour_rate_person_invalid",
  "labour_rate_role_refused",
  "invalid",
  "time_category_name_taken",
  "time_category_normal_kept",
  "time_category_kept",
  "other_cost_categories_changed",
  "other_cost_categories_none_live",
  "other_cost_category_name_taken",
  "other_cost_category_kept",
] as const;
export type LabourError = { error: (typeof errors)[number] };
export type LabourAnswer = Answer<SiteLabour, LabourError>;
export type OtherCostAnswer = Answer<OtherCostCategories, LabourError>;

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readError(value: unknown): LabourError | null {
  const code = object(value) && errors.find((key) => key === value.error);
  return code ? { error: code } : null;
}

function rateSource(value: unknown): value is RateSource {
  return (
    value === "person" ||
    value === "guest" ||
    value === "site_default" ||
    value === "guest_default" ||
    value === "none"
  );
}

function readPerson(value: unknown): LabourPerson {
  if (
    !object(value) ||
    typeof value.person_id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.guest !== "boolean" ||
    !isRate(value.rate) ||
    !rateSource(value.source)
  )
    throw new Error();
  return {
    person_id: value.person_id,
    name: value.name,
    guest: value.guest,
    rate: value.rate,
    source: value.source,
  };
}

function readRate(value: unknown): LabourRate {
  if (!object(value)) throw new Error();
  const { kind, person_id, rate, from } = value;
  if (
    (kind !== "person" &&
      kind !== "site_default" &&
      kind !== "guest_default") ||
    (kind === "person" ? typeof person_id !== "string" : person_id !== null) ||
    (rate !== null && !isRate(rate)) ||
    typeof from !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(from)
  )
    throw new Error();
  return {
    kind,
    person_id: typeof person_id === "string" ? person_id : null,
    rate,
    from,
  };
}

/** Throws on a body that doesn't read: the caller answers `unreachable`. */
export function parseSiteLabour(value: unknown): SiteLabour {
  if (
    !object(value) ||
    typeof value.currency !== "string" ||
    typeof value.time_zone !== "string" ||
    typeof value.may_edit !== "boolean" ||
    !Array.isArray(value.people) ||
    !Array.isArray(value.rates) ||
    // The version is what a save sends back (rule 7), so it must be there.
    !object(value.setting) ||
    !Number.isInteger(value.setting.version) ||
    typeof value.setting.labour_cost_open !== "boolean"
  )
    throw new Error();
  const setting = parseLabourSetting(value.setting);
  if (!setting) throw new Error();
  return {
    currency: value.currency,
    time_zone: value.time_zone,
    setting,
    people: value.people.map(readPerson),
    rates: value.rates.map(readRate),
    may_edit: value.may_edit,
  };
}

/** `GET /api/sites/:siteId/other-cost-categories`, as the web reads it. */
export function parseOtherCategories(value: unknown): OtherCostCategories {
  const categories = parseOtherCostCategories(value);
  if (!object(value) || !Number.isInteger(value.version) || !categories)
    throw new Error();
  return categories;
}

/**
 * The whole list an Admin saves, as web `labourInput` builds it: every saved
 * category kept (none is ever removed), the edited one swapped in or a new
 * one added, at the version the editor opened with.
 */
export function labourSettingInput(
  setting: LabourSetting,
  changes: { open?: boolean; category?: TimeCategoryInput },
): LabourSettingInput {
  const { category } = changes;
  const categories = setting.categories.map((row) =>
    row.key === category?.key
      ? category
      : {
          key: row.key,
          name: row.name,
          multiplier: row.multiplier,
          retired: row.retired_at !== null,
        },
  );
  if (category && category.key === null) categories.push(category);
  return {
    version: setting.version,
    labour_cost_open: changes.open ?? setting.labour_cost_open,
    categories,
  };
}

/** The same for other-cost categories (rule 5). */
export function otherCategoriesInput(
  other: OtherCostCategories,
  category: OtherCostCategoryInput,
): { version: number; categories: OtherCostCategoryInput[] } {
  const categories = other.categories.map((row) =>
    row.key === category.key
      ? category
      : { key: row.key, name: row.name, retired: row.retired_at !== null },
  );
  if (category.key === null) categories.push(category);
  return { version: other.version, categories };
}

/** One person, or everyone (`person: null`), over site-local days. */
export interface TimeSheetScope {
  from: string;
  /** Inclusive. */
  to: string;
  person: string | null;
}

/** The server's own limit (`parseCostPeriod`). */
export const MAX_TIME_SHEET_DAYS = 366;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function dayMs(day: string): number {
  if (!DAY.test(day)) return Number.NaN;
  const ms = Date.parse(`${day}T00:00:00Z`);
  // Reject days that roll over, like 2026-02-30.
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(day)
    ? ms
    : Number.NaN;
}

/**
 * The `?from&to[&person]` query for a scope, or null when the server would
 * answer `bad_request`: a day that doesn't read, an end before the start,
 * more than 366 days, or a person id that isn't one.
 */
export function timeSheetQuery(scope: TimeSheetScope): string | null {
  const start = dayMs(scope.from);
  const end = dayMs(scope.to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
    return null;
  if (end - start > MAX_TIME_SHEET_DAYS * 86_400_000) return null;
  if (scope.person !== null && !ID.test(scope.person)) return null;
  const query = new URLSearchParams({ from: scope.from, to: scope.to });
  if (scope.person !== null) query.set("person", scope.person);
  return `?${query}`;
}

/** Only `text/csv` (with or without parameters) is a time sheet. */
export function isCsvType(contentType: string | null): boolean {
  return /^text\/csv(?:\s*;|$)/i.test(contentType ?? "");
}

/** A CSV with its header row and nothing else: no entries in scope. */
export function headerOnly(csv: string): boolean {
  const end = csv.indexOf("\r\n");
  return end >= 0 && csv.length === end + 2;
}

export type TimeSheetAnswer = Answer<
  { csv: string; name: string; empty: boolean },
  LabourError
>;

/** A whole site's year of entries takes longer than a page to arrive. */
const FILE_TIMEOUT_MS = 60_000;

/**
 * A site's labour rates from a phone (#416). Online only: the answer stays
 * in the screen's memory and nothing here is queued or cached.
 */
export interface LabourApi {
  read(siteId: string): Promise<LabourAnswer>;
  rate(siteId: string, body: LabourRateInput): Promise<LabourAnswer>;
  /** `PUT …/labour`: visibility and time categories (Admin, rules 2 and 7). */
  save(siteId: string, body: LabourSettingInput): Promise<LabourAnswer>;
  readOther(siteId: string): Promise<OtherCostAnswer>;
  /** `PUT …/other-cost-categories` (Admin, rule 5). */
  saveOther(
    siteId: string,
    body: { version: number; categories: OtherCostCategoryInput[] },
  ): Promise<OtherCostAnswer>;
  /**
   * `GET /api/sites/:siteId/time-sheet` (rule 9, Managers and Admins). The
   * CSV is returned in memory only; the caller shares it and lets it go.
   */
  timeSheet(siteId: string, scope: TimeSheetScope): Promise<TimeSheetAnswer>;
}

export function labourApi(
  baseUrl: string,
  token: string,
  options: ApiOptions = {},
): LabourApi {
  const call = apiCaller(baseUrl, readError, options);
  const send: Fetch = credentialFetch(
    baseUrl,
    devBuild,
    options.fetch ?? humFetch,
  );
  const path = (siteId: string, rest: string) =>
    `/api/sites/${encodeURIComponent(siteId)}/${rest}`;
  return {
    timeSheet: async (siteId, scope) => {
      const query = timeSheetQuery(scope);
      if (!query) return { kind: "refused", error: { error: "bad_request" } };
      const abort = new AbortController();
      const timer = setTimeout(
        () => abort.abort(),
        options.timeoutMs ?? FILE_TIMEOUT_MS,
      );
      try {
        const res = await send(
          `${baseUrl}${path(siteId, "time-sheet")}${query}`,
          {
            method: "GET",
            signal: abort.signal,
            headers: {
              accept: "text/csv, application/json",
              // i18n-ignore: HTTP authorization scheme
              authorization: `Bearer ${token}`,
            },
          },
        );
        if (!res.ok) {
          const body: unknown = await res.json().catch(() => undefined);
          const error = res.status < 500 ? readError(body) : null;
          return error ? { kind: "refused", error } : { kind: "unreachable" };
        }
        if (!isCsvType(res.headers.get("content-type")))
          return { kind: "unreachable" };
        const csv = await res.text();
        if (csv.indexOf("\r\n") < 0) return { kind: "unreachable" };
        return {
          kind: "ok",
          value: {
            csv,
            name: `hum-time-sheet-${scope.from}-${scope.to}.csv`,
            empty: headerOnly(csv),
          },
        };
      } catch {
        return { kind: "unreachable" };
      } finally {
        clearTimeout(timer);
      }
    },
    read: (siteId) =>
      call(
        path(siteId, "labour"),
        { method: "GET", secret: true, token },
        parseSiteLabour,
      ),
    rate: (siteId, body) =>
      call(
        path(siteId, "labour-rates"),
        { method: "POST", secret: true, token, body },
        parseSiteLabour,
      ),
    save: (siteId, body) =>
      call(
        path(siteId, "labour"),
        { method: "PUT", secret: true, token, body },
        parseSiteLabour,
      ),
    readOther: (siteId) =>
      call(
        path(siteId, "other-cost-categories"),
        { method: "GET", secret: true, token },
        parseOtherCategories,
      ),
    saveOther: (siteId, body) =>
      call(
        path(siteId, "other-cost-categories"),
        { method: "PUT", secret: true, token, body },
        parseOtherCategories,
      ),
  };
}

/** The rate that applies after today for a target, if one is scheduled. */
export function nextRate(
  labour: SiteLabour,
  target: LabourRateTarget,
  today: string,
): LabourRate | null {
  const id = target.kind === "person" ? target.person_id : null;
  return (
    labour.rates
      .filter(
        (r) => r.kind === target.kind && r.person_id === id && r.from > today,
      )
      .sort((a, b) => a.from.localeCompare(b.from))[0] ?? null
  );
}

/** The current default for a kind: the newest row from today or earlier. */
export function currentDefault(
  labour: SiteLabour,
  kind: "site_default" | "guest_default",
  today: string,
): string | null {
  const row = labour.rates
    .filter((r) => r.kind === kind && r.from <= today)
    .sort((a, b) => b.from.localeCompare(a.from))[0];
  return row?.rate ?? null;
}
