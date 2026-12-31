import {
  AUTOMATIC_READ_HEADER,
  STOP_SHAPES_HEADER,
  stopShapes,
} from "@hum/session";

/**
 * A typed server address as the base URL calls go to: `https://` added when
 * no scheme is given, trailing slashes dropped. Null when it can't be one.
 */
export function normaliseServer(input: string): string | null {
  const text = input.trim().replace(/\/+$/, "");
  if (text === "" || /\s/.test(text)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text)
    ? text
    : `https://${text}`;
  const match = /^(https?):\/\/([^/?#]+)(\/[^?#]*)?$/i.exec(withScheme);
  if (!match) return null;
  const [, scheme = "", host = "", path = ""] = match;
  return `${scheme.toLowerCase()}://${host.toLowerCase()}${path}`;
}

/** The address as a person reads it, for `Hum can't find a server at <address>`. */
export function displayServer(server: string): string {
  return server.replace(/^https:\/\//, "");
}

/** True in a development build (`pnpm dev:mobile`), false in a release build and in Node tests. */
export const devBuild = typeof __DEV__ !== "undefined" && __DEV__;

const loopback = (host: string): boolean =>
  host === "localhost" ||
  host === "[::1]" ||
  /^127(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(host);

/**
 * Whether the phone may send a password or a session token to `server`:
 * over `https:` always, over `http:` only to this phone itself (localhost,
 * 127.0.0.0/8, ::1) or from a development build.
 */
export function mayCarryCredentials(server: string, dev: boolean): boolean {
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?#\\]*)/i.exec(server);
  if (!match) return false;
  const scheme = (match[1] ?? "").toLowerCase();
  if (scheme === "https") return true;
  if (scheme !== "http") return false;
  const authority = (match[2] ?? "").toLowerCase();
  const hostPort = authority.slice(authority.lastIndexOf("@") + 1);
  const host = hostPort.startsWith("[")
    ? hostPort.slice(0, hostPort.indexOf("]") + 1)
    : (hostPort.split(":")[0] ?? "");
  return dev || loopback(host);
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

let writes = 0;
const writeListeners = new Set<() => void>();

/**
 * Goes up each time Hum answers a request that isn't a read, refused or not
 * (never with no connection): API writes and sync pushes and pulls. Every
 * record's Activity loads again from it, so a screen passes nothing.
 */
export const humWrites = {
  current: (): number => writes,
  subscribe(listener: () => void): () => void {
    writeListeners.add(listener);
    return () => {
      writeListeners.delete(listener);
    };
  },
};

const replyListeners = new Set<{ server: string; listener: () => void }>();

/**
 * Tells a server's subscribers each time it replies with any HTTP status,
 * reads and refusals included (never with no connection). The phone store
 * counts it as heard from Hum, so work made before it isn't made offline
 * (#396). Only a call sent through `serverFetch` for that server counts,
 * whatever its address (#406).
 */
export const humReplies = {
  subscribe(server: string, listener: () => void): () => void {
    const entry = { server, listener };
    replyListeners.add(entry);
    return () => {
      replyListeners.delete(entry);
    };
  },
};

/** `send` that moves `humWrites` when Hum answers a write. */
export function observeWrites(send: Fetch): Fetch {
  return async (url, init) => {
    const res = await send(url, init);
    const method = (init.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      writes += 1;
      for (const listener of writeListeners) listener();
    }
    return res;
  };
}

/**
 * The one `fetch` the phone reaches Hum with (lint refuses the global). It
 * tells `humReplies` nothing: a call to a server goes through `serverFetch`.
 */
export const humFetch: Fetch = observeWrites((url, init) => fetch(url, init));

/** `send` for reads no person asked for, so Hum doesn't take it that they saw the answer. */
export function automaticReads(send: Fetch): Fetch {
  return (url, init) =>
    send(url, {
      ...init,
      headers: { ...init.headers, [AUTOMATIC_READ_HEADER]: "1" },
    });
}

/** `send` for answers that hold a report's stops, saying which later shapes this phone reads. */
export function readingStops(send: Fetch): Fetch {
  return (url, init) =>
    send(url, {
      ...init,
      headers: { ...init.headers, [STOP_SHAPES_HEADER]: stopShapes.join(",") },
    });
}

/** `send` for calls meant for `server`: every reply tells `server`'s `humReplies` subscribers. */
export function serverFetch(server: string, send: Fetch = humFetch): Fetch {
  return async (url, init) => {
    const res = await send(url, init);
    for (const entry of replyListeners)
      if (entry.server === server) entry.listener();
    return res;
  };
}

/**
 * `serverFetch` for requests that carry a password or a token. To a server
 * `mayCarryCredentials` refuses, it sends nothing and fails the way a
 * dropped connection does.
 */
export function credentialFetch(
  server: string,
  dev: boolean,
  send: Fetch = humFetch,
): Fetch {
  return mayCarryCredentials(server, dev)
    ? serverFetch(server, send)
    : () =>
        Promise.reject(
          new TypeError(
            `Hum won't send credentials over plain http to ${server}`,
          ),
        );
}
