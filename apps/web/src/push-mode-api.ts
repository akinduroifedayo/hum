import { isPushMode, type PushMode } from "@hum/session";
import * as api from "./api-call.ts";

export type { PushMode };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function parsePushMode(body: unknown): PushMode {
  if (!isObject(body) || !isPushMode(body.mode))
    throw new Error("bad push mode");
  return body.mode;
}

export type PushModeError = {
  error:
    | "forbidden"
    | "not_found"
    | "bad_request"
    | "signed_out"
    | "session_ended";
};

function parseError(body: unknown): PushModeError | null {
  if (!isObject(body)) return null;
  const code = body.error;
  return code === "forbidden" ||
    code === "not_found" ||
    code === "bad_request" ||
    code === "signed_out" ||
    code === "session_ended"
    ? { error: code }
    : null;
}

export type PushModeResult = api.Result<PushMode, PushModeError>;

export interface PushModeApi {
  get(signal?: AbortSignal): Promise<PushModeResult>;
  set(mode: PushMode, signal?: AbortSignal): Promise<PushModeResult>;
}

export const PUSH_MODE_PATH = "/api/push/mode";

export function createPushModeApi(
  fetchImpl: api.Fetch = api.humFetch,
): PushModeApi {
  const call = api.createCaller(fetchImpl, parseError);
  const withSignal = (signal?: AbortSignal) =>
    signal === undefined ? {} : { signal };
  return {
    get: (signal) =>
      call(
        PUSH_MODE_PATH,
        { method: "GET", ...withSignal(signal) },
        parsePushMode,
      ),
    set: (mode, signal) =>
      call(
        PUSH_MODE_PATH,
        { method: "PUT", body: { mode }, ...withSignal(signal) },
        parsePushMode,
      ),
  };
}

export type PushModeAnswer =
  | { kind: "mode"; mode: PushMode }
  | { kind: "hidden" }
  | { kind: "signed_out" }
  | { kind: "failed" };

export function readPushModeAnswer(result: PushModeResult): PushModeAnswer {
  if (result.ok) return { kind: "mode", mode: result.value };
  const { error } = result.error;
  if (error === "signed_out" || error === "session_ended")
    return { kind: "signed_out" };
  if (error === "forbidden" || error === "not_found") return { kind: "hidden" };
  // An absent route answers a plain 404 with no JSON error.
  if (
    error === "server_error" &&
    "status" in result.error &&
    result.error.status === 404
  )
    return { kind: "hidden" };
  return { kind: "failed" };
}

export type PushModeState =
  | { kind: "loading" }
  | { kind: "hidden" }
  | { kind: "failed" }
  | {
      kind: "ready";
      mode: PushMode;
      pending: PushMode | null;
      confirming: boolean;
      saveFailed: boolean;
    };

export type PushModeEvent =
  | { kind: "answered"; answer: PushModeAnswer; saving: boolean }
  | { kind: "retry" }
  | { kind: "pick"; mode: PushMode }
  | { kind: "cancel" }
  | { kind: "confirm" };

export const pushModeStart: PushModeState = { kind: "loading" };

export function stepPushMode(
  state: PushModeState,
  event: PushModeEvent,
): PushModeState {
  switch (event.kind) {
    case "answered": {
      const { answer } = event;
      if (answer.kind === "hidden") return { kind: "hidden" };
      if (event.saving) {
        if (state.kind !== "ready" || state.pending === null) return state;
        if (answer.kind === "mode")
          return {
            kind: "ready",
            mode: answer.mode,
            pending: null,
            confirming: false,
            saveFailed: false,
          };
        return { ...state, pending: null, saveFailed: true };
      }
      if (state.kind !== "loading") return state;
      return answer.kind === "mode"
        ? {
            kind: "ready",
            mode: answer.mode,
            pending: null,
            confirming: false,
            saveFailed: false,
          }
        : { kind: "failed" };
    }
    case "retry":
      return state.kind === "failed" ? { kind: "loading" } : state;
    case "pick":
      if (
        state.kind !== "ready" ||
        state.pending !== null ||
        state.confirming ||
        event.mode === state.mode
      )
        return state;
      return event.mode === "off"
        ? { ...state, confirming: true, saveFailed: false }
        : { ...state, pending: event.mode, saveFailed: false };
    case "cancel":
      return state.kind === "ready" &&
        state.confirming &&
        state.pending === null
        ? { ...state, confirming: false, saveFailed: false }
        : state;
    case "confirm":
      return state.kind === "ready" &&
        state.confirming &&
        state.pending === null
        ? { ...state, pending: "off", saveFailed: false }
        : state;
  }
}
