import {
  AI_MODE_LABELS,
  type AiFeature,
  type AiMode,
  type AiProviderRequest,
  type AiSettingsError,
  type AiSettingsView,
  type AiSetupMode,
  aiChoices,
  aiModes,
  isAiSetupMode,
  type RecordingDraft,
  recordingChanges,
  type SiteMediaSettings,
} from "@hum/session";
import { aiCopy } from "./ai-copy.ts";
import type { Failure } from "./api-call.ts";
import type { KeptAi } from "./off-since-restore-api.ts";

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
  /** The setup a restore left without its key, as filled in here (#1487). */
  kept: KeptAi | null;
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
  | { type: "kept"; view: AiSettingsView; kept: KeptAi | null }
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

/** Whether a local model's token is gone: Hum sends it nothing until it is set up (#1487). */
export function awaitsSetup(view: AiSettingsView): boolean {
  return view.mode === "local" && view.saved === null;
}

/**
 * What a restore left to set up again here: AI that is off, or a local model
 * that stays on without its token. Null once another setup is on.
 */
export function leftToSetUp(
  view: AiSettingsView,
  kept: KeptAi | null,
): KeptAi | null {
  if (awaitsSetup(view)) return kept?.mode === "local" ? kept : null;
  return view.mode === "off" ? kept : null;
}

/** The same, while its provider can still be chosen here. */
function usable(view: AiSettingsView, left: KeptAi | null): KeptAi | null {
  const kept = leftToSetUp(view, left);
  if (!kept) return null;
  const row = aiModeRows(view, "off").find(({ mode }) => mode === kept.mode);
  const offered = aiChoices(view, kept.mode);
  return row?.trailing === "set_up" &&
    offered.some(({ id }) => id === kept.provider.id)
    ? kept
    : null;
}

export function initialAiSetup(
  view: AiSettingsView,
  left: KeptAi | null = null,
): AiSetupState {
  const kept = usable(view, left);
  const plain: AiSetupState = {
    chosen: view.mode,
    open: null,
    kept,
    drafts: {
      own_key: draftFor(view, "own_key"),
      own_agent: draftFor(view, "own_agent"),
      local: draftFor(view, "local"),
    },
    errors: {},
    phase: { kind: "editing" },
  };
  if (!kept) return plain;
  const draft = { ...plain.drafts[kept.mode], profileId: kept.provider.id };
  return {
    ...plain,
    chosen: kept.mode,
    open: kept.mode,
    drafts: { ...plain.drafts, [kept.mode]: draft },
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
    case "kept":
      // A late answer never throws away what the Admin has chosen or typed.
      return state.phase.kind === "editing" &&
        state.kept !== action.kept &&
        !aiSetupDirty(action.view, state)
        ? initialAiSetup(action.view, action.kept)
        : state;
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

/** Whether the setup holds edits Save hasn't kept: another mode, profile or a typed key. */
export function aiSetupDirty(
  view: AiSettingsView,
  state: AiSetupState,
): boolean {
  // What a restore's settings filled in is nobody's edit.
  const base = initialAiSetup(view, state.kept);
  if (state.chosen !== base.chosen) return true;
  return (Object.keys(state.drafts) as AiSetupMode[]).some((mode) => {
    const draft = state.drafts[mode];
    return (
      draft.secret !== "" || draft.profileId !== base.drafts[mode].profileId
    );
  });
}

/** Whether a feature sheet's switch differs from what is saved. */
export function aiFeatureDirty(
  view: AiSettingsView,
  feature: AiFeature,
  on: boolean,
): boolean {
  return on !== view.features[feature];
}

/** Whether the recording rows hold a change, or days that can't be saved yet. */
export function recordingSettingsDirty(
  saved: SiteMediaSettings | null,
  draft: RecordingDraft | null,
): boolean {
  if (!saved || !draft) return false;
  const built = recordingChanges(draft, saved);
  return !built.ok || Object.keys(built.changes).length > 0;
}

/** Why `Save provider mode` can't run now, or null when it can. */
export function setupBlocked(
  view: AiSettingsView,
  state: AiSetupState,
  online: boolean,
): string | null {
  const { chosen } = state;
  if (!online) return aiCopy.noConnection;
  const row = aiModeRows(view, chosen).find((r) => r.mode === chosen);
  if (row?.trailing === "self_host_only") return aiCopy.selfHostOnly;
  if (row?.trailing === "cloud_only") return aiCopy.cloudOnly;
  if (isAiSetupMode(chosen))
    return aiChoices(view, chosen).length > 0 ? null : aiCopy.empty[chosen];
  return chosen === view.mode ? aiCopy.modeInUse(AI_MODE_LABELS[chosen]) : null;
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
