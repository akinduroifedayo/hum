import type {
  PullRequest,
  PullResponse,
  PushRequest,
  PushResponse,
} from "../protocol.ts";

/** How the engine reaches the server. Any failure is thrown; the engine retries later. */
export interface Transport {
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
  const sites = "sites" in body ? body.sites : undefined;
  return res.status === 400 && error === "cursor_refused" && isSiteList(sites)
    ? { error, refusedCursors: sites }
    : { error };
}

/** `token` gives the session token sent as a bearer credential on each call. */
export function httpTransport(options: {
  baseUrl: string;
  token: () => string | null;
  fetch?: Fetch;
}): Transport {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const send = options.fetch ?? ((url, init) => fetch(url, init));
  const post = async <T>(
    path: string,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<T> => {
    const token = options.token();
    let res: Response;
    try {
      res = await send(`${baseUrl}${path}`, {
        method: "POST",
        signal,
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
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
    return (await res.json()) as T;
  };
  return {
    push: (request, signal) =>
      post<PushResponse>("/api/sync/push", request, signal),
    pull: (request, signal) =>
      post<PullResponse>("/api/sync/pull", request, signal),
  };
}
