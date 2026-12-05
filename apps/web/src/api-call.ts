export type Failure<E> =
  | E
  | { error: "no_connection" }
  | { error: "server_error"; status: number };

export type Result<T, E> =
  | { ok: true; value: T }
  | { ok: false; error: Failure<E> };

export type Request = (
  | { method: "GET" }
  | { method: "POST" | "PATCH"; body?: unknown }
) & { signal?: AbortSignal };

export type Fetch = typeof fetch;

let writes = 0;
const writeListeners = new Set<() => void>();

/**
 * Goes up each time Hum answers a request that isn't a read, refused or not
 * (never with no connection). Every record's Activity loads again from it, so
 * a screen that saves passes nothing to make its Activity current.
 */
export const writeSignal = {
  current: (): number => writes,
  subscribe(listener: () => void): () => void {
    writeListeners.add(listener);
    return () => {
      writeListeners.delete(listener);
    };
  },
};

/** `fetchImpl` that moves `writeSignal` when Hum answers a write. */
export function observeWrites(fetchImpl: Fetch): Fetch {
  return async (input, init) => {
    const res = await fetchImpl(input, init);
    const method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      writes += 1;
      for (const listener of writeListeners) listener();
    }
    return res;
  };
}

/** The one `fetch` the web app reaches Hum with (lint refuses the global). */
export const humFetch: Fetch = observeWrites((input, init) =>
  fetch(input, init),
);

export function createCaller<E>(
  fetchImpl: Fetch,
  parseError: (body: unknown) => E | null,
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
        ...(init.method === "GET"
          ? {}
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
      error: parseError(body) ?? { error: "server_error", status: res.status },
    };
  };
}
