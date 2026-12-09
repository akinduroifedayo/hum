// DESIGN.md Empty, Loading, Error and Offline: the choices the shared state
// blocks in shell/States.tsx make, kept here so tests can read them.

/**
 * Which body a load error shows (#664, #677): the server's when Hum answered
 * with an error, the connection's when this device is offline or the call
 * never reached Hum.
 */
export function loadFailureBody(
  online: boolean,
  failure?: { error: string },
): "server" | "offline" {
  return online && failure?.error !== "no_connection" ? "server" : "offline";
}

/**
 * What a page shows before its first answer (#661): a static skeleton only
 * while the first load runs online. Offline, nothing has loaded and nothing
 * will, so it is the load error view (DESIGN.md Offline: never skeletons).
 */
export function firstLoadView(input: {
  loaded: boolean;
  failed: boolean;
  online: boolean;
}): "skeleton" | "failed" | "ready" {
  if (input.loaded) return "ready";
  return input.failed || !input.online ? "failed" : "skeleton";
}
