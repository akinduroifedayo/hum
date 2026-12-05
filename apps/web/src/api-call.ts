export type Failure<E> =
  | E
  | { error: "no_connection" }
  | { error: "server_error"; status: number };

export type Result<T, E> =
  | { ok: true; value: T }
  | { ok: false; error: Failure<E> };

export type Request = (
  | { method: "GET" }
  | { method: "POST" | "PATCH" | "PUT"; body?: unknown }
) & { signal?: AbortSignal };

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
