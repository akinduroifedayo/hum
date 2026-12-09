// DESIGN.md Empty, Loading, Error and Offline: the choices the shared state
// blocks in shell/States.tsx make, kept here so tests can read them.

/**
 * Which body a load error shows (#664, #677): the connection's while this
 * device is offline, the server's otherwise. It takes the connection, not the
 * last failure: offline hides Try again and waits for the online event, which
 * never comes when a call fails while the browser is already online.
 */
export function loadFailureBody(online: boolean): "server" | "offline" {
  return online ? "server" : "offline";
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
