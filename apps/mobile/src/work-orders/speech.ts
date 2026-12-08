import { ExpoSpeechRecognitionModule } from "expo-speech-recognition";
import { Linking, Platform } from "react-native";
import type { Recognizer, RecognizerEvent } from "./live-transcript.ts";

// The phone's speech recognizer for the live transcript (#408): iOS
// SFSpeechRecognizer and Android SpeechRecognizer via expo-speech-recognition.
// Only the words are used; it saves no audio (the recording is expo-audio's).

type Subscription = { remove(): void };

let session: Subscription[] = [];

const drop = () => {
  for (const s of session) s.remove();
  session = [];
};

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
  start({ lang, onDevice }, listener: (e: RecognizerEvent) => void) {
    drop();
    session = [
      ExpoSpeechRecognitionModule.addListener("result", (e) =>
        listener({
          kind: "result",
          transcript: e.results[0]?.transcript ?? "",
          final: e.isFinal,
        }),
      ),
      ExpoSpeechRecognitionModule.addListener("error", (e) =>
        listener({ kind: "error", code: e.error }),
      ),
      ExpoSpeechRecognitionModule.addListener("end", () => {
        drop();
        listener({ kind: "end" });
      }),
    ];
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
  },
  abort() {
    drop();
    ExpoSpeechRecognitionModule.abort();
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
