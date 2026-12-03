/** Why a call to the server didn't give its value, with `E` the API's own errors. */
export type Failure<E> =
  | E
  | { error: "no_connection" }
  | { error: "server_error"; status: number };

export type Result<T, E> =
  | { ok: true; value: T }
  | { ok: false; error: Failure<E> };

export type Request =
  | { method: "GET" }
  | { method: "POST" | "PATCH"; body?: unknown };

/**
 * Same-origin JSON calls answered as typed results: no connection when the
 * request never reached the server, the API's own error when the body parses
 * as one, and `server_error` for anything else.
 */
export function createCaller<E>(
  fetchImpl: typeof fetch,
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
