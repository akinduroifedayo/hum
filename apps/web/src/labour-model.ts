import {
  type LabourRateTarget,
  type LabourSetting,
  type LabourSettingInput,
  mayHere,
  type OtherCostCategoryInput,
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
