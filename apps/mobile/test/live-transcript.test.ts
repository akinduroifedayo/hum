import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  HIDDEN,
  KEEP_CHARS,
  type LivePreview,
  LiveWords,
  livePreview,
  MAX_RESTARTS,
  previewOfError,
  type Recognizer,
  type RecognizerEvent,
  type RecognizerStart,
  recognitionPlan,
} from "../src/work-orders/live-transcript.ts";

// Dana Reyes holds to talk while closing WO-1048 at CP-04 (#408, DESIGN.md
// "Live transcript (#408)"): the words show as she speaks and are never kept.

function fakeRecognizer(
  over: Partial<{
    available: boolean;
    onDevice: boolean;
    granted: boolean;
    throws: boolean;
  }> = {},
) {
  const starts: RecognizerStart[] = [];
  const listeners: ((e: RecognizerEvent) => void)[] = [];
  let aborts = 0;
  let asked = 0;
  const recognizer: Recognizer = {
    available: () => over.available ?? true,
    onDeviceSupported: () => over.onDevice ?? true,
    permission: async () => {
      asked += 1;
      if (over.throws) throw new Error("no recognizer module");
      return { granted: over.granted ?? true, canAskAgain: true };
    },
    start: (options, l) => {
      starts.push(options);
      listeners.push(l);
    },
    abort: () => {
      aborts += 1;
    },
  };
  return {
    recognizer,
    starts,
    emit: (e: RecognizerEvent, session = listeners.length - 1) =>
      listeners[session]?.(e),
    aborts: () => aborts,
    asked: () => asked,
  };
}

function run(
  fake: ReturnType<typeof fakeRecognizer>,
  phone: Partial<{ online: boolean; ios: boolean }> = {},
) {
  const shown: LivePreview[] = [];
  const preview = livePreview(
    fake.recognizer,
    {
      online: () => phone.online ?? true,
      lang: "en-US",
      ios: phone.ios ?? true,
    },
    (p) => shown.push(p),
  );
  return { preview, shown, last: () => shown.at(-1) };
}

describe("the words while Dana holds to talk (#408)", () => {
  it("shows interim words, then keeps each final phrase and adds the next", async () => {
    const fake = fakeRecognizer();
    const { preview, last } = run(fake);
    await preview.begin();
    assert.deepEqual(last(), { kind: "listening", text: "" });
    fake.emit({ kind: "result", transcript: "Gripper air", final: false });
    assert.deepEqual(last(), { kind: "listening", text: "Gripper air" });
    fake.emit({
      kind: "result",
      transcript: "Gripper air leak at the manifold.",
      final: true,
    });
    fake.emit({ kind: "result", transcript: "Replaced the", final: false });
    assert.deepEqual(last(), {
      kind: "listening",
      text: "Gripper air leak at the manifold. Replaced the",
    });
  });

  it("listens on the phone when it can, so it works offline", async () => {
    const fake = fakeRecognizer({ onDevice: true });
    await run(fake, { online: false }).preview.begin();
    assert.deepEqual(fake.starts, [{ lang: "en-US", onDevice: true }]);
  });

  it("asks for speech permission only once the hold has started", async () => {
    const fake = fakeRecognizer();
    const { preview } = run(fake);
    assert.equal(fake.asked(), 0);
    await preview.begin();
    assert.equal(fake.asked(), 1);
  });

  it("clears on release and ignores anything the recognizer says after", async () => {
    const fake = fakeRecognizer();
    const { preview, shown, last } = run(fake);
    await preview.begin();
    fake.emit({ kind: "result", transcript: "Seal jaw", final: false });
    preview.end();
    assert.equal(fake.aborts(), 1);
    assert.deepEqual(last(), HIDDEN);
    const count = shown.length;
    fake.emit({ kind: "result", transcript: "late words", final: true });
    fake.emit({ kind: "end" });
    assert.equal(shown.length, count);
    assert.equal(fake.starts.length, 1, "no restart after release");
  });

  it("starts the next hold empty", async () => {
    const fake = fakeRecognizer();
    const { preview, last } = run(fake);
    await preview.begin();
    fake.emit({ kind: "result", transcript: "First note", final: true });
    preview.end();
    await preview.begin();
    fake.emit(
      { kind: "result", transcript: "Late first note", final: true },
      0,
    );
    fake.emit({ kind: "end" }, 0);
    assert.deepEqual(last(), { kind: "listening", text: "" });
    assert.equal(fake.starts.length, 2);
    fake.emit({ kind: "result", transcript: "Second", final: false });
    assert.deepEqual(last(), { kind: "listening", text: "Second" });
  });

  it("ignores a permission result from a hold that ended", async () => {
    const fake = fakeRecognizer();
    const { preview } = run(fake);
    let grantFirst: () => void = () => assert.fail("first hold did not ask");
    const firstPermission = new Promise<{ granted: true; canAskAgain: true }>(
      (resolve) => {
        grantFirst = () => resolve({ granted: true, canAskAgain: true });
      },
    );
    const permission = fake.recognizer.permission;
    fake.recognizer.permission = () => firstPermission;
    const first = preview.begin();
    preview.end();
    fake.recognizer.permission = permission;
    await preview.begin();
    grantFirst();
    await first;
    assert.equal(fake.starts.length, 1);
  });

  it("starts again when the recognizer stops on a pause, keeping the final words", async () => {
    const fake = fakeRecognizer();
    const { preview, last } = run(fake);
    await preview.begin();
    fake.emit({ kind: "result", transcript: "Bearing noisy.", final: true });
    fake.emit({ kind: "result", transcript: "half heard", final: false });
    fake.emit({ kind: "error", code: "no-speech" });
    fake.emit({ kind: "end" });
    assert.equal(fake.starts.length, 2);
    fake.emit({ kind: "result", transcript: "Greased it", final: false });
    assert.deepEqual(last(), {
      kind: "listening",
      text: "Bearing noisy. Greased it",
    });
  });

  it("gives up quietly after too many restarts in one hold", async () => {
    const fake = fakeRecognizer();
    const { preview } = run(fake);
    await preview.begin();
    for (let i = 0; i < MAX_RESTARTS + 5; i++) fake.emit({ kind: "end" });
    assert.equal(fake.starts.length, MAX_RESTARTS + 1);
  });

  it("never throws into the recording when the recognizer fails", async () => {
    const fake = fakeRecognizer({ throws: true });
    const { preview, last } = run(fake);
    await preview.begin();
    assert.deepEqual(last(), HIDDEN);
  });
});

describe("when the live words can't show (#408)", () => {
  it("says they need a connection when offline with no on-device model", async () => {
    const fake = fakeRecognizer({ onDevice: false });
    const { preview, last } = run(fake, { online: false });
    await preview.begin();
    assert.deepEqual(last(), { kind: "needs_connection" });
    assert.equal(fake.starts.length, 0);
  });

  it("uses the network recognizer when online without an on-device model", async () => {
    const fake = fakeRecognizer({ onDevice: false });
    await run(fake, { online: true }).preview.begin();
    assert.deepEqual(fake.starts, [{ lang: "en-US", onDevice: false }]);
  });

  it("says they're off when speech permission is refused, with Open Settings on iOS only", async () => {
    for (const ios of [true, false]) {
      const fake = fakeRecognizer({ granted: false });
      const { preview, last } = run(fake, { ios });
      await preview.begin();
      assert.deepEqual(last(), { kind: "off", settings: ios });
      assert.equal(fake.starts.length, 0);
    }
  });

  it("says they're off without a button when the phone has no recognizer", async () => {
    const fake = fakeRecognizer({ available: false });
    const { preview, last } = run(fake, { ios: false });
    await preview.begin();
    assert.deepEqual(last(), { kind: "off", settings: false });
  });

  it("listens over the network when online and the on-device model is missing", async () => {
    for (const code of ["not-allowed", "language-not-supported"]) {
      const fake = fakeRecognizer();
      const { preview, last } = run(fake, { online: true });
      await preview.begin();
      fake.emit({ kind: "error", code });
      fake.emit({ kind: "end" });
      assert.deepEqual(fake.starts.at(-1), { lang: "en-US", onDevice: false });
      fake.emit({ kind: "result", transcript: "Belt tension", final: false });
      assert.deepEqual(last(), { kind: "listening", text: "Belt tension" });
    }
  });

  it("stops the preview quietly when a restart throws", async () => {
    const fake = fakeRecognizer();
    const { preview, last } = run(fake);
    await preview.begin();
    fake.recognizer.start = () => {
      throw new Error("recognizer gone");
    };
    fake.emit({ kind: "end" });
    assert.deepEqual(last(), HIDDEN);
  });

  it("treats iOS's not-allowed on an on-device session as a missing model when offline", async () => {
    const fake = fakeRecognizer();
    const { preview, last } = run(fake, { online: false });
    await preview.begin();
    fake.emit({ kind: "error", code: "not-allowed" });
    assert.deepEqual(last(), { kind: "needs_connection" });
    assert.equal(fake.aborts(), 1);
    fake.emit({ kind: "end" });
    assert.equal(fake.starts.length, 1, "no restart after a refusal");
  });

  it("maps each recognizer error to what the area shows", () => {
    const online = { onDevice: false, ios: true };
    assert.deepEqual(previewOfError("network", online), {
      kind: "needs_connection",
    });
    assert.deepEqual(previewOfError("language-not-supported", online), {
      kind: "needs_connection",
    });
    assert.deepEqual(previewOfError("not-allowed", online), {
      kind: "off",
      settings: true,
    });
    assert.deepEqual(previewOfError("service-not-allowed", online), {
      kind: "off",
      settings: false,
    });
    assert.equal(previewOfError("no-speech", online), null);
    assert.equal(previewOfError("speech-timeout", online), null);
    assert.deepEqual(previewOfError("audio-capture", online), HIDDEN);
    assert.deepEqual(previewOfError("interrupted", online), HIDDEN);
  });

  it("plans on-device first, then the network, then says why not", () => {
    assert.deepEqual(
      recognitionPlan({
        available: true,
        onDeviceSupported: true,
        online: false,
      }),
      { onDevice: true },
    );
    assert.deepEqual(
      recognitionPlan({
        available: true,
        onDeviceSupported: false,
        online: true,
      }),
      { onDevice: false },
    );
    assert.deepEqual(
      recognitionPlan({
        available: true,
        onDeviceSupported: false,
        online: false,
      }),
      { kind: "needs_connection" },
    );
    assert.deepEqual(
      recognitionPlan({
        available: false,
        onDeviceSupported: true,
        online: true,
      }),
      { kind: "off", settings: false },
    );
  });
});

describe("how much of a long note the area keeps (#408)", () => {
  it("keeps only the last words, starting on a whole word", () => {
    const words = new LiveWords();
    const phrase = "Replaced the pneumatic gripper fitting at the manifold.";
    for (let i = 0; i < 40; i++) words.add(phrase, true);
    const text = words.text();
    assert.ok(text.length <= KEEP_CHARS);
    assert.ok(text.endsWith("manifold."));
    assert.ok(phrase.split(" ").includes(text.split(" ")[0] as string));
  });
});
