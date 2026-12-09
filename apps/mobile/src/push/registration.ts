import type { PushMode } from "@hum/session";

/**
 * Whether this phone session asks its self-hosted Hum for pushes (#414,
 * Notifications rule 10). A reducer: each event gives the next state and the
 * effects `phone.ts` runs, whose results come back as events. Pure, so Node
 * tests drive it.
 *
 * Hum Cloud (`push_mode` null) and Off never register; neither does a
 * person with no inbox. Fetch and Sealed ask for permission, get the
 * provider's device token and register it with the phone's sealed key, in
 * both modes, so a switch to Sealed needs nothing new from the phone.
 */

export type PushPlatform = "ios" | "android";

/** `POST /api/push/device`'s body. */
export interface DeviceRegistration {
  platform: PushPlatform;
  token: string;
  sealed_key: string | null;
}

export type Phase =
  /** Nothing in flight; the next start asks the server's mode. */
  | "idle"
  | "reading_mode"
  /** Hum Cloud, Off, or no inbox: nothing to register. */
  | "never"
  | "asking"
  | "denied"
  | "getting_token"
  /** No device token on this build (Android without Firebase config). */
  | "unavailable"
  | "registering"
  | "registered"
  | "signed_out";

export interface RegistrationState {
  platform: PushPlatform;
  phase: Phase;
  scope: string | null;
  /** What the server last accepted from this session, or in flight. */
  sent: DeviceRegistration | null;
  /**
   * A newer token the provider handed over while `sent` was in flight,
   * registered when it ends: one register at a time, the latest last.
   */
  next: DeviceRegistration | null;
}

export type RegistrationEvent =
  /** Signed in, or back in the foreground. */
  | { kind: "start" }
  | { kind: "mode"; mode: PushMode | null | "no_inbox" }
  /** No answer about the mode: try again at the next start. */
  | { kind: "mode_failed" }
  | { kind: "permission"; granted: boolean }
  | { kind: "token"; token: string | null; sealedKey: string | null }
  /** The provider handed the phone a new device token. */
  | { kind: "token_changed"; token: string; sealedKey: string | null }
  | { kind: "register_done"; ok: boolean; scope?: string | null }
  | { kind: "signed_out" };

export type RegistrationEffect =
  | { kind: "read_mode" }
  | { kind: "ask_permission" }
  | { kind: "get_token" }
  /** Hands the iOS extension this server and session, where allowed. */
  | { kind: "set_wake_access"; scope: string }
  | { kind: "register"; body: DeviceRegistration }
  | { kind: "unregister" }
  | { kind: "clear_wake_access" };

export interface Step {
  state: RegistrationState;
  effects: RegistrationEffect[];
}

export function initialRegistration(platform: PushPlatform): RegistrationState {
  return { platform, phase: "idle", scope: null, sent: null, next: null };
}

/** Modes that never register. */
const NEVER: readonly (PushMode | null | "no_inbox")[] = [
  null,
  "off",
  "no_inbox",
];

/** Phases a start begins again from; the rest have a step in flight. */
const RESTARTS: readonly Phase[] = [
  "idle",
  "never",
  "denied",
  "unavailable",
  "registered",
];

function sameRegistration(
  a: DeviceRegistration | null,
  b: DeviceRegistration,
): boolean {
  return (
    a !== null &&
    a.platform === b.platform &&
    a.token === b.token &&
    a.sealed_key === b.sealed_key
  );
}

function stay(state: RegistrationState): Step {
  return { state, effects: [] };
}

function to(
  state: RegistrationState,
  phase: Phase,
  ...effects: RegistrationEffect[]
): Step {
  return { state: { ...state, phase }, effects };
}

function registered(state: RegistrationState): Step {
  return state.scope
    ? to(state, "registered", { kind: "set_wake_access", scope: state.scope })
    : to(state, "registered");
}

function register(state: RegistrationState, body: DeviceRegistration): Step {
  return {
    state: {
      ...state,
      phase: "registering",
      scope: null,
      sent: body,
      next: null,
    },
    effects: [{ kind: "register", body }],
  };
}

type Handlers = {
  [K in RegistrationEvent["kind"]]: (
    state: RegistrationState,
    event: Extract<RegistrationEvent, { kind: K }>,
  ) => Step;
};

const HANDLERS: Handlers = {
  start: (state) =>
    RESTARTS.includes(state.phase)
      ? to(state, "reading_mode", { kind: "read_mode" })
      : stay(state),
  mode: (state, event) => {
    if (state.phase !== "reading_mode") return stay(state);
    return NEVER.includes(event.mode)
      ? to(state, "never")
      : to(state, "asking", { kind: "ask_permission" });
  },
  mode_failed: (state) =>
    state.phase === "reading_mode" ? to(state, "idle") : stay(state),
  permission: (state, event) => {
    if (state.phase !== "asking") return stay(state);
    return event.granted
      ? to(state, "getting_token", { kind: "get_token" })
      : to(state, "denied");
  },
  token: (state, event) => {
    if (state.phase !== "getting_token") return stay(state);
    if (event.token === null) return to(state, "unavailable");
    const body: DeviceRegistration = {
      platform: state.platform,
      token: event.token,
      sealed_key: event.sealedKey,
    };
    // Already on the server: nothing to send again.
    return sameRegistration(state.sent, body)
      ? registered(state)
      : register(state, body);
  },
  token_changed: (state, event) => {
    const body: DeviceRegistration = {
      platform: state.platform,
      token: event.token,
      sealed_key: event.sealedKey,
    };
    const fresh = !sameRegistration(state.sent, body);
    if (state.phase === "registering")
      return stay({ ...state, next: fresh ? body : null });
    if (state.phase !== "registered" && state.phase !== "unavailable")
      return stay(state);
    return fresh ? register(state, body) : stay(state);
  },
  register_done: (state, event) => {
    if (state.phase !== "registering") return stay(state);
    // A failed register drops `next` too: the next start reads the token.
    if (!event.ok)
      return {
        state: { ...state, phase: "idle", scope: null, sent: null, next: null },
        effects: [],
      };
    if (state.next) return register(state, state.next);
    return registered({
      ...state,
      scope: state.platform === "ios" ? (event.scope ?? null) : null,
    });
  },
  signed_out: (state) =>
    state.phase === "signed_out"
      ? stay(state)
      : {
          state: {
            ...state,
            phase: "signed_out",
            scope: null,
            sent: null,
            next: null,
          },
          effects: [{ kind: "clear_wake_access" }, { kind: "unregister" }],
        },
};

export function step(state: RegistrationState, event: RegistrationEvent): Step {
  const handle = HANDLERS[event.kind] as (
    state: RegistrationState,
    event: RegistrationEvent,
  ) => Step;
  return handle(state, event);
}
