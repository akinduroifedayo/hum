// A view that failed to load while offline reloads itself when the connection
// comes back, so it shows no Try again (#662).

type OnlineTarget = Pick<
  EventTarget,
  "addEventListener" | "removeEventListener"
>;

/** Runs `reload` on the next `online` event; returns the unsubscribe. */
export function onReconnect(target: OnlineTarget, reload: () => void) {
  target.addEventListener("online", reload);
  return () => target.removeEventListener("online", reload);
}
