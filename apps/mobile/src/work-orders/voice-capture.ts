import { durationText } from "@hum/session";
import type { KeyValue } from "../flags/tip.ts";
import { closeOutCopy } from "./copy.ts";

// Hold to talk in the close-out sheet (DESIGN.md "Voice capture (`145-07`)"):
// hold the mic to record, release to stop, with a tap-to-toggle setting for
// people who can't hold. The component turns presses into these events and
// does what the answer says; the timing rules live here.

const words = closeOutCopy.voice;

/** `hold`: press and hold, release to stop. `toggle`: tap to start, tap to stop. */
export type VoiceMode = "hold" | "toggle";

/** `starting`: asked for the microphone, not recording yet. */
export type VoicePhase = "idle" | "starting" | "recording" | "stopping";

export type VoiceEvent = "press_in" | "press_out" | "press";

/** `discard`: a hold too short to be a note; nothing is kept. */
export type VoiceAction = "start" | "stop" | "discard" | "none";

/** A release sooner than this after the press was a tap, not a note. */
export const MIN_HOLD_MS = 600;

/**
 * Screen readers activate with a double tap, which is a press in and out at
 * once, so they always get tap-to-toggle whatever the setting says.
 */
export function voiceModeOf(tapToToggle: boolean, screenReader: boolean) {
  return tapToToggle || screenReader ? "toggle" : "hold";
}

/**
 * What a press does. Hold: pressing starts, releasing stops, and a release
 * before `MIN_HOLD_MS` (or before the microphone started) discards it.
 * Toggle: a tap starts or stops; a tap while it is still starting is ignored.
 */
export function voiceActionOf(
  mode: VoiceMode,
  phase: VoicePhase,
  event: VoiceEvent,
  heldMs: number,
): VoiceAction {
  if (mode === "toggle") {
    if (event !== "press") return "none";
    return phase === "idle" ? "start" : phase === "recording" ? "stop" : "none";
  }
  if (event === "press_in") return phase === "idle" ? "start" : "none";
  if (event === "press_out") {
    if (phase === "starting") return "discard";
    if (phase === "recording") return heldMs < MIN_HOLD_MS ? "discard" : "stop";
  }
  return "none";
}

/** The mic's words: `Hold to talk`, then `Release to stop` / `● 0:23` while it records. */
export function voiceLabelOf(
  mode: VoiceMode,
  phase: VoicePhase,
  elapsedMs: number,
): { title: string; detail: string; a11y: string } {
  if (phase === "idle") {
    const title = mode === "hold" ? words.holdToTalk : words.tapToTalk;
    return { title, detail: words.hint, a11y: title };
  }
  if (phase === "stopping")
    return { title: words.saving, detail: "", a11y: words.saving };
  const title = mode === "hold" ? words.release : words.tapToStop;
  const timer = durationText(elapsedMs);
  return {
    title,
    detail: `● ${timer}`,
    a11y: `${words.recording}, ${timer}. ${title}`,
  };
}

// The tap-to-toggle setting, kept on this phone for this person.

export interface VoicePreference {
  tapToToggle(): boolean;
  setTapToToggle(on: boolean): void;
}

/**
 * The setting in the person's small key-value file on this phone, beside
 * the flag tip (`flags/tip-storage.ts`). It counts only for the server and
 * person it was saved for, so a copied file never changes someone else's.
 */
export function voicePreference(
  kv: KeyValue,
  scope: { server: string; personId: string },
): VoicePreference {
  const key = `voice-tap-to-toggle:${JSON.stringify([scope.server, scope.personId])}`;
  return {
    tapToToggle: () => {
      try {
        const body = JSON.parse(kv.get(key) ?? "null") as unknown;
        if (typeof body !== "object" || body === null) return false;
        const saved = body as Record<string, unknown>;
        return (
          saved.server === scope.server &&
          saved.personId === scope.personId &&
          saved.on === true
        );
      } catch {
        return false;
      }
    },
    setTapToToggle: (on) =>
      kv.set(
        key,
        JSON.stringify({ server: scope.server, personId: scope.personId, on }),
      ),
  };
}

/**
 * A recorder that would not start (#847). The person sees "The voice note
 * didn't save"; the app's log gets why, so the next failure can be read
 * from it rather than the phone's system log. Only the error's code and
 * message go out, never other fields it carries, the work order or the
 * person.
 */
export function logRecorderStartFailure(
  err: unknown,
  log: (...args: unknown[]) => void = console.error,
) {
  let reason: string;
  if (err instanceof Error) {
    const code = (err as { code?: unknown }).code;
    reason = typeof code === "string" ? `${code}: ${err.message}` : err.message;
  } else reason = String(err);
  log("voice note recorder failed to start:", reason);
}
