import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  AI_FEATURES,
  AI_MODE_LABELS,
  type AiFeature,
  type AiProviderRequest,
  type AiSettingsView,
  aiChoices,
  aiFeatureSends,
  aiFeatures,
  isAiSetupMode,
  OPT_IN,
} from "./ai.ts";
import {
  DEFAULT_RECORDING_KEEP_DAYS,
  MAX_RECORDING_KEEP_DAYS,
  type RecordingKeep,
  type SiteLanguage,
  type SiteMediaSettings,
  siteLanguageLabels,
  siteLanguages,
} from "./media.ts";

// The AI settings overview both the web page and the phone screen show
// (#164, #407): the summary, the site switch, the feature rows and the
// recording and language settings (#165).

/** The words of the overview that both surfaces show. */
export const aiOverviewCopy = perLanguage(() => ({
  humManaged: t("session.ai-overview.humManaged"),
  noProvider: t("session.ai-overview.noProvider"),
  manualWork: t("session.ai-overview.manualWork"),
  notConfigured: t("session.ai-overview.notConfigured"),
  profileRemoved: (provider: string) =>
    t("session.ai-overview.profileRemoved", { provider }),
  unreachable: t("session.ai-overview.unreachable"),
  sends: (kinds: readonly string[]) =>
    t("session.ai-overview.sends", { format: andList(kinds) }),
  /** What an opt-in feature would send, read before anyone turns it on. */
  wouldSend: (kinds: readonly string[]) =>
    t("session.ai-overview.wouldSend", { format: andList(kinds) }),
  sendsNothingOff: t("session.ai-overview.sendsNothingOff"),
  sendsNothingSite: t("session.ai-overview.sendsNothingSite"),
  sendsNothingUnavailable: t("session.ai-overview.sendsNothingUnavailable"),
}));

// The phone's Hermes has no Intl.ListFormat (#501), so the catalog joins.
function andList(items: readonly string[]): string {
  const last = items.at(-1) ?? "";
  if (items.length < 2) return last;
  if (items.length === 2)
    return t("session.ai-overview.listTwo", { first: items[0] ?? "", last });
  return t("session.ai-overview.listMany", {
    rest: items.slice(0, -1).join(", "),
    last,
  });
}

/** The lines above the feature rows: mode, provider, and why nothing is sent. */
export function aiSummary(view: AiSettingsView): {
  mode: string;
  provider: string;
  /** False when `provider` is the "None" placeholder. */
  hasProvider: boolean;
  note: string | null;
} {
  const { status } = view;
  const mode = AI_MODE_LABELS[view.mode];
  const copy = aiOverviewCopy;
  switch (status.kind) {
    case "off":
      return {
        mode,
        provider: copy.noProvider,
        hasProvider: false,
        note: copy.manualWork,
      };
    case "ready":
      return {
        mode,
        provider: status.provider.label,
        hasProvider: true,
        note: null,
      };
    case "unavailable":
      return {
        mode,
        provider: status.provider?.label ?? copy.noProvider,
        hasProvider: status.provider !== null,
        note:
          status.reason === "not_configured"
            ? copy.notConfigured
            : status.reason === "unreachable"
              ? copy.unreachable
              : copy.profileRemoved(status.provider?.label ?? copy.noProvider),
      };
  }
}

/**
 * The provider request the site switch sends, or null when turning on needs
 * provider setup first. A phone never sends a setup mode (the server answers
 * `web_only`), so from a phone only Off, and On on Hum Cloud, come back.
 */
export function siteToggleRequest(
  view: AiSettingsView,
  on: boolean,
  client: "web" | "phone" = "web",
): AiProviderRequest | null {
  const version = view.version;
  if (!on) return { version, mode: "off" };
  const { resume_mode: mode, saved } = view;
  if (mode === "on" && view.install === "cloud") return { version, mode };
  if (
    client === "phone" ||
    !isAiSetupMode(mode) ||
    saved?.mode !== mode ||
    !aiChoices(view, mode).some(({ id }) => id === saved.profile.id)
  )
    return null;
  return { version, mode, profile_id: saved.profile.id };
}

/** Whether a local model's token is gone: Hum sends it nothing until it is set up (#1487). */
export function awaitsSetup(view: AiSettingsView): boolean {
  return view.mode === "local" && view.saved === null;
}

export interface AiFeatureRow {
  feature: AiFeature;
  label: string;
  on: boolean;
  editable: boolean;
  /** What it sends now, or why it sends nothing. */
  detail: string;
  /** `detail` also says what turning the feature on would send, so show it with the site off too. */
  beforeOn: boolean;
}

export function aiFeatureRows(view: AiSettingsView): AiFeatureRow[] {
  const siteOn = view.mode !== "off";
  const copy = aiOverviewCopy;
  return aiFeatures.flatMap((feature) => {
    const on = view.features[feature];
    if (on === undefined) return [];
    const sends = aiFeatureSends(view, feature);
    const beforeOn = OPT_IN.has(feature) && !(siteOn && on);
    const now = !siteOn
      ? copy.sendsNothingSite
      : !on
        ? copy.sendsNothingOff
        : sends.length > 0
          ? copy.sends(sends)
          : copy.sendsNothingUnavailable;
    return {
      feature,
      label: AI_FEATURES[feature].label,
      on: siteOn && on,
      editable: siteOn,
      detail: beforeOn
        ? t("session.ai-overview.beforeOn", {
            now,
            wouldSend: copy.wouldSend(
              AI_FEATURES[feature].sends.map(({ label }) => label),
            ),
          })
        : now,
      beforeOn,
    };
  });
}

/** What a view shows of the provider Hum calls, and the key or token it uses. */
const setupShown = ({ mode, status, saved }: AiSettingsView): string =>
  JSON.stringify([
    mode,
    status.kind === "off" ? null : status.provider?.id,
    saved && [saved.secret],
  ]);

/** Whether the status says what a call to the provider found, or could have. */
const callable = ({ status }: AiSettingsView): boolean =>
  status.kind === "ready" ||
  (status.kind === "unavailable" && status.reason === "unreachable");

/**
 * Saving a feature doesn't probe the provider, so the answer says ready for one
 * Hum couldn't reach a moment ago. Keep what was known while the setup looks
 * the same; once it changed elsewhere, the answer's own status stands (#1487).
 * `version` can't tell which: it also counts another Admin's feature saves.
 * It does say which view is newer when another answer was taken while the save
 * was under way (`raced`), so one that already has more stays. Otherwise the
 * save came last, whatever its version: a database put back from an older copy
 * keeps the session and counts from lower.
 */
export function afterFeatureSave(
  before: AiSettingsView | null,
  next: AiSettingsView,
  raced = false,
): AiSettingsView {
  if (raced && before && before.version > next.version) return before;
  return before?.status.kind === "unavailable" &&
    before.status.reason === "unreachable" &&
    next.status.kind === "ready" &&
    setupShown(before) === setupShown(next)
    ? { ...next, status: before.status }
    : next;
}

/**
 * A read that was under way when a feature save landed. It probed the provider
 * and the save didn't, so its status counts while the setup looks the same,
 * even where its features are from before the save (#1487).
 */
export function afterOvertakenRead(
  shown: AiSettingsView,
  read: AiSettingsView,
): AiSettingsView {
  if (read.version >= shown.version) return read;
  return callable(shown) &&
    callable(read) &&
    setupShown(shown) === setupShown(read)
    ? { ...shown, status: read.status }
    : shown;
}

// Recording retention and site language (#165, AI rule 9).

/** What the Admin is editing: days as typed, so a bad value stays on screen. */
export interface RecordingDraft {
  keep: RecordingKeep;
  days: string;
  language: SiteLanguage;
}

export function recordingDraftOf(saved: SiteMediaSettings): RecordingDraft {
  return {
    keep: saved.recording_keep,
    days: String(saved.recording_keep_days ?? DEFAULT_RECORDING_KEEP_DAYS),
    language: saved.language,
  };
}

export type RecordingChanges = Partial<
  Pick<SiteMediaSettings, "recording_keep" | "recording_keep_days" | "language">
>;

/** The days' error, also shown when Hum refuses the days it was sent. */
export function recordingDaysProblem(): string {
  return t("session.ai-overview.daysProblem", {
    max: MAX_RECORDING_KEEP_DAYS,
  });
}

/**
 * The fields that changed, ready for `PATCH /api/sites/:id`, or the days'
 * error. Days are sent only with "For a set time"; the other choices keep
 * the saved days for next time.
 */
export function recordingChanges(
  draft: RecordingDraft,
  saved: SiteMediaSettings,
): { ok: true; changes: RecordingChanges } | { ok: false; days: string } {
  const changes: RecordingChanges = {};
  if (draft.keep !== saved.recording_keep) changes.recording_keep = draft.keep;
  if (draft.keep === "days") {
    const typed = draft.days.trim();
    const n = /^\d+$/.test(typed) ? Number(typed) : Number.NaN;
    if (!(n >= 1 && n <= MAX_RECORDING_KEEP_DAYS))
      return { ok: false, days: recordingDaysProblem() };
    if (n !== saved.recording_keep_days) changes.recording_keep_days = n;
  }
  if (draft.language !== saved.language) changes.language = draft.language;
  return { ok: true, changes };
}

/** Each language in its own name, the English one after where they differ, by English name. */
export function languageOptions(): { value: SiteLanguage; label: string }[] {
  return [...siteLanguages]
    .sort((a, b) => siteLanguageLabels[a].localeCompare(siteLanguageLabels[b]))
    .map((value) => ({ value, label: languageLabel(value) }));
}

/** Each site language in its own words (#165, design lead). */
const nativeNames: Record<SiteLanguage, string> = perLanguage(() => ({
  en: t("session.ai-overview.native.en"),
  es: t("session.ai-overview.native.es"),
  fr: t("session.ai-overview.native.fr"),
  de: t("session.ai-overview.native.de"),
  pt: t("session.ai-overview.native.pt"),
  it: t("session.ai-overview.native.it"),
  nl: t("session.ai-overview.native.nl"),
  pl: t("session.ai-overview.native.pl"),
}));

/** `Español (Spanish)`; `English` alone. */
export function languageLabel(language: SiteLanguage): string {
  const english = siteLanguageLabels[language];
  const native = nativeNames[language];
  return language === "en"
    ? native
    : t("session.ai-overview.languageOption", { native, english });
}
