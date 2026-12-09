import {
  isRate,
  isRole,
  type LabourRateInput,
  type LabourRateTarget,
  type LabourSetting,
  type LabourSettingInput,
  type OtherCostCategories,
  type OtherCostCategoryInput,
  parseLabourSetting,
  parseOtherCostCategories,
  type RateSource,
  type Role,
} from "@hum/session";
import { createCaller, type Fetch, humFetch, type Result } from "./api-call.ts";

export interface LabourPerson {
  person_id: string;
  name: string;
  guest: boolean;
  /** The person's roles at the site, none for a guest. */
  roles: Role[];
  rate: string;
  source: RateSource;
}

export interface LabourRate {
  kind: LabourRateTarget["kind"];
  person_id: string | null;
  rate: string | null;
  from: string;
}

export interface SiteLabour {
  currency: string;
  time_zone: string;
  setting: LabourSetting;
  people: LabourPerson[];
  rates: LabourRate[];
  may_edit: boolean;
}

export interface TimeSheetScope {
  from: string;
  to: string;
  person: string | null;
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
type LabourError = { error: (typeof errors)[number] };
type LabourResult<T> = Result<T, LabourError>;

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
    // An older server sends no roles; the roster then shows none.
    roles: Array.isArray(value.roles)
      ? value.roles.filter(
          (role): role is Role => typeof role === "string" && isRole(role),
        )
      : [],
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

function readSite(value: unknown): SiteLabour {
  if (
    !object(value) ||
    typeof value.currency !== "string" ||
    typeof value.time_zone !== "string" ||
    typeof value.may_edit !== "boolean" ||
    !Array.isArray(value.people) ||
    !Array.isArray(value.rates) ||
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

function readOther(value: unknown): OtherCostCategories {
  const categories = parseOtherCostCategories(value);
  if (!object(value) || !Number.isInteger(value.version) || !categories)
    throw new Error();
  return categories;
}

function timeSheetQuery({ from, to, person }: TimeSheetScope) {
  const query = new URLSearchParams({ from, to });
  if (person !== null) query.set("person", person);
  return query;
}

function readCount(value: unknown): number {
  if (
    !object(value) ||
    typeof value.entries !== "number" ||
    !Number.isInteger(value.entries) ||
    value.entries < 0
  )
    throw new Error();
  return value.entries;
}

export function createLabourApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, readError);
  const sitePath = (site: string) => `/api/sites/${encodeURIComponent(site)}`;
  return {
    read(site: string, signal: AbortSignal) {
      return call(
        `${sitePath(site)}/labour`,
        { method: "GET", signal },
        readSite,
      );
    },
    save(site: string, body: LabourSettingInput, signal: AbortSignal) {
      return call(
        `${sitePath(site)}/labour`,
        { method: "PUT", body, signal },
        readSite,
      );
    },
    rate(site: string, body: LabourRateInput, signal: AbortSignal) {
      return call(
        `${sitePath(site)}/labour-rates`,
        { method: "POST", body, signal },
        readSite,
      );
    },
    readOther(site: string, signal: AbortSignal) {
      return call(
        `${sitePath(site)}/other-cost-categories`,
        { method: "GET", signal },
        readOther,
      );
    },
    saveOther(
      site: string,
      body: { version: number; categories: OtherCostCategoryInput[] },
      signal: AbortSignal,
    ) {
      return call(
        `${sitePath(site)}/other-cost-categories`,
        { method: "PUT", body, signal },
        readOther,
      );
    },
    /** How many entries the time sheet for this scope holds (rule 9). */
    timeSheetCount(site: string, scope: TimeSheetScope, signal: AbortSignal) {
      return call(
        `/api/sites/${encodeURIComponent(site)}/time-sheet/count?${timeSheetQuery(scope)}`,
        { method: "GET", signal },
        readCount,
      );
    },
    async timeSheet(
      site: string,
      scope: TimeSheetScope,
      signal: AbortSignal,
    ): Promise<LabourResult<{ blob: Blob; name: string; empty: boolean }>> {
      const { from, to } = scope;
      try {
        const response = await fetchImpl(
          `/api/sites/${encodeURIComponent(site)}/time-sheet?${timeSheetQuery(scope)}`,
          {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            signal,
          },
        );
        const fallback = {
          error: "server_error",
          status: response.status,
        } as const;
        if (!response.ok) {
          const body: unknown = await response.json().catch(() => null);
          return { ok: false, error: readError(body) ?? fallback };
        }
        if (
          !/^text\/csv(?:\s*;|$)/i.test(
            response.headers.get("Content-Type") ?? "",
          )
        )
          return { ok: false, error: fallback };
        const blob = await response.blob();
        const maxCsvHeaderBytes = 8192;
        const prefix = await blob.slice(0, maxCsvHeaderBytes).text();
        const headerEnd = prefix.indexOf("\r\n");
        if (headerEnd < 0) return { ok: false, error: fallback };
        const headerOnly =
          blob.size <= maxCsvHeaderBytes && prefix.length === headerEnd + 2;
        return {
          ok: true,
          value: {
            blob,
            name: `hum-time-sheet-${from}-${to}.csv`,
            empty: headerOnly,
          },
        };
      } catch {
        return { ok: false, error: { error: "no_connection" } };
      }
    },
  };
}
