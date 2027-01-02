import {
  AGENT_WRITES_HEADER,
  AUTOMATIC_READ_HEADER,
  agentWrites,
  STOP_SHAPES_HEADER,
  stopShapes,
} from "@hum/session";

export type Failure<E> =
  | E
  | { error: "no_connection" }
  | { error: "server_error"; status: number };

export type Result<T, E> =
  | { ok: true; value: T }
  | { ok: false; error: Failure<E> };

export type Request = (
  | { method: "GET" }
  | { method: "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown }
  /** A file's own bytes, with what they are in headers. */
  | { method: "PUT"; bytes: Blob | null; headers: Record<string, string> }
) & { signal?: AbortSignal; keepalive?: boolean };

export type Fetch = typeof fetch;

let writes = 0;
const writeListeners = new Set<() => void>();

/**
 * Each answered record write advances the signal, including refusals.
 * Activity reloads from the signal without a callback from the saving screen.
 */
export const writeSignal = {
  current: (): number => writes,
  subscribe(listener: () => void): () => void {
    writeListeners.add(listener);
    return () => {
      writeListeners.delete(listener);
    };
  },
  /** Something this screen decided earlier was saved in Hum just now, with no write of its own. */
  announce(): void {
    writes += 1;
    for (const listener of writeListeners) listener();
  },
};

function isNonMutatingPost(path: string): boolean {
  return (
    /^\/api\/(conflicts|agent-proposals)\/[^/]+\/undo-hold$/.test(path) ||
    /^\/api\/work-orders\/[^/]+\/part-reservations\/(preview|resolve)$/.test(
      path,
    ) ||
    /^\/api\/work-orders\/[^/]+\/part-shortage-fills\/(preview|resolve)$/.test(
      path,
    ) ||
    /^\/api\/sites\/[^/]+\/pm-compliance\/recovery\/review$/.test(path) ||
    /^\/api\/sites\/[^/]+\/backlog\/history$/.test(path) ||
    /^\/api\/sites\/[^/]+\/ask$/.test(path) ||
    /^\/api\/sites\/[^/]+\/imports\/(preview|proposals)$/.test(path) ||
    /^\/api\/sites\/[^/]+\/report-drafts\/ask$/.test(path) ||
    /^\/api\/sites\/[^/]+\/report-combinations$/.test(path) ||
    /^\/api\/sites\/[^/]+\/report-runs(\/[^/]+\/cancel)?$/.test(path) ||
    /^\/api\/sites\/[^/]+\/reports\/[^/]+\/schedules\/preview$/.test(path) ||
    // Asked again for as long as the requests are open (#1800).
    /^\/api\/sites\/[^/]+\/requests\/[^/]+\/suggestion$/.test(path) ||
    // A read sent as POST, for the words a person is still typing (#1693).
    /^\/api\/requester\/labels\/[^/]+\/matches$/.test(path) ||
    /^\/api\/sites\/[^/]+\/automation-rules\/(preview|draft)$/.test(path) ||
    path === "/api/first-week/suggestion" ||
    path === "/api/notifications/read"
  );
}

export function observeWrites(fetchImpl: Fetch): Fetch {
  return async (input, init) => {
    const res = await fetchImpl(input, init);
    const method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();
    if (method === "GET" || method === "HEAD") return res;

    const url = input instanceof Request ? input.url : input;
    const path = new URL(url, "https://hum.invalid").pathname;
    if (method === "POST" && isNonMutatingPost(path)) return res;
    // Files beside an import are no record until it runs.
    if (/^\/api\/sites\/[^/]+\/imports\/attachments\//.test(path)) return res;

    writeSignal.announce();
    return res;
  };
}

/** The one `fetch` the web app reaches Hum with (lint refuses the global). */
export const humFetch: Fetch = observeWrites((input, init) =>
  fetch(input, init),
);

/** `fetchImpl` for reads a timer asks for, so an unattended screen can still sign out. */
export function automaticReads(fetchImpl: Fetch): Fetch {
  return (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set(AUTOMATIC_READ_HEADER, "1");
    return fetchImpl(input, { ...init, headers });
  };
}

/** `fetchImpl` for answers that hold agents' proposals or grants, saying which later kinds the web reads. */
export function readingAgentWrites(fetchImpl: Fetch): Fetch {
  return (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set(AGENT_WRITES_HEADER, agentWrites.join(","));
    return fetchImpl(input, { ...init, headers });
  };
}

/** `fetchImpl` for answers that hold a report's stops, saying which later shapes the web reads. */
export function readingStops(fetchImpl: Fetch): Fetch {
  return (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set(STOP_SHAPES_HEADER, stopShapes.join(","));
    return fetchImpl(input, { ...init, headers });
  };
}

export const automaticFetch: Fetch = automaticReads(humFetch);

export function createCaller<E>(
  fetchImpl: Fetch,
  parseError: (body: unknown, status: number) => E | null,
) {
  return async function call<T>(
    path: string,
    init: Request,
    parse: (body: unknown) => T,
  ): Promise<Result<T, E>> {
    let res: Response;
    try {
      res = await fetchImpl(path, {
        method: init.method,
        credentials: "same-origin",
        cache: "no-store",
        ...(init.signal === undefined ? {} : { signal: init.signal }),
        ...(init.keepalive && { keepalive: true }),
        ...(init.method === "GET"
          ? {}
          : "bytes" in init
            ? {
                headers: {
                  "content-type": "application/octet-stream",
                  ...init.headers,
                },
                body: init.bytes,
              }
            : {
                headers: { "content-type": "application/json" },
                body: JSON.stringify(init.body ?? {}),
              }),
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
      error: parseError(body, res.status) ?? {
        error: "server_error",
        status: res.status,
      },
    };
  };
}
