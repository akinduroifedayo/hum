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

/**
 * `send` for requests that carry a password or a token. To a server
 * `mayCarryCredentials` refuses, it sends nothing and fails the way a
 * dropped connection does.
 */
export function credentialFetch(
  server: string,
  dev: boolean,
  send: Fetch = (url, init) => fetch(url, init),
): Fetch {
  return mayCarryCredentials(server, dev)
    ? send
    : () =>
        Promise.reject(
          new TypeError(
            `Hum won't send credentials over plain http to ${server}`,
          ),
        );
}
