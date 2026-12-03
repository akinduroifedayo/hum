/** Choices for the site form's time zone and currency fields. */

import { currencyLabel } from "@hum/session";

export interface TimeZoneOption {
  id: string;
  /** Plain words first, like `Central Time (Chicago)`. */
  label: string;
  /** The IANA name and UTC offset, shown muted after the label. */
  detail: string;
}

export interface CurrencyOption {
  code: string;
  label: string;
}

/** The locale itself when Intl knows it, else English. */
export function usableLocale(locale: string): string {
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(locale)[0] ?? "en";
  } catch {
    return "en";
  }
}

function zoneName(
  id: string,
  locale: string,
  style: "longGeneric" | "longOffset",
  at: Date,
): string {
  return (
    new Intl.DateTimeFormat(locale, { timeZone: id, timeZoneName: style })
      .formatToParts(at)
      .find((part) => part.type === "timeZoneName")?.value ?? ""
  );
}

/**
 * `Mountain Time (Edmonton)`: the generic name with the city after it. Some
 * engines name a region inside the generic name (`Mountain Time (Canada)`);
 * the city already says where, so that part goes.
 */
export function plainZoneLabel(generic: string, id: string): string {
  if (!id.includes("/")) return generic || id;
  const name = generic.replace(/\s*\([^)]*\)$/, "");
  return `${name} (${city(id)})`;
}

function city(id: string): string {
  return (id.split("/").at(-1) ?? id).replaceAll("_", " ");
}

/** Every zone in plain words, sorted by label. Labels are unique. */
export function timeZoneOptions(
  zones: readonly string[],
  locale: string,
  at: Date = new Date(),
): TimeZoneOption[] {
  const options = [...new Set(zones)].map((id) => {
    const generic = zoneName(id, locale, "longGeneric", at);
    const offset = zoneName(id, locale, "longOffset", at).replace(
      /^GMT/,
      "UTC",
    );
    return {
      id,
      label: plainZoneLabel(generic, id),
      detail: `${id} · ${offset || "UTC"}`,
    };
  });
  const seen = new Map<string, number>();
  for (const o of options) seen.set(o.label, (seen.get(o.label) ?? 0) + 1);
  return options
    .map((o) =>
      (seen.get(o.label) ?? 0) > 1 ? { ...o, label: `${o.label}, ${o.id}` } : o,
    )
    .sort((a, b) => a.label.localeCompare(b.label, locale));
}

/** The zone a typed or picked text names, by label or IANA name. */
export function resolveTimeZone(
  text: string,
  options: readonly TimeZoneOption[],
): string | null {
  const wanted = text.trim().toLowerCase();
  if (wanted === "") return null;
  return (
    options.find(
      (o) => o.label.toLowerCase() === wanted || o.id.toLowerCase() === wanted,
    )?.id ?? null
  );
}

export function timeZoneLabel(
  id: string,
  options: readonly TimeZoneOption[],
): string {
  return options.find((o) => o.id === id)?.label ?? id;
}

export function currencyOptions(
  codes: readonly string[],
  locale: string,
): CurrencyOption[] {
  return codes.map((code) => ({ code, label: currencyLabel(code, locale) }));
}

/** A currency as the site form and Sites panel show it: `USD — US dollar`. */
export function currencyText(code: string, locale: string): string {
  const label = currencyLabel(code, locale);
  const suffix = ` (${code})`;
  return label.endsWith(suffix)
    ? `${code} — ${label.slice(0, -suffix.length)}`
    : code;
}

export interface SiteChoices {
  timeZones: readonly TimeZoneOption[];
  currencies: readonly CurrencyOption[];
}

/** Every zone and currency Intl knows, plus the starting ones if it doesn't list them. */
export function siteChoices(
  locale: string,
  start: { timeZone: string; currency: string },
): SiteChoices {
  const zones = Intl.supportedValuesOf("timeZone");
  const codes = Intl.supportedValuesOf("currency");
  return {
    timeZones: timeZoneOptions(
      start.timeZone && !zones.includes(start.timeZone)
        ? [...zones, start.timeZone]
        : zones,
      locale,
    ),
    currencies: currencyOptions(
      start.currency && !codes.includes(start.currency)
        ? [start.currency, ...codes]
        : codes,
      locale,
    ),
  };
}
