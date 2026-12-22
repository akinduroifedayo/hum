import { isObject } from "./parse.ts";
import { reportFilterFields, reportFilterValue } from "./report-pages.ts";
import {
  exactly,
  inField,
  NO_CREW,
  oneOf,
  ReportProblem,
  uuidOf,
} from "./report-parse.ts";

export const homeFilterFields = [...reportFilterFields, "plan"] as const;
export type HomeFilterField = (typeof homeFilterFields)[number];

type PerField<T> = Readonly<Partial<Record<HomeFilterField, T>>>;

/** What a person filters their Home by at one site; a field left out filters nothing. */
export type HomeFilters = PerField<string>;
/** New values for some fields; null clears one. */
export type HomeFilterChanges = PerField<string | null>;

/** Where one of a pin's filters comes from, when not from what it was made of. */
export type HomePinFilterRule =
  | { readonly from: "home" }
  | { readonly from: "own"; readonly value: string | null };
export type HomePinFilters = PerField<HomePinFilterRule>;
/** New rules for some fields; null goes back to what the pin was made of. */
export type HomePinFilterChanges = PerField<HomePinFilterRule | null>;

/** One filter as it applies now, and who set it. */
export interface EffectiveHomeFilter {
  field: HomeFilterField;
  from: "home" | "own" | "source";
  value: string | null;
}

/** The fields that are set, always in the same order. */
export const homeFilterEntries = <T extends string | object>(
  values: PerField<T | null>,
): [HomeFilterField, T][] =>
  homeFilterFields.flatMap((field): [HomeFilterField, T][] => {
    const value = values[field];
    return value === undefined || value === null ? [] : [[field, value]];
  });

export const changeHomeFilters = (
  filters: HomeFilters,
  changes: HomeFilterChanges,
): HomeFilters =>
  Object.fromEntries(homeFilterEntries<string>({ ...filters, ...changes }));

/** The values some rules set themselves, by field. */
export const ownHomeFilters = (
  rules: HomePinFilterChanges,
): HomeFilterChanges =>
  Object.fromEntries(
    homeFilterEntries<HomePinFilterRule>(rules).flatMap(
      ([field, rule]): [HomeFilterField, string | null][] =>
        rule.from === "own" ? [[field, rule.value]] : [],
    ),
  );

/** The records some filters name; a priority, or `none`, names none. */
export const homeFilterRecords = (
  filters: HomeFilterChanges,
): { field: Exclude<HomeFilterField, "priority">; id: string }[] =>
  homeFilterEntries<string>(filters).flatMap(([field, id]) =>
    field === "priority" || id === NO_CREW ? [] : [{ field, id }],
  );

function perField<T>(
  value: unknown,
  read: (field: HomeFilterField, value: unknown) => T,
): PerField<T> {
  if (!isObject(value)) throw new ReportProblem("filters");
  return Object.fromEntries(
    Object.entries(value).map(([key, each]): [HomeFilterField, T] => {
      const field = oneOf(key, homeFilterFields, "filters");
      return [field, read(field, each)];
    }),
  );
}

const filtersIn = (body: unknown) =>
  exactly(body, ["filters"], "filters").filters;

const filterValue = (field: HomeFilterField, value: unknown): string =>
  field === "plan"
    ? uuidOf(value, "filters")
    : inField("filters", () => reportFilterValue(field, value));

export const parseHomeFilters = (body: unknown): HomeFilters =>
  perField(filtersIn(body), filterValue);

export const parseHomeFilterChanges = (body: unknown): HomeFilterChanges =>
  perField(filtersIn(body), (field, value) =>
    value === null ? null : filterValue(field, value),
  );

function ruleOf(value: unknown): HomePinFilterRule {
  if (isObject(value) && value.from === "home") {
    exactly(value, ["from"], "filters");
    return { from: "home" };
  }
  const given = exactly(value, ["from", "value"], "filters");
  if (
    given.from !== "own" ||
    (given.value !== null && typeof given.value !== "string")
  )
    throw new ReportProblem("filters");
  return { from: "own", value: given.value };
}

/** Rules in themselves; the pin they are on settles which fields and values fit. */
export const parseHomePinFilters = (value: unknown): HomePinFilters =>
  perField(value, (_, rule) => ruleOf(rule));

export const parseHomePinFilterChanges = (
  body: unknown,
): HomePinFilterChanges =>
  perField(filtersIn(body), (_, rule) => (rule === null ? null : ruleOf(rule)));
