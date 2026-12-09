// The live transcript while someone holds to talk (#408, DESIGN.md "Voice
// capture (`145-07`) › Live transcript (#408)"). A preview only: it is never
// saved or sent, and the transcript Hum keeps is still the one drafted from
// the uploaded recording (AI rule 9). Recording never waits on any of this.
//
// The speech recognizer is behind `Recognizer` so the rules here run without
// a phone; `speech.ts` binds it to `expo-speech-recognition`.

/** What the recognizer reports, reduced to what the preview needs. */
export type RecognizerEvent =
  | { kind: "result"; transcript: string; final: boolean }
  | { kind: "error"; code: string }
  | { kind: "end" };

export interface RecognizerStart {
  lang: string;
  /** Keep the audio on the phone; the only way it works offline. */
  onDevice: boolean;
}

export interface Recognizer {
  /** The phone can recognize speech at all (a recognizer service exists). */
  available(): boolean;
  /** The phone can recognize on the device, without a connection. */
  onDeviceSupported(): boolean;
  /** Asks for speech permission if it was never asked; true when granted. */
  permission(): Promise<{ granted: boolean; canAskAgain: boolean }>;
  start(options: RecognizerStart, listener: (e: RecognizerEvent) => void): void;
  /** Stops at once and drops anything not yet reported. */
  abort(): void;
  /** iOS only: opens Hum's page in Settings. */
  openSettings?: () => void;
}

/**
 * What the recessed area shows.
 * - `listening`: the words so far (empty until the first result);
 * - `needs_connection`: no offline speech model for this language;
 * - `off`: speech recognition is off, refused or missing on this phone.
 *   `settings` adds the iOS `Open Settings` text button.
 */
export type LivePreview =
  | { kind: "hidden" }
  | { kind: "listening"; text: string }
  | { kind: "needs_connection" }
  | { kind: "off"; settings: boolean };

export const HIDDEN: LivePreview = { kind: "hidden" };

/** Older words past this many characters are dropped; only the last lines show. */
export const KEEP_CHARS = 600;

/** Restarts after the recognizer stops on its own, per hold, before giving up quietly. */
export const MAX_RESTARTS = 20;

/** How the next session should run, or why it can't. */
export function recognitionPlan(phone: {
  available: boolean;
  onDeviceSupported: boolean;
  online: boolean;
}):
  | { onDevice: boolean }
  | Exclude<LivePreview, { kind: "listening" | "hidden" }> {
  if (!phone.available) return { kind: "off", settings: false };
  if (phone.onDeviceSupported) return { onDevice: true };
  return phone.online ? { onDevice: false } : { kind: "needs_connection" };
}

/** Errors after which the recognizer can simply be started again. */
const PASSING = new Set([
  "no-speech",
  "speech-timeout",
  "aborted",
  "busy",
  "client",
  "too-many-requests",
]);

/**
 * The preview for an error the recognizer reported. Null: not worth showing,
 * keep the words and start again on `end`.
 */
export function previewOfError(
  code: string,
  session: { onDevice: boolean; ios: boolean },
): LivePreview | null {
  if (PASSING.has(code)) return null;
  if (code === "network" || code === "language-not-supported")
    return { kind: "needs_connection" };
  if (code === "not-allowed")
    // iOS reports a missing on-device model this way, after permission was granted.
    return session.onDevice
      ? { kind: "needs_connection" }
      : { kind: "off", settings: session.ios };
  if (code === "service-not-allowed") return { kind: "off", settings: false };
  // audio-capture, interrupted, unknown and the rest: the recording goes on,
  // and the preview stops without a message.
  return HIDDEN;
}

/** The words so far: every final phrase, then the one still being heard. */
export class LiveWords {
  private finals = "";
  private interim = "";

  add(transcript: string, final: boolean): string {
    const words = transcript.trim();
    if (final) {
      this.finals = join(this.finals, words);
      this.interim = "";
    } else this.interim = words;
    return this.text();
  }

  /** A new recognizer session: what was being heard is gone unless it was final. */
  restart(): void {
    this.interim = "";
  }

  text(): string {
    const all = join(this.finals, this.interim);
    if (all.length <= KEEP_CHARS) return all;
    const tail = all.slice(all.length - KEEP_CHARS);
    const space = tail.indexOf(" ");
    return space < 0 ? tail : tail.slice(space + 1);
  }
}

const join = (a: string, b: string) => (a && b ? `${a} ${b}` : a || b);

/**
 * One hold's preview. `begin` after the recording started; `end` on release,
 * discard or unmount. Every callback after `end` is ignored, so a late result
 * never shows on the next hold.
 */
export function livePreview(
  recognizer: Recognizer,
  phone: { online: () => boolean; lang: string; ios: boolean },
  show: (preview: LivePreview) => void,
) {
  let hold = 0;
  let live = false;
  let restarts = 0;
  let words = new LiveWords();
  let fellBack = false;
  let onNetwork = false;

  const run = (currentHold: number, onDevice: boolean) => {
    recognizer.start({ lang: phone.lang, onDevice }, (event) => {
      if (!live || currentHold !== hold) return;
      if (event.kind === "result") {
        show({
          kind: "listening",
          text: words.add(event.transcript, event.final),
        });
        return;
      }
      if (event.kind === "error") {
        // Both platforms can lack the model for a particular language.
        if (
          onDevice &&
          (event.code === "not-allowed" ||
            event.code === "language-not-supported") &&
          !fellBack &&
          phone.online()
        ) {
          fellBack = true;
          onNetwork = true;
          return;
        }
        const preview = previewOfError(event.code, {
          onDevice,
          ios: phone.ios,
        });
        if (preview) {
          live = false;
          guard(() => recognizer.abort());
          show(preview);
        }
        return;
      }
      // The recognizer stopped on its own (a pause, or Android's one-shot
      // sessions): start again while the person still holds.
      if (restarts >= MAX_RESTARTS) {
        live = false;
        return;
      }
      restarts += 1;
      words.restart();
      guard(() => run(currentHold, onDevice && !onNetwork));
    });
  };

  // Runs inside the recognizer's own callbacks: a throw there never reaches
  // the recording; the preview just stops.
  const guard = (step: () => void) => {
    try {
      step();
    } catch {
      if (live) {
        live = false;
        show(HIDDEN);
      }
    }
  };

  return {
    async begin(): Promise<void> {
      const currentHold = ++hold;
      live = true;
      restarts = 0;
      fellBack = false;
      onNetwork = false;
      words = new LiveWords();
      let plan: ReturnType<typeof recognitionPlan>;
      try {
        plan = recognitionPlan({
          available: recognizer.available(),
          onDeviceSupported: recognizer.onDeviceSupported(),
          online: phone.online(),
        });
        if ("kind" in plan) {
          live = false;
          show(plan);
          return;
        }
        show({ kind: "listening", text: "" });
        const permission = await recognizer.permission();
        if (!live || currentHold !== hold) return;
        if (!permission.granted) {
          live = false;
          show({ kind: "off", settings: phone.ios });
          return;
        }
        run(currentHold, plan.onDevice);
      } catch {
        // A recognizer that throws never stops the recording.
        if (live && currentHold === hold) {
          live = false;
          show(HIDDEN);
        }
      }
    },
    end(): void {
      const was = live;
      live = false;
      if (was)
        try {
          recognizer.abort();
        } catch {}
      show(HIDDEN);
    },
  };
}
