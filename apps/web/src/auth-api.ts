import {
  type AuthError,
  parseAuthError,
  parseSessionView,
  type SessionView,
  type SetupRequest,
} from "@hum/session";

/** Why a call to the sign-in API didn't give its value. */
export type Failure =
  | AuthError
  | { error: "no_connection" }
  | { error: "server_error"; status: number };

export type Result<T> = { ok: true; value: T } | { ok: false; error: Failure };

export type SetupState = "new" | "ready";

export interface AuthApi {
  setupState(): Promise<Result<SetupState>>;
  session(): Promise<Result<SessionView>>;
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
export function createAuthApi(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): AuthApi {
  async function call<T>(
    path: string,
    init: { method: "GET" } | { method: "POST"; body?: unknown },
    parse: (body: unknown) => T,
  ): Promise<Result<T>> {
    let res: Response;
    try {
      res = await fetchImpl(path, {
        method: init.method,
        credentials: "same-origin",
        cache: "no-store",
        ...(init.method === "POST"
          ? {
              headers: { "content-type": "application/json" },
              body: JSON.stringify("body" in init ? init.body : {}),
            }
          : {}),
      });
    } catch {
      return { ok: false, error: { error: "no_connection" } };
    }
    const body: unknown =
      res.status === 204 ? null : await res.json().catch(() => undefined);
    if (res.ok) {
      try {
        return { ok: true, value: parse(body) };
      } catch {
        return {
          ok: false,
          error: { error: "server_error", status: res.status },
        };
      }
    }
    return {
      ok: false,
      error: parseAuthError(body) ?? {
        error: "server_error",
        status: res.status,
      },
    };
  }

  return {
    setupState: () => call("/api/setup", { method: "GET" }, parseSetupState),
    session: () => call("/api/session", { method: "GET" }, parseSessionView),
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
