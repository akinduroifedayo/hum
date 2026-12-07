import { t } from "@hum/i18n/mobile";
import {
  currencyForLocale,
  DEFAULT_UNITS,
  normaliseEmail,
  normaliseSiteCode,
  SETUP_STEPS,
  type SetupField,
  type SetupProblem,
  type SetupRequest,
  setupProblem,
  UNITS,
  type Units,
} from "@hum/session";
import type { NativePlatform } from "@hum/tokens";
import { firstRun } from "./copy.ts";
import type { FirstRunStep } from "./machine.ts";

/** The three first-run screens' fields, as typed. */
export interface FirstRunForm {
  organisation: string;
  units: Units;
  name: string;
  email: string;
  password: string;
  siteName: string;
  siteCode: string;
  timeZone: string;
  currency: string;
}

/** Time zone and currency from the phone's settings; empty when it names none. */
export function phoneDefaults(
  resolved: {
    timeZone?: string;
    locale?: string;
  } = Intl.DateTimeFormat().resolvedOptions(),
): { timeZone: string; currency: string } {
  return {
    timeZone: resolved.timeZone ?? "",
    currency: currencyForLocale(resolved.locale ?? "") ?? "",
  };
}

/** Step 1's `US | Metric` segments, in order. */
export const unitChoices = UNITS.map((value) => ({
  value,
  label: firstRun.unitNames[value],
}));

export function emptyForm(): FirstRunForm {
  return {
    organisation: "",
    units: DEFAULT_UNITS,
    name: "",
    email: "",
    password: "",
    siteName: "",
    siteCode: "",
    ...phoneDefaults(),
  };
}

export function setupRequest(
  form: FirstRunForm,
  deviceId: string,
): SetupRequest {
  return {
    organisation: { name: form.organisation.trim(), units: form.units },
    admin: {
      name: form.name.trim(),
      email: normaliseEmail(form.email),
      password: form.password,
    },
    site: {
      name: form.siteName.trim(),
      code: normaliseSiteCode(form.siteCode),
      time_zone: form.timeZone.trim(),
      currency: form.currency.trim().toUpperCase(),
    },
    client: "phone",
    device_id: deviceId,
  };
}

/** iOS's inline row takes the bare example, as `For example, …` clips beside its 84pt label. */
export function siteNamePlaceholder(platform: NativePlatform): string {
  return platform === "ios"
    ? firstRun.siteNameInlinePlaceholder
    : firstRun.siteNamePlaceholder;
}

/** The step a field is on. Fields no step shows (client, device id) belong to the last. */
export function stepOf(field: SetupField): FirstRunStep {
  const i = SETUP_STEPS.findIndex((fields) => fields.includes(field));
  return (i === -1 ? 2 : i) as FirstRunStep;
}

export interface FieldProblem {
  field: SetupField;
  text: string;
}

/**
 * The first problem on this step or an earlier one, or null when the person
 * may go on. Later steps' empty fields don't count yet.
 */
export function stepProblem(
  form: FirstRunForm,
  step: FirstRunStep,
): FieldProblem | null {
  const found = setupProblem(setupRequest(form, ""));
  if (!found || stepOf(found.field) > step) return null;
  return { field: found.field, text: problemText(found.field, found.problem) };
}

export function problemText(field: SetupField, problem: SetupProblem): string {
  const p = firstRun.problems;
  switch (problem) {
    case "blank":
      return p.blank[field as keyof typeof p.blank] ?? p.failed;
    case "too_long":
      return p.tooLong;
    case "bad_email":
      return p.badEmail;
    case "password_too_short":
      return p.passwordTooShort;
    case "password_too_long":
      return p.passwordTooLong;
    case "password_leaked":
      return p.passwordLeaked;
    case "bad_code":
      return p.badCode;
    case "bad_time_zone":
      return p.badTimeZone;
    case "bad_currency":
      return p.badCurrency;
    case "bad_units":
      return p.badUnits;
    case "bad_client":
    case "bad_device_id":
      return p.failed;
  }
}

/**
 * The time zone in plain words first, as DESIGN.md asks: `Central Time
 * (Chicago)`, `Mountain Time (Edmonton)`. The country some names carry,
 * `Mountain Time (Canada)`, gives way to the city.
 */
export function timeZoneLabel(timeZone: string): string {
  // iOS can return "Central" for this zone, even with longGeneric.
  if (timeZone === "America/Chicago")
    return t("mobile.auth.first-run.timeZoneLabel");
  const city = timeZone.split("/").at(-1)?.replaceAll("_", " ") ?? timeZone;
  try {
    const name = new Intl.DateTimeFormat("en", {
      timeZone,
      timeZoneName: "longGeneric",
    })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value;
    const plain = name?.replace(/\s*\(.*\)$/, "");
    return plain && plain !== city ? `${plain} (${city})` : city;
  } catch {
    return timeZone;
  }
}

/** Every time zone and currency this phone knows, or just the current one. */
export function choices(
  kind: "timeZone" | "currency",
  current: string,
): string[] {
  const known = (() => {
    try {
      return Intl.supportedValuesOf(kind);
    } catch {
      return [];
    }
  })();
  return current && !known.includes(current) ? [current, ...known] : known;
}
