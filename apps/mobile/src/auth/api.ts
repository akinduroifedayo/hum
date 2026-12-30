import {
  type AuthError,
  parseAuthError,
  parsePhoneSignIn,
  parseSessionView,
  type SessionView,
  type SetupRequest,
  type SignInRequest,
  SYNC_IDENTITY_HEADER,
} from "@hum/session";
import { credentialFetch, devBuild, humFetch, serverFetch } from "./server.ts";

/**
 * A call to the sign-in API: the parsed answer, the server's refusal, or
 * `unreachable` when no usable answer came back (no connection, a timeout,
 * something at that address that isn't a Hum server, or a password or token
 * this build won't send over plain http, see `mayCarryCredentials`).
 */
export type Answer<T, E = AuthError> =
  | { kind: "ok"; value: T }
  | { kind: "refused"; error: E }
  | { kind: "unreachable" };

type SetupError = AuthError | { error: "setup_failed" };

export interface PhoneSignIn {
  session: SessionView;
  token: string;
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface ApiOptions {
  fetch?: Fetch;
  /** Sent with every call. */
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface AuthApi {
  setupState(): Promise<Answer<"new" | "ready">>;
  setup(request: SetupRequest): Promise<Answer<PhoneSignIn, SetupError>>;
  signIn(request: SignInRequest): Promise<Answer<PhoneSignIn>>;
  /** Ends the session on the server. The server answers 204 even for a token it no longer knows. */
  signOut(token: string): Promise<Answer<undefined>>;
  session(token: string, syncIdentity?: string): Promise<Answer<SessionView>>;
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

export function apiCaller<E>(
  baseUrl: string,
  parseError: (body: unknown) => E | null,
  options: ApiOptions = {},
) {
  const raw = options.fetch ?? humFetch;
  const send = serverFetch(baseUrl, raw);
  const sendSecret = credentialFetch(baseUrl, devBuild, raw);
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;

  return async function call<T, F = never>(
    path: string,
    init: {
      method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
      secret: boolean;
      token?: string;
      syncIdentity?: string;
      body?: unknown;
      fallbackHttpError?: F;
      /** Stops the call early, as the person's `Stop` does; it answers unreachable. */
      signal?: AbortSignal;
    },
    parse: (body: unknown) => T,
  ): Promise<Answer<T, E | F>> {
    // A phone sends no Origin, so Hum refuses a write that doesn't say it is JSON.
    const sent =
      init.body === undefined && init.method !== "GET" ? {} : init.body;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    const stop = () => abort.abort();
    if (init.signal?.aborted) abort.abort();
    init.signal?.addEventListener("abort", stop);
    try {
      const res = await (init.secret ? sendSecret : send)(`${baseUrl}${path}`, {
        method: init.method,
        signal: abort.signal,
        headers: {
          ...options.headers,
          ...(sent === undefined ? {} : { "content-type": "application/json" }),
          ...(init.syncIdentity
            ? { [SYNC_IDENTITY_HEADER]: init.syncIdentity }
            : {}),
          ...(init.token
            ? {
                // i18n-ignore: HTTP authorization scheme
                authorization: `Bearer ${init.token}`,
              }
            : {}),
        },
        body: sent === undefined ? undefined : JSON.stringify(sent),
      });
      const body: unknown = await res.json().catch(() => undefined);
      if (res.ok) return { kind: "ok", value: parse(body) };
      const error =
        (res.status < 500 ? parseError(body) : null) ?? init.fallbackHttpError;
      return error ? { kind: "refused", error } : { kind: "unreachable" };
    } catch {
      return { kind: "unreachable" };
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener("abort", stop);
    }
  };
}

export function authApi(baseUrl: string, options: ApiOptions = {}): AuthApi {
  const call = apiCaller(baseUrl, parseAuthError, options);
  return {
    setupState: () =>
      call("/api/setup", { method: "GET", secret: false }, parseSetupState),
    setup: (request) =>
      call(
        "/api/setup",
        {
          method: "POST",
          secret: true,
          body: request,
          fallbackHttpError: { error: "setup_failed" } as const,
        },
        parsePhoneSignIn,
      ),
    signIn: (request) =>
      call(
        "/api/auth/sign-in",
        { method: "POST", secret: true, body: request },
        parsePhoneSignIn,
      ),
    signOut: (token) =>
      call(
        "/api/auth/sign-out",
        { method: "POST", secret: true, token, body: {} },
        () => undefined,
      ),
    session: (token, syncIdentity) =>
      call(
        "/api/session",
        { method: "GET", secret: true, token, syncIdentity },
        parseSessionView,
      ),
  };
}
