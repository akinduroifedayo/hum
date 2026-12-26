import { SESSION_STATUS_PATH, SYNC_IDENTITY_HEADER } from "@hum/session";
import type {
  PullRequest,
  PullResponse,
  PushRequest,
  PushResponse,
} from "../protocol.ts";
import type { MediaParts, MediaTransport } from "./media.ts";

/** How the engine reaches the server. Any failure is thrown; the engine retries later. */
export interface Transport {
  /** Check a saved phone session before sending any queued content. */
  checkSession?(signal: AbortSignal): Promise<void>;
  push(request: PushRequest, signal?: AbortSignal): Promise<PushResponse>;
  pull(request: PullRequest, signal?: AbortSignal): Promise<PullResponse>;
}

/**
 * A failed call. `status` is the HTTP status, or undefined when no answer
 * arrived; `error` is the server's error code (such as `session_ended`).
 * `refusedCursors` lists the sites whose pull cursors the server refused
 * (400 `cursor_refused`).
 */
export class TransportError extends Error {
  override name = "TransportError";
  readonly status: number | undefined;
  readonly error: string | undefined;
  readonly refusedCursors: readonly string[] | undefined;

  constructor(
    message: string,
    status?: number,
    error?: string,
    refusedCursors?: readonly string[],
  ) {
    super(message);
    this.status = status;
    this.error = error;
    this.refusedCursors = refusedCursors;
  }
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

function isSiteList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((s) => typeof s === "string")
  );
}

async function failureOf(
  res: Response,
): Promise<{ error?: string; refusedCursors?: string[] }> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return {};
  }
  if (typeof body !== "object" || body === null || !("error" in body))
    return {};
  const { error } = body;
  if (typeof error !== "string") return {};
  if (error === "session_ended" && "restored" in body && body.restored === true)
    return { error: "restored" };
  const sites = "sites" in body ? body.sites : undefined;
  return res.status === 400 && error === "cursor_refused" && isSiteList(sites)
    ? { error, refusedCursors: sites }
    : { error };
}

/**
 * `token` gives the session token sent as a bearer credential on each call.
 * It also reaches the media parts route (#160).
 */
export function httpTransport(options: {
  baseUrl: string;
  token: () => string | null;
  fetch?: Fetch;
  syncIdentity?: string;
}): Transport &
  MediaTransport & {
    /** An ended guest's queued work, to the review queue only (#177). */
    pushEndedGuest(
      request: PushRequest,
      signal?: AbortSignal,
    ): Promise<PushResponse>;
  } {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const send = options.fetch ?? ((url, init) => fetch(url, init));
  const call = async <T>(
    method: "GET" | "POST" | "PUT",
    path: string,
    body: unknown,
    signal?: AbortSignal,
    headers: Record<string, string> = {},
  ): Promise<T> => {
    const token = options.token();
    const raw = body instanceof Uint8Array;
    let res: Response;
    try {
      res = await send(`${baseUrl}${path}`, {
        method,
        signal,
        headers: {
          ...(body === undefined
            ? {}
            : {
                "content-type": raw
                  ? "application/octet-stream"
                  : "application/json",
              }),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(token && options.syncIdentity
            ? { [SYNC_IDENTITY_HEADER]: options.syncIdentity }
            : {}),
          ...headers,
        },
        ...(body === undefined
          ? {}
          : {
              body: raw ? (body as RequestInit["body"]) : JSON.stringify(body),
            }),
      });
    } catch (err) {
      throw new TransportError(
        `${path} failed: ${err instanceof Error ? err.message : err}`,
      );
    }
    if (!res.ok) {
      const { error, refusedCursors } = await failureOf(res);
      throw new TransportError(
        `${path} answered ${res.status}${error ? ` ${error}` : ""}`,
        res.status,
        error,
        refusedCursors,
      );
    }
    if (path === SESSION_STATUS_PATH) {
      if (res.status !== 204) throw new TransportError("no session status");
      return undefined as T;
    }
    return (await res.json()) as T;
  };
  const media = (id: string) => `/api/media/${encodeURIComponent(id)}/parts`;
  return {
    ...(options.syncIdentity
      ? {
          checkSession: (signal: AbortSignal) =>
            call<void>("GET", SESSION_STATUS_PATH, undefined, signal),
        }
      : {}),
    push: (request, signal) =>
      call<PushResponse>("POST", "/api/sync/push", request, signal),
    pull: (request, signal) =>
      call<PullResponse>("POST", "/api/sync/pull", request, signal),
    pushEndedGuest: (request, signal) =>
      call<PushResponse>("POST", "/api/sync/ended-guest", request, signal),
    mediaParts: (id, signal) =>
      call<MediaParts>("GET", media(id), undefined, signal),
    putMediaPart: (id, index, bytes, sha256, signal) =>
      call<MediaParts>("PUT", `${media(id)}/${index}`, bytes, signal, {
        "x-hum-part-sha256": sha256,
      }),
  };
}
