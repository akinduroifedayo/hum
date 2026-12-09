// A view that failed to load while offline reloads itself when the connection
// comes back, so it shows no Try again (#662).
//
// It watches the live offline flag it is rendered with, not the window
// `online` event: the app's connection store hears that event first and
// re-renders before any later listener runs, so a listener the view adds is
// removed in that re-render and never fires.

/**
 * Returns a check to call with each new offline flag; it answers true once
 * per change from offline to online, and never for the first value.
 */
export function reconnectWatch(initialOffline: boolean) {
  let was = initialOffline;
  return (offline: boolean) => {
    const back = was && !offline;
    was = offline;
    return back;
  };
}
