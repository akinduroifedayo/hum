import {
  type AiSettingsError,
  type AiSettingsView,
  awaitsSetup,
  type RecordingDraft,
  recordingDaysProblem,
  recordingDraftOf,
  type SiteDetails,
  type SiteError,
  type SiteMediaSettings,
  type SitesView,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { Connection } from "../shell/sync.ts";
import type { Reach } from "../sites/list.ts";
import { aiCopy } from "./copy.ts";

// Manage › AI settings on the phone (#407). The view lives in this screen's
// memory only: nothing here reads or writes the device store or its outbox,
// and every change is an online call that either lands or says why not.

/** Where the screen's AI settings stand. */
export type AiLoad =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; view: AiSettingsView }
  /** Hum refused: the person no longer manages AI settings here. */
  | { kind: "refused" };

export interface AiScreenStatus {
  /** Switches, choices and Save may be used. */
  editable: boolean;
  notice: "no-connection" | "load-error" | "refused" | null;
}

export function aiScreenStatus(
  load: AiLoad,
  reach: Reach,
  connection: Connection,
): AiScreenStatus {
  if (load.kind === "refused") return { editable: false, notice: "refused" };
  const connected = connection === "online" && reach !== "unreachable";
  return {
    editable: connected && load.kind === "loaded",
    notice: !connected
      ? "no-connection"
      : load.kind === "failed"
        ? "load-error"
        : null,
  };
}

/** The banner over loaded settings, and whether it offers Try again. */
export function aiBanner(view: AiSettingsView): {
  icon: "alert" | "info";
  title: string;
  retry: boolean;
} {
  const { status } = view;
  if (status.kind !== "unavailable")
    return {
      icon: "info",
      title: status.kind === "off" ? aiCopy.offTitle : aiCopy.onTitle,
      retry: false,
    };
  // Hum isn't calling that server, so asking again can't help (#1487).
  if (status.reason === "unreachable" && awaitsSetup(view))
    return { icon: "alert", title: aiCopy.setUpAgainTitle, retry: false };
  return { icon: "alert", title: aiCopy.unavailableTitle, retry: true };
}

/** What a call Hum didn't carry out does to the screen. */
export type AnswerEffect =
  | "signed_out"
  | "refused"
  | "stale"
  | "web_only"
  | "no_connection"
  | "error";

type NotOk<E> = Exclude<Answer<unknown, E>, { kind: "ok" }>;

export function answerEffect(
  answer: NotOk<AiSettingsError | SiteError>,
): AnswerEffect {
  if (answer.kind === "unreachable") return "no_connection";
  switch (answer.error.error) {
    case "signed_out":
    case "session_ended":
      return "signed_out";
    case "not_allowed":
    case "not_found":
      return "refused";
    case "settings_changed":
      return "stale";
    case "web_only":
      return "web_only";
    default:
      return "error";
  }
}

/** The sign-in error a refusal carries, which ends the session on the phone. */
export function lostOf(
  answer: NotOk<AiSettingsError | SiteError>,
): "signed_out" | "session_ended" | null {
  if (answer.kind !== "refused") return null;
  const { error } = answer.error;
  return error === "signed_out" || error === "session_ended" ? error : null;
}

/** The site's recording and language settings (#165), read through the sites API. */
export type Recordings =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; saved: SiteMediaSettings };

export function refreshedRecordingDraft(
  draft: RecordingDraft | null,
  previous: SiteMediaSettings | null,
  saved: SiteMediaSettings,
): RecordingDraft {
  const next = recordingDraftOf(saved);
  if (!draft || !previous) return next;
  const before = recordingDraftOf(previous);
  const retentionEdited =
    draft.keep !== before.keep || draft.days !== before.days;
  return {
    keep: retentionEdited ? draft.keep : next.keep,
    days: retentionEdited ? draft.days : next.days,
    language:
      draft.language !== before.language ? draft.language : next.language,
  };
}

/** The recordings a sites list answer gives `siteId`, or what stops them. */
export function recordingsOf(
  answer: Answer<SitesView, SiteError>,
  siteId: string,
):
  | { kind: "loaded"; saved: SiteMediaSettings }
  | { kind: "effect"; effect: AnswerEffect } {
  if (answer.kind !== "ok")
    return { kind: "effect", effect: answerEffect(answer) };
  const site = answer.value.sites.find((s) => s.id === siteId);
  if (!site) return { kind: "effect", effect: "refused" };
  return { kind: "loaded", saved: site.media };
}

/** What a recording Save's answer does: saved, the days refused, or another effect. */
export function recordingsSaved(
  answer: Answer<SiteDetails, SiteError>,
):
  | { kind: "saved"; saved: SiteMediaSettings }
  | { kind: "days"; text: string }
  | { kind: "effect"; effect: AnswerEffect } {
  if (answer.kind === "ok") return { kind: "saved", saved: answer.value.media };
  if (
    answer.kind === "refused" &&
    answer.error.error === "invalid_setting" &&
    answer.error.field === "recording_keep_days"
  )
    return { kind: "days", text: recordingDaysProblem() };
  return { kind: "effect", effect: answerEffect(answer) };
}
