import { inLocale, perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  base64Chars,
  MAX_DRAFT_PHOTO_BYTES,
  MAX_DRAFT_RECORDING_BYTES,
} from "./close-out-draft.ts";
import { MAX_NAMEPLATE_PHOTO_CHARS } from "./nameplate.ts";
import { bool, isObject, SessionViewError, str, strOrNull } from "./parse.ts";

export const aiFeatures = [
  "structured_close_out",
  "ask_hum",
  "triage_suggestions",
  "pm_drafts",
  "pm_interval_proposals",
  "week_drafts",
  "purchase_suggestions",
  "nameplate_reading",
  "import_matching",
  "report_drafts",
  "similar_fixes",
  "rule_drafts",
  "first_week_suggestions",
  "approver_brief",
] as const;

export type AiFeature = (typeof aiFeatures)[number];

// Older clients reject unknown acceptance rows. List additions here so
// clients request only names they know and can read older settings without them.
export const additionalAiFeatures = [
  "import_matching",
  "rule_drafts",
  "first_week_suggestions",
  "approver_brief",
] as const satisfies readonly AiFeature[];
type AdditionalFeature = (typeof additionalAiFeatures)[number];
export const isAdditionalAiFeature = (feature: AiFeature) =>
  (additionalAiFeatures as readonly AiFeature[]).includes(feature);

export const aiAcceptancePath = `/ai-acceptance?features=${additionalAiFeatures.join(",")}`;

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
> = perLanguage(() => ({
  structured_close_out: {
    label: t("session.ai.AI_FEATURES.structured_close_out.label"),
    // The provider answers with the transcript (#165): Hum sends none.
    sends: [
      {
        field: "recording",
        label: t("session.ai.AI_FEATURES.structured_close_out.sends.label"),
        max_chars: base64Chars(MAX_DRAFT_RECORDING_BYTES),
      },
      {
        field: "photos",
        label: t("session.ai.AI_FEATURES.structured_close_out.sends.label.2"),
        max_chars: base64Chars(MAX_DRAFT_PHOTO_BYTES),
      },
      {
        field: "work_type",
        label: t("session.ai.AI_FEATURES.structured_close_out.sends.label.3"),
      },
      {
        field: "asset",
        label: t("session.ai.AI_FEATURES.structured_close_out.sends.label.4"),
      },
      {
        field: "pick_lists",
        label: t("session.ai.AI_FEATURES.structured_close_out.sends.label.5"),
      },
      {
        field: "language",
        label: t("session.ai.AI_FEATURES.structured_close_out.sends.label.6"),
      },
      {
        field: "comments",
        label: t("session.ai.structuredCloseOut.comments"),
      },
      {
        field: "typed",
        label: t("session.ai.AI_FEATURES.structured_close_out.sends.label.7"),
      },
    ],
  },
  ask_hum: {
    label: t("session.ai.AI_FEATURES.ask_hum.label"),
    sends: [
      {
        field: "question",
        label: t("session.ai.AI_FEATURES.ask_hum.sends.label"),
      },
      {
        field: "sources",
        label: t("session.ai.AI_FEATURES.ask_hum.sends.label.2"),
      },
    ],
  },
  triage_suggestions: {
    label: t("session.ai.AI_FEATURES.triage_suggestions.label"),
    sends: [
      {
        field: "request_text",
        label: t("session.ai.AI_FEATURES.triage_suggestions.sends.label"),
      },
      {
        field: "photos",
        label: t("session.ai.AI_FEATURES.triage_suggestions.sends.label.2"),
      },
      {
        field: "place",
        label: t("session.ai.AI_FEATURES.triage_suggestions.sends.label.3"),
      },
    ],
  },
  pm_drafts: {
    label: t("session.ai.AI_FEATURES.pm_drafts.label"),
    sends: [
      {
        field: "asset_type",
        label: t("session.ai.AI_FEATURES.pm_drafts.sends.label"),
      },
      {
        field: "manual_pages",
        label: t("session.ai.AI_FEATURES.pm_drafts.sends.label.2"),
      },
      {
        field: "description",
        label: t("session.ai.AI_FEATURES.pm_drafts.sends.label.3"),
      },
      {
        field: "language",
        label: t("session.ai.AI_FEATURES.pm_drafts.sends.label.4"),
      },
      {
        field: "site_history",
        label: t("session.ai.AI_FEATURES.pm_drafts.sends.label.5"),
      },
    ],
  },
  pm_interval_proposals: {
    label: t("session.ai.AI_FEATURES.pm_interval_proposals.label"),
    sends: [
      {
        field: "asset_type",
        label: t("session.ai.AI_FEATURES.pm_interval_proposals.sends.label"),
      },
      {
        field: "pm",
        label: t("session.ai.AI_FEATURES.pm_interval_proposals.sends.label.2"),
      },
      {
        field: "cycles",
        label: t("session.ai.AI_FEATURES.pm_interval_proposals.sends.label.3"),
      },
      {
        field: "checks",
        label: t("session.ai.AI_FEATURES.pm_interval_proposals.sends.label.4"),
      },
      {
        field: "readings",
        label: t("session.ai.AI_FEATURES.pm_interval_proposals.sends.label.5"),
      },
      {
        field: "work_orders",
        label: t("session.ai.AI_FEATURES.pm_interval_proposals.sends.label.6"),
      },
      {
        field: "decisions",
        label: t("session.ai.AI_FEATURES.pm_interval_proposals.sends.label.7"),
      },
    ],
  },
  week_drafts: {
    label: t("session.ai.AI_FEATURES.week_drafts.label"),
    sends: [
      {
        field: "due_pms",
        label: t("session.ai.AI_FEATURES.week_drafts.sends.label"),
      },
      {
        field: "open_work",
        label: t("session.ai.AI_FEATURES.week_drafts.sends.label.2"),
      },
      {
        field: "crew_hours",
        label: t("session.ai.AI_FEATURES.week_drafts.sends.label.3"),
      },
    ],
  },
  purchase_suggestions: {
    label: t("session.ai.AI_FEATURES.purchase_suggestions.label"),
    sends: [
      {
        field: "parts_used",
        label: t("session.ai.AI_FEATURES.purchase_suggestions.sends.label"),
      },
      {
        field: "stock",
        label: t("session.ai.AI_FEATURES.purchase_suggestions.sends.label.2"),
      },
      {
        field: "open_orders",
        label: t("session.ai.AI_FEATURES.purchase_suggestions.sends.label.3"),
      },
    ],
  },
  nameplate_reading: {
    label: t("session.ai.AI_FEATURES.nameplate_reading.label"),
    sends: [
      {
        field: "photo",
        label: t("session.ai.AI_FEATURES.nameplate_reading.sends.label"),
        max_chars: MAX_NAMEPLATE_PHOTO_CHARS,
      },
      {
        field: "asset_types",
        label: t("session.ai.AI_FEATURES.nameplate_reading.sends.label.2"),
      },
    ],
  },
  import_matching: {
    label: t("session.ai.importMatching.label"),
    sends: [
      { field: "columns", label: t("session.ai.importMatching.recognised") },
      { field: "kinds", label: t("session.ai.importMatching.kinds") },
      { field: "fields", label: t("session.ai.importMatching.fields") },
      { field: "systems", label: t("session.ai.importMatching.systems") },
      { field: "types", label: t("session.ai.importMatching.types") },
      { field: "words", label: t("session.ai.importMatching.foundWords") },
      { field: "answers", label: t("session.ai.importMatching.answers") },
    ],
  },
  report_drafts: {
    label: t("session.ai.reportDrafts.label"),
    sends: [
      { field: "request", label: t("session.ai.reportDrafts.request") },
      { field: "earlier", label: t("session.ai.reportDrafts.earlier") },
      { field: "chart", label: t("session.ai.reportDrafts.chart") },
      { field: "picked", label: t("session.ai.reportDrafts.picked") },
      { field: "measures", label: t("session.ai.reportDrafts.measures") },
      {
        field: "equipment_types",
        label: t("session.ai.reportDrafts.equipmentTypes"),
      },
      { field: "language", label: t("session.ai.reportDrafts.language") },
    ],
  },
  similar_fixes: {
    label: t("session.ai.similarFixes.label"),
    sends: [
      { field: "work_orders", label: t("session.ai.similarFixes.workOrders") },
      { field: "same_cause", label: t("session.ai.similarFixes.sameCause") },
      { field: "same_remedy", label: t("session.ai.similarFixes.sameRemedy") },
      { field: "same_part", label: t("session.ai.similarFixes.samePart") },
      { field: "same_asset", label: t("session.ai.similarFixes.sameAsset") },
      {
        field: "usual_minutes",
        label: t("session.ai.similarFixes.usualMinutes"),
      },
    ],
  },
  rule_drafts: {
    label: t("session.ai.ruleDrafts.label"),
    sends: [
      { field: "request", label: t("session.ai.ruleDrafts.request") },
      {
        field: "work_types",
        label: t("session.ai.ruleDrafts.matchedSubTypes"),
      },
      { field: "crews", label: t("session.ai.ruleDrafts.matchedCrews") },
      { field: "places", label: t("session.ai.ruleDrafts.matchedPlaces") },
      { field: "assets", label: t("session.ai.ruleDrafts.matchedAssets") },
    ],
  },
  first_week_suggestions: {
    label: t("session.ai.firstWeekSuggestions.label"),
    sends: [
      { field: "step", label: t("session.ai.firstWeekSuggestions.step") },
      { field: "counts", label: t("session.ai.firstWeekSuggestions.counts") },
      { field: "facts", label: t("session.ai.firstWeekSuggestions.facts") },
    ],
  },
  approver_brief: {
    label: t("session.ai.approverBrief.label"),
    sends: [
      { field: "work_type", label: t("session.ai.approverBrief.workType") },
      // The first slot carries the action and later slots carry fault words.
      { field: "sentences", label: t("session.ai.approverBrief.titleAction") },
      { field: "sentences", label: t("session.ai.approverBrief.faultWords") },
    ],
  },
}));

/**
 * What this build says `feature` sends, field by field, in one language
 * whichever the person reads. An open page keeps its own words after the
 * server is upgraded, so a request says these and the server compares them.
 */
export const saidToSend = (feature: AiFeature): [string, string][] =>
  inLocale("en", () =>
    AI_FEATURES[feature].sends.map(({ field, label }) => [field, label]),
  );

/** Features that send nothing at a site until its Admin turns them on. */
export const OPT_IN: ReadonlySet<AiFeature> = new Set(["import_matching"]);

/**
 * What a site's stored switch for `feature` means. An opt-in feature is on
 * only when it is exactly `true`. Any other is on unless it is `false`.
 */
export function aiFeatureOn(feature: AiFeature, stored: unknown): boolean {
  return OPT_IN.has(feature) ? stored === true : stored !== false;
}

export function isAiFeature(value: unknown): value is AiFeature {
  return (aiFeatures as readonly unknown[]).includes(value);
}

/** `on` is Hum's managed provider (Hum Cloud); `local` is self-host only. */
export const aiModes = ["on", "own_key", "own_agent", "local", "off"] as const;

export type AiMode = (typeof aiModes)[number];

/** The modes that route to a site's own choice of destination. */
export type AiSetupMode = "own_key" | "own_agent" | "local";

export const AI_MODE_LABELS: Record<AiMode, string> = perLanguage(() => ({
  on: t("session.ai.AI_MODE_LABELS.on"),
  own_key: t("session.ai.AI_MODE_LABELS.own_key"),
  own_agent: t("session.ai.AI_MODE_LABELS.own_agent"),
  local: t("session.ai.AI_MODE_LABELS.local"),
  off: t("session.ai.AI_MODE_LABELS.off"),
}));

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
  features: Record<Exclude<AiFeature, AdditionalFeature>, boolean> &
    Partial<Record<AdditionalFeature, boolean>>;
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
  /**
   * Names where import matching sends now and what it sends. A request for
   * proposals carries the one the person saw, and Hum sends nothing if it no
   * longer holds. Null while nothing would be sent.
   */
  import_disclosure: string | null;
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
      aiFeatures
        .filter((f) => !isAdditionalAiFeature(f) || Object.hasOwn(features, f))
        .map((f) => [f, bool(features[f], `features.${f}`)]),
    ) as AiSettingsView["features"],
    saved: savedView,
    catalog: {
      managed:
        catalog.managed === null ? null : profile(catalog.managed, "managed"),
      providers: profiles(catalog.providers, "providers"),
      agents: profiles(catalog.agents, "agents"),
      local_servers: profiles(catalog.local_servers, "local_servers"),
    },
    // A phone can meet a Hum from before it, and asks for no proposals.
    import_disclosure: strOrNull(
      body.import_disclosure ?? null,
      "import_disclosure",
    ),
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
