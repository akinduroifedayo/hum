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
