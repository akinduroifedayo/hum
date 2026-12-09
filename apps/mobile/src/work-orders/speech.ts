import { ExpoSpeechRecognitionModule } from "expo-speech-recognition";
import { Linking, Platform } from "react-native";
import type {
  Recognizer,
  RecognizerEvent,
  RecognizerStart,
} from "./live-transcript.ts";

// The phone's speech recognizer for the live transcript (#408): iOS
// SFSpeechRecognizer and Android SpeechRecognizer via expo-speech-recognition.
// Only the words are used; it saves no audio (the recording is expo-audio's).

type Subscription = { remove(): void };

let session: Subscription[] = [];
let abortState: "pending" | "acknowledged" | undefined;
let pendingStart: (() => void) | undefined;

const drop = () => {
  for (const s of session) s.remove();
  session = [];
};

function startSession(
  { lang, onDevice }: RecognizerStart,
  listener: (event: RecognizerEvent) => void,
) {
  drop();
  session = [
    ExpoSpeechRecognitionModule.addListener("result", (event) => {
      if (abortState) return;
      listener({
        kind: "result",
        transcript: event.results[0]?.transcript ?? "",
        final: event.isFinal,
      });
    }),
    ExpoSpeechRecognitionModule.addListener("error", (event) => {
      if (!abortState) listener({ kind: "error", code: event.error });
      else if (event.error === "aborted") abortState = "acknowledged";
    }),
    ExpoSpeechRecognitionModule.addListener("end", () => {
      // A natural end may be queued ahead of the explicit abort's events.
      if (abortState === "pending") return;
      drop();
      if (!abortState) {
        listener({ kind: "end" });
        return;
      }
      abortState = undefined;
      const start = pendingStart;
      pendingStart = undefined;
      start?.();
    }),
  ];
  try {
    ExpoSpeechRecognitionModule.start({
      lang,
      interimResults: true,
      maxAlternatives: 1,
      continuous: true,
      requiresOnDeviceRecognition: onDevice,
      addsPunctuation: true,
      // i18n-ignore: an iOS recognizer option, not words
      iosTaskHint: "dictation",
      // expo-audio is recording in the same session: keep its category and
      // don't switch the mode under it.
      iosCategory: {
        category: "playAndRecord",
        categoryOptions: ["defaultToSpeaker", "allowBluetooth"],
        mode: "default",
      },
    });
  } catch {
    drop();
    listener({ kind: "error", code: "unknown" });
  }
}

export const phoneRecognizer: Recognizer = {
  available: () => ExpoSpeechRecognitionModule.isRecognitionAvailable(),
  onDeviceSupported: () =>
    ExpoSpeechRecognitionModule.supportsOnDeviceRecognition(),
  async permission() {
    const now =
      await ExpoSpeechRecognitionModule.getSpeechRecognizerPermissionsAsync();
    if (now.granted || !now.canAskAgain)
      return { granted: now.granted, canAskAgain: now.canAskAgain };
    // First hold only: the microphone ask has already come (DESIGN.md).
    const asked =
      await ExpoSpeechRecognitionModule.requestSpeechRecognizerPermissionsAsync();
    return { granted: asked.granted, canAskAgain: asked.canAskAgain };
  },
  start(options, listener) {
    // Native events carry no session ID. Keep this hold out of the native
    // recognizer until the previous abort's terminal event is delivered.
    if (abortState) {
      pendingStart = () => startSession(options, listener);
      return;
    }
    startSession(options, listener);
  },
  abort() {
    pendingStart = undefined;
    if (abortState || session.length === 0) return;
    abortState = "pending";
    try {
      ExpoSpeechRecognitionModule.abort();
    } catch (error) {
      abortState = undefined;
      drop();
      throw error;
    }
  },
  ...(Platform.OS === "ios"
    ? { openSettings: () => void Linking.openSettings() }
    : {}),
};

/** The phone's language, for the recognizer; people may speak any language. */
export function phoneLang(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || "en-US";
  } catch {
    return "en-US";
  }
}
