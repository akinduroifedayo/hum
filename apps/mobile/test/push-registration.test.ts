import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  initialRegistration,
  type RegistrationEffect,
  type RegistrationEvent,
  type RegistrationState,
  step,
} from "../src/push/registration.ts";

const KEY = "BPq3x-sealed-key-for-tests";

/** Runs events in order, collecting every effect. */
function run(
  events: RegistrationEvent[],
  from: RegistrationState = initialRegistration("ios"),
): { state: RegistrationState; effects: RegistrationEffect[] } {
  let state = from;
  const effects: RegistrationEffect[] = [];
  for (const event of events) {
    const next = step(state, event);
    state = next.state;
    effects.push(...next.effects);
  }
  return { state, effects };
}

function kinds(effects: RegistrationEffect[]): string[] {
  return effects.map((e) => e.kind);
}

const toRegistered: RegistrationEvent[] = [
  { kind: "start" },
  { kind: "mode", mode: "fetch" },
  { kind: "permission", granted: true },
  { kind: "token", token: "apns-token-1", sealedKey: KEY },
  { kind: "register_done", ok: true, scope: "a".repeat(64) },
];

describe("push registration", () => {
  it("reads the server's mode first", () => {
    assert.deepEqual(run([{ kind: "start" }]).effects, [{ kind: "read_mode" }]);
  });

  it("never registers on Hum Cloud, with push Off, or with no inbox", () => {
    for (const mode of [null, "off", "no_inbox"] as const) {
      const { state, effects } = run([
        { kind: "start" },
        { kind: "mode", mode },
        { kind: "permission", granted: true },
        { kind: "token", token: "apns-token-1", sealedKey: KEY },
      ]);
      assert.equal(state.phase, "never", String(mode));
      assert.deepEqual(kinds(effects), ["read_mode"], String(mode));
    }
  });

  it("registers the token with the sealed key in Fetch mode", () => {
    const { state, effects } = run(toRegistered);
    assert.equal(state.phase, "registered");
    assert.deepEqual(effects, [
      { kind: "read_mode" },
      { kind: "ask_permission" },
      { kind: "get_token" },
      {
        kind: "register",
        body: { platform: "ios", token: "apns-token-1", sealed_key: KEY },
      },
      { kind: "set_wake_access", scope: "a".repeat(64) },
    ]);
  });

  it("publishes iOS wake access only after a scoped registration succeeds", () => {
    const registering = run(toRegistered.slice(0, 4));
    assert.ok(!kinds(registering.effects).includes("set_wake_access"));
    const [done] = toRegistered.slice(4);
    assert.ok(done);
    assert.deepEqual(run([done], registering.state).effects, [
      { kind: "set_wake_access", scope: "a".repeat(64) },
    ]);
    assert.deepEqual(
      run([{ kind: "register_done", ok: false }, done], registering.state)
        .effects,
      [],
    );
    assert.deepEqual(
      run([{ kind: "signed_out" }, done], registering.state).effects.map(
        (effect) => effect.kind,
      ),
      ["clear_wake_access", "unregister"],
    );
  });

  it("registers in Sealed mode the same way", () => {
    const { effects } = run(
      [
        { kind: "start" },
        { kind: "mode", mode: "sealed" },
        { kind: "permission", granted: true },
        { kind: "token", token: "fcm-token-1", sealedKey: KEY },
      ],
      initialRegistration("android"),
    );
    assert.deepEqual(effects.at(-1), {
      kind: "register",
      body: { platform: "android", token: "fcm-token-1", sealed_key: KEY },
    });
  });

  it("sends a null key when the phone has no key module", () => {
    const { effects } = run([
      { kind: "start" },
      { kind: "mode", mode: "sealed" },
      { kind: "permission", granted: true },
      { kind: "token", token: "apns-token-1", sealedKey: null },
    ]);
    assert.deepEqual(effects.at(-1), {
      kind: "register",
      body: { platform: "ios", token: "apns-token-1", sealed_key: null },
    });
  });

  it("stops when permission is denied", () => {
    const { state, effects } = run([
      { kind: "start" },
      { kind: "mode", mode: "fetch" },
      { kind: "permission", granted: false },
    ]);
    assert.equal(state.phase, "denied");
    assert.deepEqual(kinds(effects), ["read_mode", "ask_permission"]);
  });

  it("skips cleanly when the build has no device token", () => {
    const { state, effects } = run(
      [
        { kind: "start" },
        { kind: "mode", mode: "fetch" },
        { kind: "permission", granted: true },
        { kind: "token", token: null, sealedKey: KEY },
      ],
      initialRegistration("android"),
    );
    assert.equal(state.phase, "unavailable");
    assert.deepEqual(kinds(effects), [
      "read_mode",
      "ask_permission",
      "get_token",
    ]);
  });

  it("re-registers when the device token changes", () => {
    const registered = run(toRegistered).state;
    const { state, effects } = run(
      [{ kind: "token_changed", token: "apns-token-2", sealedKey: KEY }],
      registered,
    );
    assert.equal(state.phase, "registering");
    assert.deepEqual(effects, [
      {
        kind: "register",
        body: { platform: "ios", token: "apns-token-2", sealed_key: KEY },
      },
    ]);
  });

  describe("a token change while a register is in flight", () => {
    const registering = run(toRegistered.slice(0, 4)).state;
    const changed = (token: string): RegistrationEvent => ({
      kind: "token_changed",
      token,
      sealedKey: KEY,
    });
    const done: RegistrationEvent = { kind: "register_done", ok: true };
    const posted = (effects: RegistrationEffect[]) =>
      effects.flatMap((e) => (e.kind === "register" ? [e.body.token] : []));

    it("registers the new token once the first register ends", () => {
      const rotated = run([changed("apns-token-2")], registering);
      assert.deepEqual(posted(rotated.effects), [], "one register at a time");
      const first = run([done], rotated.state);
      assert.deepEqual(posted(first.effects), ["apns-token-2"]);
      const second = run([done], first.state);
      assert.equal(second.state.phase, "registered");
      assert.deepEqual(second.state.sent, {
        platform: "ios",
        token: "apns-token-2",
        sealed_key: KEY,
      });
    });

    it("sends nothing more when the token changes back", () => {
      const { state, effects } = run(
        [changed("apns-token-2"), changed("apns-token-1"), done],
        registering,
      );
      assert.deepEqual(posted(effects), []);
      assert.equal(state.phase, "registered");
      assert.equal(state.sent?.token, "apns-token-1");
    });

    it("registers only the latest of several changes", () => {
      const rotated = run(
        [
          changed("apns-token-2"),
          changed("apns-token-3"),
          changed("apns-token-4"),
        ],
        registering,
      );
      assert.deepEqual(posted(rotated.effects), []);
      const { state, effects } = run([done, done], rotated.state);
      assert.deepEqual(posted(effects), ["apns-token-4"]);
      assert.equal(state.phase, "registered");
      assert.equal(state.sent?.token, "apns-token-4");
    });
  });

  it("ignores a token change that brings the same token", () => {
    const registered = run(toRegistered).state;
    const { effects } = run(
      [{ kind: "token_changed", token: "apns-token-1", sealedKey: KEY }],
      registered,
    );
    assert.deepEqual(effects, []);
  });

  it("registers once a token arrives after none was available", () => {
    const unavailable = run([
      { kind: "start" },
      { kind: "mode", mode: "fetch" },
      { kind: "permission", granted: true },
      { kind: "token", token: null, sealedKey: KEY },
    ]).state;
    const { effects } = run(
      [{ kind: "token_changed", token: "apns-token-3", sealedKey: KEY }],
      unavailable,
    );
    assert.equal(effects.at(-1)?.kind, "register");
  });

  it("doesn't register on a token change while push is denied or never", () => {
    const denied = run([
      { kind: "start" },
      { kind: "mode", mode: "fetch" },
      { kind: "permission", granted: false },
    ]).state;
    const never = run([{ kind: "start" }, { kind: "mode", mode: null }]).state;
    for (const from of [denied, never])
      assert.deepEqual(
        run([{ kind: "token_changed", token: "t", sealedKey: KEY }], from)
          .effects,
        [],
      );
  });

  it("sends nothing again when the foreground finds the same registration", () => {
    const registered = run(toRegistered).state;
    const { state, effects } = run(
      [
        { kind: "start" },
        { kind: "mode", mode: "fetch" },
        { kind: "permission", granted: true },
        { kind: "token", token: "apns-token-1", sealedKey: KEY },
      ],
      registered,
    );
    assert.equal(state.phase, "registered");
    assert.deepEqual(kinds(effects), [
      "read_mode",
      "ask_permission",
      "get_token",
      "set_wake_access",
    ]);
  });

  it("registers again from the foreground when the key is new", () => {
    const keyless = run([
      { kind: "start" },
      { kind: "mode", mode: "sealed" },
      { kind: "permission", granted: true },
      { kind: "token", token: "apns-token-1", sealedKey: null },
      { kind: "register_done", ok: true },
    ]).state;
    const { effects } = run(toRegistered.slice(0, 4), keyless);
    assert.deepEqual(effects.at(-1), {
      kind: "register",
      body: { platform: "ios", token: "apns-token-1", sealed_key: KEY },
    });
  });

  it("tries again at the next start after a failed register or mode read", () => {
    const failed = run([
      ...toRegistered.slice(0, 4),
      { kind: "register_done", ok: false },
    ]);
    assert.equal(failed.state.phase, "idle");
    assert.deepEqual(failed.state.sent, null);
    const unread = run([{ kind: "start" }, { kind: "mode_failed" }]);
    assert.equal(unread.state.phase, "idle");
    for (const from of [failed.state, unread.state])
      assert.deepEqual(run([{ kind: "start" }], from).effects, [
        { kind: "read_mode" },
      ]);
  });

  it("ignores a start while a step is in flight", () => {
    const asking = run(toRegistered.slice(0, 2)).state;
    assert.equal(asking.phase, "asking");
    assert.deepEqual(run([{ kind: "start" }], asking).effects, []);
  });

  it("ends the device and the extension's access on sign-out", () => {
    for (const before of [
      toRegistered,
      [{ kind: "start" }, { kind: "mode", mode: null }] as RegistrationEvent[],
      [],
    ]) {
      const { state, effects } = run([...before, { kind: "signed_out" }]);
      assert.equal(state.phase, "signed_out");
      assert.deepEqual(effects.slice(-2), [
        { kind: "clear_wake_access" },
        { kind: "unregister" },
      ]);
    }
  });

  it("does nothing after sign-out", () => {
    const out = run([...toRegistered, { kind: "signed_out" }]).state;
    assert.deepEqual(
      run(
        [
          { kind: "start" },
          { kind: "token_changed", token: "apns-token-9", sealedKey: KEY },
          { kind: "signed_out" },
        ],
        out,
      ).effects,
      [],
    );
  });
});
