import {
  base64Chars,
  MAX_DRAFT_PHOTO_BYTES,
  MAX_DRAFT_RECORDING_BYTES,
} from "./close-out-draft.ts";
import { MAX_NAMEPLATE_PHOTO_CHARS } from "./nameplate.ts";
import { bool, isObject, SessionViewError, str } from "./parse.ts";

export const aiFeatures = [
  "structured_close_out",
  "ask_hum",
  "triage_suggestions",
  "pm_drafts",
  "week_drafts",
  "purchase_suggestions",
  "nameplate_reading",
] as const;

export type AiFeature = (typeof aiFeatures)[number];

export interface AiSends {
  /** The payload field a feature may pass to the provider. */
  field: string;
  /** The kind of data, as the Admin reads it. */
  label: string;
  /** The longest text this field may carry; without it, the gateway's text cap. */
  max_chars?: number;
}

export const AI_FEATURES: Record<
  AiFeature,
  { label: string; sends: readonly AiSends[] }
> = {
  structured_close_out: {
    label: "Structured close-out",
    // The provider answers with the transcript (#165): Hum sends none.
    sends: [
      {
        field: "recording",
        label: "the recording",
        max_chars: base64Chars(MAX_DRAFT_RECORDING_BYTES),
      },
      {
        field: "photos",
        label: "selected close-out photo",
        max_chars: base64Chars(MAX_DRAFT_PHOTO_BYTES),
      },
      { field: "work_type", label: "work type" },
      { field: "asset", label: "asset name and type" },
      { field: "pick_lists", label: "problem, cause and remedy lists" },
      { field: "language", label: "the site's language" },
      { field: "typed", label: "close-out fields already typed" },
    ],
  },
  ask_hum: {
    label: "Ask Hum",
    sends: [
      { field: "question", label: "the question asked" },
      {
        field: "sources",
        label: "records, manual pages and readings it may cite",
      },
    ],
  },
  triage_suggestions: {
    label: "Triage suggestions",
    sends: [
      { field: "request_text", label: "request text" },
      { field: "photos", label: "request photos" },
      { field: "place", label: "asset and location" },
    ],
  },
  pm_drafts: {
    label: "PM drafts",
    sends: [
      { field: "asset_type", label: "asset type and nameplate" },
      { field: "manual_pages", label: "manual pages" },
    ],
  },
  week_drafts: {
    label: "Week drafts",
    sends: [
      { field: "due_pms", label: "PMs due" },
      { field: "open_work", label: "open work orders" },
      { field: "crew_hours", label: "crew hours available" },
    ],
  },
  purchase_suggestions: {
    label: "Purchase suggestions",
    sends: [
      { field: "parts_used", label: "parts used" },
      { field: "stock", label: "stock levels" },
      { field: "open_orders", label: "open orders" },
    ],
  },
  nameplate_reading: {
    label: "Nameplate reading",
    sends: [
      {
        field: "photo",
        label: "nameplate photo",
        max_chars: MAX_NAMEPLATE_PHOTO_CHARS,
      },
      { field: "asset_types", label: "asset type names and their fields" },
    ],
  },
};

export function isAiFeature(value: unknown): value is AiFeature {
  return (aiFeatures as readonly unknown[]).includes(value);
}

/** `on` is Hum's managed provider (Hum Cloud); `local` is self-host only. */
export const aiModes = ["on", "own_key", "own_agent", "local", "off"] as const;

export type AiMode = (typeof aiModes)[number];

/** The modes that route to a site's own choice of destination. */
export type AiSetupMode = "own_key" | "own_agent" | "local";

export const AI_MODE_LABELS: Record<AiMode, string> = {
  on: "On",
  own_key: "Own key",
  own_agent: "Own agent",
  local: "Local model",
  off: "Off",
};

export function isAiMode(value: unknown): value is AiMode {
  return (aiModes as readonly unknown[]).includes(value);
}

export function isAiSetupMode(value: unknown): value is AiSetupMode {
  return value === "own_key" || value === "own_agent" || value === "local";
}

export type AiInstall = "cloud" | "self_host";

/** A destination the installation's operator configured. Never its address. */
export interface AiProfileView {
  id: string;
  label: string;
}

export type AiUnavailable =
  /** Hum Cloud's managed provider isn't configured on this installation. */
  | "not_configured"
  /** The site's chosen destination is no longer in the installation catalog. */
  | "profile_removed"
  | "unreachable";

export type AiStatus =
  | { kind: "off" }
  | { kind: "ready"; provider: AiProfileView }
  | {
      kind: "unavailable";
      reason: AiUnavailable;
      provider: AiProfileView | null;
    };

export interface AiSettingsView {
  site_id: string;
  install: AiInstall;
  /** The settings record's version; 0 before anything was saved. */
  version: number;
  mode: AiMode;
  resume_mode: Exclude<AiMode, "off"> | null;
  status: AiStatus;
  features: Record<AiFeature, boolean>;
  /** The site's saved destination and whether a key or token is stored. */
  saved: {
    mode: AiSetupMode;
    profile: AiProfileView;
    secret: { last4: string | null } | null;
  } | null;
  catalog: {
    managed: AiProfileView | null;
    providers: AiProfileView[];
    agents: AiProfileView[];
    local_servers: AiProfileView[];
  };
}

export type AiField = "mode" | "profile_id" | "secret";

export type AiProblem = "not_available" | "required" | "too_long";

export type AiSettingsError =
  | {
      error:
        | "signed_out"
        | "session_ended"
        | "not_allowed"
        | "not_found"
        | "bad_request"
        | "settings_changed"
        | "web_only";
    }
  | { error: "invalid"; field: AiField; problem: AiProblem }
  | { error: "check_failed"; provider: string };

export interface AiProviderRequest {
  /** The version the Admin saw; a newer one answers `settings_changed`. */
  version: number;
  mode: AiMode;
  profile_id?: string;
  /** A new key or token. Left out, the saved one for the same destination stays. */
  secret?: string;
}

export const AI_SECRET_CAP = 4096;

/** The catalog list a setup mode picks from. */
export function aiChoices(
  view: AiSettingsView,
  mode: AiSetupMode,
): AiProfileView[] {
  return mode === "own_key"
    ? view.catalog.providers
    : mode === "own_agent"
      ? view.catalog.agents
      : view.catalog.local_servers;
}

/** What `feature` sends right now: nothing while it or the site is off or unavailable. */
export function aiFeatureSends(
  view: AiSettingsView,
  feature: AiFeature,
): string[] {
  if (view.status.kind !== "ready" || !view.features[feature]) return [];
  return AI_FEATURES[feature].sends.map((s) => s.label);
}

function profile(value: unknown, path: string): AiProfileView {
  if (!isObject(value)) throw new SessionViewError(`${path} is not a profile`);
  return { id: str(value.id, `${path}.id`), label: str(value.label, path) };
}

function profiles(value: unknown, path: string): AiProfileView[] {
  if (!Array.isArray(value))
    throw new SessionViewError(`${path} is not a list`);
  return value.map((p, i) => profile(p, `${path}[${i}]`));
}

function status(value: unknown): AiStatus {
  if (!isObject(value)) throw new SessionViewError("status is not an object");
  switch (value.kind) {
    case "off":
      return { kind: "off" };
    case "ready":
      return { kind: "ready", provider: profile(value.provider, "provider") };
    case "unavailable":
      if (
        value.reason !== "not_configured" &&
        value.reason !== "profile_removed" &&
        value.reason !== "unreachable"
      )
        throw new SessionViewError("status.reason is unknown");
      return {
        kind: "unavailable",
        reason: value.reason,
        provider:
          value.provider === null ? null : profile(value.provider, "provider"),
      };
    default:
      throw new SessionViewError("status.kind is unknown");
  }
}

export function parseAiSettingsView(body: unknown): AiSettingsView {
  if (!isObject(body))
    throw new SessionViewError("AI settings is not an object");
  const { install, mode, resume_mode, features, saved, catalog, version } =
    body;
  if (install !== "cloud" && install !== "self_host")
    throw new SessionViewError("install is unknown");
  if (!isAiMode(mode)) throw new SessionViewError("mode is unknown");
  if (
    resume_mode !== null &&
    resume_mode !== "on" &&
    !isAiSetupMode(resume_mode)
  )
    throw new SessionViewError("resume_mode is unknown");
  if (typeof version !== "number" || !Number.isInteger(version))
    throw new SessionViewError("version is not a whole number");
  if (!isObject(features) || !isObject(catalog))
    throw new SessionViewError("features or catalog is missing");
  let savedView: AiSettingsView["saved"] = null;
  if (saved !== null) {
    if (!isObject(saved) || !isAiSetupMode(saved.mode))
      throw new SessionViewError("saved is not a destination");
    const secret = saved.secret;
    if (
      secret !== null &&
      !(
        isObject(secret) &&
        (secret.last4 === null || typeof secret.last4 === "string")
      )
    )
      throw new SessionViewError("saved.secret is unknown");
    savedView = {
      mode: saved.mode,
      profile: profile(saved.profile, "saved.profile"),
      secret: secret === null ? null : { last4: secret.last4 as string | null },
    };
  }
  return {
    site_id: str(body.site_id, "site_id"),
    install,
    version,
    mode,
    resume_mode,
    status: status(body.status),
    features: Object.fromEntries(
      aiFeatures.map((f) => [f, bool(features[f], `features.${f}`)]),
    ) as Record<AiFeature, boolean>,
    saved: savedView,
    catalog: {
      managed:
        catalog.managed === null ? null : profile(catalog.managed, "managed"),
      providers: profiles(catalog.providers, "providers"),
      agents: profiles(catalog.agents, "agents"),
      local_servers: profiles(catalog.local_servers, "local_servers"),
    },
  };
}

export function parseAiSettingsError(body: unknown): AiSettingsError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  switch (body.error) {
    case "signed_out":
    case "session_ended":
    case "not_allowed":
    case "not_found":
    case "bad_request":
    case "settings_changed":
    case "web_only":
      return { error: body.error };
    case "invalid":
      return (body.field === "mode" ||
        body.field === "profile_id" ||
        body.field === "secret") &&
        (body.problem === "not_available" ||
          body.problem === "required" ||
          body.problem === "too_long")
        ? { error: "invalid", field: body.field, problem: body.problem }
        : null;
    case "check_failed":
      return typeof body.provider === "string"
        ? { error: "check_failed", provider: body.provider }
        : null;
    default:
      return null;
  }
}
