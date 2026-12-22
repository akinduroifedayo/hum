import {
  type AuthError,
  parseAuthError,
  parseSessionView,
  SESSION_ACCESS_PATH,
  type SessionView,
  type SetupRequest,
} from "@hum/session";
import * as api from "./api-call.ts";

/** Why a call to the sign-in API didn't give its value. */
export type Failure = api.Failure<AuthError>;

export type Result<T> = api.Result<T, AuthError>;

export type SetupState = "new" | "ready";

export interface AuthApi {
  setupState(): Promise<Result<SetupState>>;
  session(): Promise<Result<SessionView>>;
  /** As `session`, without counting as activity, for a screen that refreshes itself. */
  access(): Promise<Result<SessionView>>;
  setup(request: SetupRequest): Promise<Result<SessionView>>;
  signIn(request: {
    email: string;
    password: string;
    device_id: string;
  }): Promise<Result<SessionView>>;
  signOut(): Promise<Result<null>>;
}

function parseSetupState(body: unknown): SetupState {
  const state = (body as { state?: unknown } | null)?.state;
  if (state === "new" || state === "ready") return state;
  throw new Error("setup state is not new or ready");
}

/** Same-origin calls to the server's sign-in API, answered as typed results. */
export function createAuthApi(fetchImpl: api.Fetch = api.humFetch): AuthApi {
  const call = api.createCaller(fetchImpl, parseAuthError);
  return {
    setupState: () => call("/api/setup", { method: "GET" }, parseSetupState),
    session: () => call("/api/session", { method: "GET" }, parseSessionView),
    access: () =>
      call(SESSION_ACCESS_PATH, { method: "GET" }, parseSessionView),
    setup: (request) =>
      call("/api/setup", { method: "POST", body: request }, parseSessionView),
    signIn: (request) =>
      call(
        "/api/auth/sign-in",
        { method: "POST", body: { ...request, client: "web" } },
        parseSessionView,
      ),
    signOut: () => call("/api/auth/sign-out", { method: "POST" }, () => null),
  };
}
