import {
  type AuthError,
  parseAuthError,
  parsePhoneSignIn,
  parseSessionView,
  type SessionView,
  type SetupRequest,
  type SignInRequest,
} from "@hum/session";

/**
 * A call to the sign-in API: the parsed answer, the server's refusal, or
 * `unreachable` when no usable answer came back (no connection, a timeout,
 * or something at that address that isn't a Hum server).
 */
export type Answer<T> =
  | { kind: "ok"; value: T }
  | { kind: "refused"; error: AuthError }
  | { kind: "unreachable" };

export interface PhoneSignIn {
  session: SessionView;
  token: string;
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface AuthApi {
  setupState(): Promise<Answer<"new" | "ready">>;
  setup(request: SetupRequest): Promise<Answer<PhoneSignIn>>;
  signIn(request: SignInRequest): Promise<Answer<PhoneSignIn>>;
  /** Ends the session on the server. The server answers 204 even for a token it no longer knows. */
  signOut(token: string): Promise<Answer<undefined>>;
  session(token: string): Promise<Answer<SessionView>>;
}

const TIMEOUT_MS = 15_000;

function parseSetupState(body: unknown): "new" | "ready" {
  const state =
    typeof body === "object" && body !== null && "state" in body
      ? body.state
      : undefined;
  if (state === "new" || state === "ready") return state;
  throw new Error("not a setup state");
}

export function authApi(
  baseUrl: string,
  options: { fetch?: Fetch; timeoutMs?: number } = {},
): AuthApi {
  const send = options.fetch ?? ((url, init) => fetch(url, init));
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;

  async function call<T>(
    path: string,
    init: { method: "GET" | "POST"; token?: string; body?: unknown },
    parse: (body: unknown) => T,
  ): Promise<Answer<T>> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
      const res = await send(`${baseUrl}${path}`, {
        method: init.method,
        signal: abort.signal,
        headers: {
          ...(init.body === undefined
            ? {}
            : { "content-type": "application/json" }),
          ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      });
      const body: unknown = await res.json().catch(() => undefined);
      if (res.ok) return { kind: "ok", value: parse(body) };
      const error = res.status < 500 ? parseAuthError(body) : null;
      return error ? { kind: "refused", error } : { kind: "unreachable" };
    } catch {
      return { kind: "unreachable" };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    setupState: () => call("/api/setup", { method: "GET" }, parseSetupState),
    setup: (request) =>
      call("/api/setup", { method: "POST", body: request }, parsePhoneSignIn),
    signIn: (request) =>
      call(
        "/api/auth/sign-in",
        { method: "POST", body: request },
        parsePhoneSignIn,
      ),
    signOut: (token) =>
      call(
        "/api/auth/sign-out",
        { method: "POST", token, body: {} },
        () => undefined,
      ),
    session: (token) =>
      call("/api/session", { method: "GET", token }, parseSessionView),
  };
}
