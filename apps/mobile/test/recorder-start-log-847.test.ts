import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { logRecorderStartFailure } from "../src/work-orders/voice-capture.ts";

// #847: when the recorder won't start, the phone shows "The voice note
// didn't save" and the app's own log says why. On the iPhone Simulator the
// cause (no microphone on the Mac) was only in the native system log.

const logged = (err: unknown) => {
  const lines: unknown[][] = [];
  logRecorderStartFailure(err, (...args) => lines.push(args));
  return lines;
};

describe("a recorder that fails to start (#847)", () => {
  it("logs the underlying error once, under a fixed label", () => {
    const err = new Error("AudioConverterNew returned -50 from 0 ch");
    const lines = logged(err);
    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.[0], "voice note recorder failed to start:");
    assert.match(String(lines[0]?.[1]), /AudioConverterNew returned -50/);
  });

  it("keeps the native error code where the module gives one", () => {
    const err = Object.assign(new Error("Could not find default device"), {
      code: "ERR_RECORDER_PREPARE",
    });
    const [line] = logged(err);
    assert.match(String(line?.[1]), /ERR_RECORDER_PREPARE/);
    assert.match(String(line?.[1]), /Could not find default device/);
  });

  it("logs a thrown non-error as text", () => {
    const [line] = logged("recorder busy");
    assert.match(String(line?.[1]), /recorder busy/);
  });

  it("logs only the error, never other fields it carries", () => {
    const err = Object.assign(new Error("prepare failed"), {
      uri: "file:///private/person-recording.m4a",
      info: { personId: "p-1" },
    });
    const [line] = logged(err);
    assert.equal(line?.length, 2);
    assert.doesNotMatch(String(line?.[1]), /person-recording|p-1/);
  });

  it("goes to console.error by default, the app's logging route", () => {
    const original = console.error;
    const seen: unknown[][] = [];
    console.error = (...args: unknown[]) => {
      seen.push(args);
    };
    try {
      logRecorderStartFailure(new Error("no input device"));
    } finally {
      console.error = original;
    }
    assert.equal(seen.length, 1);
    assert.match(String(seen[0]?.[1]), /no input device/);
  });
});
