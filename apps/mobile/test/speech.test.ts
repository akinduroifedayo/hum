import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { it } from "node:test";
import {
  type LivePreview,
  livePreview,
} from "../src/work-orders/live-transcript.ts";

type NativeEvent = {
  error?: string;
  results?: { transcript: string }[];
  isFinal?: boolean;
};

const listeners = new Map<string, (event: NativeEvent) => void>();
let starts = 0;
let aborts = 0;

export const Platform = { OS: "android" };
export const Linking = {};
export const ExpoSpeechRecognitionModule = {
  addListener(name: string, listener: (event: NativeEvent) => void) {
    listeners.set(name, listener);
    return { remove: () => listeners.delete(name) };
  },
  isRecognitionAvailable: () => true,
  supportsOnDeviceRecognition: () => true,
  getSpeechRecognizerPermissionsAsync: async () => ({ granted: true }),
  start: () => {
    starts++;
  },
  abort: () => {
    aborts++;
  },
};

const emit = (name: string, event: NativeEvent = {}) =>
  listeners.get(name)?.(event);

it("waits for the explicit native abort across quick holds", async () => {
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        specifier === "expo-speech-recognition" ||
        specifier === "react-native"
      ) {
        return { url: import.meta.url, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  const { phoneRecognizer } = await import(
    "../src/work-orders/speech.ts"
  ).finally(() => hooks.deregister());
  const states: LivePreview[] = [];
  const preview = livePreview(
    phoneRecognizer,
    { online: () => false, lang: "en-US", ios: false },
    (state) => states.push(state),
  );

  for (const missingModel of [false, true]) {
    await preview.begin();
    const previousStarts = starts;
    const previousAborts = aborts;
    if (missingModel) emit("error", { error: "language-not-supported" });
    preview.end();
    await preview.begin();
    emit("end");
    assert.equal(starts, previousStarts);
    assert.equal(aborts, previousAborts + 1);
    emit("error", { error: "aborted" });
    emit("end");
    assert.equal(starts, previousStarts + 1);
    emit("result", { results: [{ transcript: "New hold" }] });
    assert.deepEqual(states.at(-1), { kind: "listening", text: "New hold" });

    preview.end();
    emit("error", { error: "aborted" });
    emit("end");
  }
});
