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

export class TransportError extends Error {
  override name = "TransportError";
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export function httpTransport(options: {
  baseUrl: string;
  headers?: Record<string, string>;
  fetch?: Fetch;
}): Transport {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const send = options.fetch ?? ((url, init) => fetch(url, init));
  const post = async <T>(path: string, body: unknown): Promise<T> => {
    const res = await send(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...options.headers },
      body: JSON.stringify(body),
    });
    if (!res.ok)
      throw new TransportError(
        `${path} answered ${res.status}: ${await res.text()}`,
        res.status,
      );
    return (await res.json()) as T;
  };
  return {
    push: (request) => post<PushResponse>("/api/sync/push", request),
    pull: (request) => post<PullResponse>("/api/sync/pull", request),
  };
}
