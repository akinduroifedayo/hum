import type {
  PullRequest,
  PullResponse,
  PushRequest,
  PushResponse,
} from "../protocol.ts";

/** How the engine reaches the server. Any failure is thrown; the engine retries later. */
export interface Transport {
  push(request: PushRequest): Promise<PushResponse>;
  pull(request: PullRequest): Promise<PullResponse>;
}

/**
 * A failed call. `status` is the HTTP status, or undefined when no answer
 * arrived; `error` is the server's error code (such as `session_ended`).
 */
export class TransportError extends Error {
  override name = "TransportError";
  readonly status: number | undefined;
  readonly error: string | undefined;

  constructor(message: string, status?: number, error?: string) {
    super(message);
    this.status = status;
    this.error = error;
  }
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

async function errorCode(res: Response): Promise<string | undefined> {
  try {
    const body: unknown = await res.json();
    if (typeof body === "object" && body !== null && "error" in body)
      return typeof body.error === "string" ? body.error : undefined;
  } catch {}
  return undefined;
}

/** `token` gives the session token sent as a bearer credential on each call. */
export function httpTransport(options: {
  baseUrl: string;
  token: () => string | null;
  fetch?: Fetch;
}): Transport {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const send = options.fetch ?? ((url, init) => fetch(url, init));
  const post = async <T>(path: string, body: unknown): Promise<T> => {
    const token = options.token();
    let res: Response;
    try {
      res = await send(`${baseUrl}${path}`, {
        method: "POST",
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
      const error = await errorCode(res);
      throw new TransportError(
        `${path} answered ${res.status}${error ? ` ${error}` : ""}`,
        res.status,
        error,
      );
    }
    return (await res.json()) as T;
  };
  return {
    push: (request) => post<PushResponse>("/api/sync/push", request),
    pull: (request) => post<PullResponse>("/api/sync/pull", request),
  };
}
