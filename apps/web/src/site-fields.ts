/** Choices for the site form's time zone and currency fields. */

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
      label: id.includes("/") ? `${generic} (${city(id)})` : generic || id,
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

/** A currency's name in running text, like `US dollar` or `euro`. */
function currencyName(code: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: code,
    currencyDisplay: "name",
    maximumFractionDigits: 0,
  })
    .formatToParts(1)
    .filter((part) => part.type === "currency")
    .map((part) => part.value)
    .join("")
    .trim();
}

/** Each currency in sentence case, then its code, like `US dollar (USD)`. */
export function currencyOptions(
  codes: readonly string[],
  locale: string,
): CurrencyOption[] {
  return codes.map((code) => {
    const name = currencyName(code, locale);
    if (!name || name === code) return { code, label: code };
    const sentence = name[0]?.toLocaleUpperCase(locale) + name.slice(1);
    return { code, label: `${sentence} (${code})` };
  });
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
