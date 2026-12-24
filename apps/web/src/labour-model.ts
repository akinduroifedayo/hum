import { t as sessionText } from "@hum/i18n/session";
import { t } from "@hum/i18n/web";
import {
  inRoleOrder,
  type LabourRateTarget,
  type LabourSetting,
  type LabourSettingInput,
  mayHere,
  type OtherCostCategoryInput,
  parseLabourRateInput,
  roleName,
  type Session,
  type TimeCategoryInput,
} from "@hum/session";
import type {
  LabourPerson,
  LabourRate,
  SiteLabour,
  TimeSheetScope,
} from "./labour-api.ts";

export function labourPermissions(
  session: Session,
  data: SiteLabour | null,
  online: boolean,
) {
  const read = mayHere(session, "seeLabourCost");
  const admin =
    read && mayHere(session, "setLabourRates") && data?.may_edit === true;
  return {
    read,
    admin,
    edit: admin && online,
    export: read && data !== null && online,
  };
}

/** The roster's Role words: a member's site roles in spec order, or Guest. */
export function rosterRole(person: LabourPerson): string {
  if (person.guest) return t("web.labour.roleGuest");
  return inRoleOrder(person.roles)
    .map(roleName)
    .join(sessionText("session.spoken.separator"));
}

export function rateDates(
  ratesByLatestDateAndWrite: readonly LabourRate[],
  target: LabourRateTarget,
  today: string,
) {
  const rows = ratesByLatestDateAndWrite.filter(
    (row) =>
      row.kind === target.kind &&
      (target.kind !== "person" || row.person_id === target.person_id),
  );
  return {
    current: rows.find((row) => row.from <= today),
    next: rows.findLast(
      (row, index) => row.from > today && rows[index - 1]?.from !== row.from,
    ),
  };
}

export function personRates(
  rates: readonly LabourRate[],
  person: LabourPerson,
  today: string,
) {
  const own = rateDates(
    rates,
    { kind: "person", person_id: person.person_id },
    today,
  );
  const fallback = rateDates(
    rates,
    { kind: person.guest ? "guest_default" : "site_default" },
    today,
  );
  const usesDefault = own.current?.rate == null;
  const defaultChangesFirst =
    usesDefault &&
    fallback.next &&
    (!own.next || fallback.next.from < own.next.from);
  return {
    current: usesDefault ? fallback.current : own.current,
    next: defaultChangesFirst ? fallback.next : own.next,
    usesDefault,
  };
}

export function categoryInput(category: {
  key: string;
  name: string;
  retired_at: string | null;
}): OtherCostCategoryInput {
  return {
    key: category.key,
    name: category.name,
    retired: category.retired_at !== null,
  };
}

export function labourInput(
  setting: LabourSetting,
  changes: { open?: boolean; category?: TimeCategoryInput },
): LabourSettingInput {
  const category = changes.category;
  const categories = setting.categories.map((row) =>
    row.key === category?.key
      ? category
      : { ...categoryInput(row), multiplier: row.multiplier },
  );
  if (category?.key === null) categories.push(category);
  return {
    version: setting.version,
    labour_cost_open: changes.open ?? setting.labour_cost_open,
    categories,
  };
}

function dayTime(day: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return NaN;
  const time = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(day)
    ? time
    : NaN;
}

export function validPeriod({
  from,
  to,
}: Pick<TimeSheetScope, "from" | "to">): boolean {
  const distance = dayTime(to) - dayTime(from);
  return distance >= 0 && distance <= 366 * 86_400_000;
}

export function calendarWeekEnding(today: string): string {
  return new Date(dayTime(today) - 6 * 86_400_000).toISOString().slice(0, 10);
}

/** Whether an open labour edit or export differs from what it opened with (#669). */
export function draftChanged(opened: unknown, current: unknown): boolean {
  if (opened === current) return false;
  if (
    typeof opened !== "object" ||
    typeof current !== "object" ||
    opened === null ||
    current === null ||
    Array.isArray(opened) !== Array.isArray(current)
  )
    return true;
  const was = opened as Record<string, unknown>;
  const now = current as Record<string, unknown>;
  const keys = new Set([...Object.keys(was), ...Object.keys(now)]);
  for (const key of keys) if (draftChanged(was[key], now[key])) return true;
  return false;
}

export type WrongField = "rate" | "from" | "name" | "multiplier";

/**
 * The field of a labour dialog that a refused save is about, so its sentence
 * sits under it. `null` leaves the answer to the dialog's foot.
 */
export function wrongField(
  issue: string,
  draft:
    | { kind: "rate"; target: LabourRateTarget; rate: string; clear: boolean }
    | { kind: "time" | "other"; category: { name: string } },
): WrongField | null {
  if (draft.kind === "rate") {
    if (issue === "labour_rate_backdated") return "from";
    if (issue !== "rate") return null;
    // Asked with a day that is always one, only the rate can be refused.
    return parseLabourRateInput({
      target: draft.target,
      rate: draft.clear ? null : draft.rate.trim(),
      from: "2000-01-01",
    })
      ? "from"
      : "rate";
  }
  if (issue.endsWith("_category_name_taken")) return "name";
  if (issue !== "invalid") return null;
  const name = draft.category.name.trim();
  return draft.kind === "time" && name && name.length <= 120
    ? "multiplier"
    : "name";
}

/** Whether a refusal means the person may no longer do this here (#411 rule). */
export function announcesLostAccess(error: string) {
  return (
    error === "signed_out" ||
    error === "session_ended" ||
    error === "role_refused" ||
    error === "labour_rate_role_refused" ||
    error === "not_found" ||
    error === "401" ||
    error === "403" ||
    error === "404"
  );
}

export function errorCode(error: { error: string; status?: number }): string {
  return error.error === "server_error" ? String(error.status) : error.error;
}
