import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createPushModeApi,
  type PushModeState,
  pushModeStart,
  readPushModeAnswer,
  stepPushMode,
} from "../src/push-mode-api.ts";

function recording(answer: () => Response) {
  const asked: { method: string; url: string; body: unknown }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    asked.push({
      method: init?.method ?? "GET",
      url: String(input),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    });
    return answer();
  };
  return { asked, fetchImpl };
}

describe("push mode api", () => {
  it("reads and sets the server's mode on the same-origin route", async () => {
    const { asked, fetchImpl } = recording(() =>
      Response.json({ mode: "sealed" }),
    );
    const api = createPushModeApi(fetchImpl);
    assert.deepEqual(await api.get(), { ok: true, value: "sealed" });
    assert.deepEqual(await api.set("sealed"), { ok: true, value: "sealed" });
    assert.deepEqual(asked, [
      { method: "GET", url: "/api/push/mode", body: null },
      { method: "PUT", url: "/api/push/mode", body: { mode: "sealed" } },
    ]);
  });

  it("refuses an answer that names no known mode", async () => {
    for (const body of [{ mode: "loud" }, {}, null, ["fetch"]]) {
      const api = createPushModeApi(
        recording(() => Response.json(body)).fetchImpl,
      );
      assert.deepEqual(readPushModeAnswer(await api.get()), { kind: "failed" });
    }
  });

  it("hides for a refusal or a Hum with no push route", async () => {
    const answers = [
      () => Response.json({ error: "forbidden" }, { status: 403 }),
      () => Response.json({ error: "not_found" }, { status: 404 }),
      () => new Response("404 Not Found", { status: 404 }),
    ];
    for (const answer of answers) {
      const api = createPushModeApi(recording(answer).fetchImpl);
      assert.deepEqual(readPushModeAnswer(await api.get()), { kind: "hidden" });
    }
  });

  it("tells a signed-out session from a failure", async () => {
    const ended = () =>
      Response.json({ error: "session_ended" }, { status: 401 });
    const out = createPushModeApi(recording(ended).fetchImpl);
    assert.deepEqual(readPushModeAnswer(await out.get()), {
      kind: "signed_out",
    });
    const down = createPushModeApi(
      recording(() => new Response("", { status: 500 })).fetchImpl,
    );
    assert.deepEqual(readPushModeAnswer(await down.get()), { kind: "failed" });
    const offline = createPushModeApi(async () => {
      throw new TypeError("Failed to fetch");
    });
    assert.deepEqual(readPushModeAnswer(await offline.set("off")), {
      kind: "failed",
    });
  });
});

const ready = (mode: "fetch" | "sealed" | "off"): PushModeState => ({
  kind: "ready",
  mode,
  pending: null,
  confirming: false,
  saveFailed: false,
});

describe("push mode state", () => {
  it("loads into the cards, a failure or nothing", () => {
    const mode = { kind: "mode", mode: "fetch" } as const;
    assert.deepEqual(
      stepPushMode(pushModeStart, {
        kind: "answered",
        answer: mode,
        saving: false,
      }),
      ready("fetch"),
    );
    assert.deepEqual(
      stepPushMode(pushModeStart, {
        kind: "answered",
        answer: { kind: "failed" },
        saving: false,
      }),
      { kind: "failed" },
    );
    assert.deepEqual(
      stepPushMode(pushModeStart, {
        kind: "answered",
        answer: { kind: "hidden" },
        saving: false,
      }),
      { kind: "hidden" },
    );
    assert.deepEqual(stepPushMode({ kind: "failed" }, { kind: "retry" }), {
      kind: "loading",
    });
  });

  it("switches fetch and sealed with no dialog, one save at a time", () => {
    const saving = stepPushMode(ready("fetch"), {
      kind: "pick",
      mode: "sealed",
    });
    assert.deepEqual(saving, { ...ready("fetch"), pending: "sealed" });
    assert.equal(stepPushMode(saving, { kind: "pick", mode: "off" }), saving);
    assert.equal(stepPushMode(saving, { kind: "pick", mode: "fetch" }), saving);
    assert.deepEqual(
      stepPushMode(saving, {
        kind: "answered",
        answer: { kind: "mode", mode: "sealed" },
        saving: true,
      }),
      ready("sealed"),
    );
    assert.deepEqual(
      stepPushMode(ready("fetch"), { kind: "pick", mode: "fetch" }),
      ready("fetch"),
    );
  });

  it("keeps the mode when a save fails", () => {
    const saving = { ...ready("fetch"), pending: "sealed" as const };
    assert.deepEqual(
      stepPushMode(saving, {
        kind: "answered",
        answer: { kind: "failed" },
        saving: true,
      }),
      { ...ready("fetch"), saveFailed: true },
    );
  });

  it("confirms Off first, and Keep push sends nothing", () => {
    const asking = stepPushMode(ready("sealed"), { kind: "pick", mode: "off" });
    assert.deepEqual(asking, { ...ready("sealed"), confirming: true });
    assert.equal(
      (asking.kind === "ready" && asking.pending) || null,
      null,
      "opening the dialog saves nothing",
    );
    assert.deepEqual(stepPushMode(asking, { kind: "cancel" }), ready("sealed"));

    const turning = stepPushMode(asking, { kind: "confirm" });
    assert.deepEqual(turning, { ...asking, pending: "off" });
    assert.equal(stepPushMode(turning, { kind: "cancel" }), turning);
    assert.equal(stepPushMode(turning, { kind: "confirm" }), turning);

    const failed = stepPushMode(turning, {
      kind: "answered",
      answer: { kind: "failed" },
      saving: true,
    });
    assert.deepEqual(failed, { ...asking, saveFailed: true });
    assert.deepEqual(
      stepPushMode(stepPushMode(failed, { kind: "confirm" }), {
        kind: "answered",
        answer: { kind: "mode", mode: "off" },
        saving: true,
      }),
      ready("off"),
    );
  });

  it("hides at once when a save is refused, and ignores stray answers", () => {
    const saving = { ...ready("fetch"), pending: "sealed" as const };
    assert.deepEqual(
      stepPushMode(saving, {
        kind: "answered",
        answer: { kind: "hidden" },
        saving: true,
      }),
      { kind: "hidden" },
    );
    const settled = ready("fetch");
    const stray = { kind: "mode", mode: "off" } as const;
    assert.equal(
      stepPushMode(settled, { kind: "answered", answer: stray, saving: true }),
      settled,
    );
    assert.equal(
      stepPushMode(settled, { kind: "answered", answer: stray, saving: false }),
      settled,
    );
  });
});
