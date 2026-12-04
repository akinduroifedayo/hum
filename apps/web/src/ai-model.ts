import {
  AI_FEATURES,
  AI_MODE_LABELS,
  type AiFeature,
  type AiMode,
  type AiProviderRequest,
  type AiSettingsError,
  type AiSettingsView,
  type AiSetupMode,
  aiChoices,
  aiFeatureSends,
  aiFeatures,
  aiModes,
  isAiSetupMode,
} from "@hum/session";
import { aiCopy } from "./ai-copy.ts";
import type { Failure } from "./api-call.ts";

export type AiFailure = Failure<AiSettingsError>;

/** What a failed AI call does to the page, one map for every call. */
export type AiFailureEffect =
  | "signed_out"
  | "refused"
  | "stale"
  | "no_connection"
  | "error";

export function aiFailureEffect(failure: AiFailure): AiFailureEffect {
  switch (failure.error) {
    case "signed_out":
    case "session_ended":
      return "signed_out";
    case "not_allowed":
    case "not_found":
      return "refused";
    case "settings_changed":
      return "stale";
    case "no_connection":
      return "no_connection";
    default:
      return "error";
  }
}

export type AiLoad =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; view: AiSettingsView };

/** The lines above the feature rows: mode, provider, and why nothing is sent. */
export function aiSummary(view: AiSettingsView): {
  mode: string;
  provider: string;
  note: string | null;
} {
  const { status } = view;
  const mode = AI_MODE_LABELS[view.mode];
  switch (status.kind) {
    case "off":
      return { mode, provider: aiCopy.noProvider, note: aiCopy.manualWork };
    case "ready":
      return { mode, provider: status.provider.label, note: null };
    case "unavailable":
      return {
        mode,
        provider: status.provider?.label ?? aiCopy.noProvider,
        note:
          status.reason === "not_configured"
            ? aiCopy.notConfigured
            : status.reason === "unreachable"
              ? aiCopy.unreachable
              : aiCopy.profileRemoved(
                  status.provider?.label ?? aiCopy.noProvider,
                ),
      };
  }
}

export function siteToggleRequest(
  view: AiSettingsView,
  on: boolean,
): AiProviderRequest | null {
  const version = view.version;
  if (!on) return { version, mode: "off" };
  const { resume_mode: mode, saved } = view;
  if (mode === "on" && view.install === "cloud") return { version, mode };
  if (
    !isAiSetupMode(mode) ||
    saved?.mode !== mode ||
    !aiChoices(view, mode).some(({ id }) => id === saved.profile.id)
  )
    return null;
  return { version, mode, profile_id: saved.profile.id };
}

export interface AiFeatureRow {
  feature: AiFeature;
  label: string;
  on: boolean;
  editable: boolean;
  /** What it sends now, or why it sends nothing. */
  detail: string;
}

export function aiFeatureRows(view: AiSettingsView): AiFeatureRow[] {
  const siteOn = view.mode !== "off";
  return aiFeatures.map((feature) => {
    const on = view.features[feature];
    const sends = aiFeatureSends(view, feature);
    return {
      feature,
      label: AI_FEATURES[feature].label,
      on: siteOn && on,
      editable: siteOn,
      detail: !siteOn
        ? aiCopy.sendsNothingSite
        : !on
          ? aiCopy.sendsNothingOff
          : sends.length > 0
            ? aiCopy.sends(sends)
            : aiCopy.sendsNothingUnavailable,
    };
  });
}

export type AiModeTrailing =
  | "selected"
  | "set_up"
  | "self_host_only"
  | "cloud_only"
  | "choose";

export interface AiModeRow {
  mode: AiMode;
  label: string;
  detail: string;
  trailing: AiModeTrailing;
}

/** One row per mode; the trailing lane says which is chosen, or why it can't be. */
export function aiModeRows(view: AiSettingsView, chosen: AiMode): AiModeRow[] {
  return aiModes.map((mode) => ({
    mode,
    label: AI_MODE_LABELS[mode],
    detail: aiCopy.modeDetail[mode],
    trailing:
      mode === "local" && view.install !== "self_host"
        ? "self_host_only"
        : mode === "on" && view.install !== "cloud"
          ? "cloud_only"
          : mode === chosen
            ? "selected"
            : isAiSetupMode(mode)
              ? "set_up"
              : "choose",
  }));
}

export interface AiDraft {
  profileId: string;
  secret: string;
  /** `Replace` pressed: the saved key no longer counts. */
  replacing: boolean;
}

export interface AiSetupState {
  chosen: AiMode;
  open: AiSetupMode | null;
  drafts: Record<AiSetupMode, AiDraft>;
  errors: { profile_id?: string; secret?: string };
  phase:
    | { kind: "editing" }
    | { kind: "checking" }
    | { kind: "check_failed"; text: string }
    | { kind: "stale" }
    | { kind: "error" };
}

export type AiSetupAction =
  | { type: "choose"; mode: AiMode }
  | { type: "cancel"; view: AiSettingsView }
  | {
      type: "edit";
      mode: AiSetupMode;
      field: "profileId" | "secret";
      value: string;
    }
  | { type: "replace"; mode: AiSetupMode }
  | { type: "invalid"; errors: AiSetupState["errors"] }
  | { type: "checking" }
  | { type: "failed"; failure: AiFailure }
  | { type: "saved"; view: AiSettingsView };

function draftFor(view: AiSettingsView, mode: AiSetupMode): AiDraft {
  const saved = view.saved?.mode === mode ? view.saved.profile.id : "";
  return { profileId: saved, secret: "", replacing: false };
}

export function initialAiSetup(view: AiSettingsView): AiSetupState {
  return {
    chosen: view.mode,
    open: null,
    drafts: {
      own_key: draftFor(view, "own_key"),
      own_agent: draftFor(view, "own_agent"),
      local: draftFor(view, "local"),
    },
    errors: {},
    phase: { kind: "editing" },
  };
}

export function aiSetupReducer(
  state: AiSetupState,
  action: AiSetupAction,
): AiSetupState {
  switch (action.type) {
    case "choose":
      return {
        ...state,
        chosen: action.mode,
        open: isAiSetupMode(action.mode) ? action.mode : null,
        errors: {},
        phase: { kind: "editing" },
      };
    case "cancel":
    case "saved":
      return initialAiSetup(action.view);
    case "edit":
      return {
        ...state,
        drafts: {
          ...state.drafts,
          [action.mode]: {
            ...state.drafts[action.mode],
            [action.field]: action.value,
          },
        },
        errors: {
          ...state.errors,
          [action.field === "profileId" ? "profile_id" : "secret"]: undefined,
        },
      };
    case "replace":
      return {
        ...state,
        drafts: {
          ...state.drafts,
          [action.mode]: {
            ...state.drafts[action.mode],
            secret: "",
            replacing: true,
          },
        },
      };
    case "invalid":
      return { ...state, errors: action.errors, phase: { kind: "editing" } };
    case "checking":
      return { ...state, errors: {}, phase: { kind: "checking" } };
    case "failed": {
      const mode =
        state.open ?? (isAiSetupMode(state.chosen) ? state.chosen : null);
      const f = action.failure;
      if (f.error === "check_failed" && mode)
        return {
          ...state,
          phase: {
            kind: "check_failed",
            text: aiCopy.checkFailed[mode](f.provider),
          },
        };
      if (f.error === "invalid" && mode)
        return {
          ...state,
          phase: { kind: "editing" },
          errors:
            f.field === "secret"
              ? {
                  secret:
                    f.problem === "too_long"
                      ? aiCopy.secretTooLong
                      : aiCopy.enterSecret[mode],
                }
              : { profile_id: aiCopy.chooseProfile[mode] },
        };
      if (aiFailureEffect(f) === "stale")
        return { ...state, phase: { kind: "stale" } };
      return {
        ...state,
        phase:
          f.error === "no_connection" ? { kind: "editing" } : { kind: "error" },
      };
    }
  }
}

/** The saved key line for the open draft, or null when a new one must be typed. */
export function savedSecretLine(
  view: AiSettingsView,
  mode: AiSetupMode,
  draft: AiDraft,
): { prefix: string; last4: string | null } | null {
  const saved = view.saved;
  if (
    draft.replacing ||
    saved?.mode !== mode ||
    saved.profile.id !== draft.profileId ||
    saved.secret === null
  )
    return null;
  return saved.secret.last4
    ? { prefix: aiCopy.savedSecret[mode], last4: saved.secret.last4 }
    : { prefix: aiCopy.savedSecretShort[mode], last4: null };
}

/** Whether `Save provider mode` can run. */
export function maySaveSetup(
  view: AiSettingsView,
  state: AiSetupState,
  online: boolean,
): boolean {
  if (!online || state.phase.kind === "checking") return false;
  const row = aiModeRows(view, state.chosen).find(
    (r) => r.mode === state.chosen,
  );
  if (row?.trailing === "self_host_only" || row?.trailing === "cloud_only")
    return false;
  if (isAiSetupMode(state.chosen))
    return aiChoices(view, state.chosen).length > 0;
  return state.chosen !== view.mode;
}

/** The provider request, or the field messages that stop it. */
export function setupRequest(
  view: AiSettingsView,
  state: AiSetupState,
):
  | { ok: true; request: AiProviderRequest }
  | { ok: false; errors: AiSetupState["errors"] } {
  const mode = state.chosen;
  if (!isAiSetupMode(mode))
    return { ok: true, request: { version: view.version, mode } };
  const draft = state.drafts[mode];
  const errors: AiSetupState["errors"] = {};
  if (!draft.profileId) errors.profile_id = aiCopy.chooseProfile[mode];
  const secret = draft.secret.trim();
  const kept = savedSecretLine(view, mode, draft) !== null;
  if (!secret && !kept && mode !== "local")
    errors.secret = aiCopy.enterSecret[mode];
  if (errors.profile_id || errors.secret) return { ok: false, errors };
  return {
    ok: true,
    request: {
      version: view.version,
      mode,
      profile_id: draft.profileId,
      ...(secret ? { secret } : {}),
    },
  };
}
