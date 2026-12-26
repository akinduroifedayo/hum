import { useCallback, useEffect, useState } from "react";

/**
 * Tells Hum that the person opened the feed (#1488), once for each time they
 * did. The shell calls what this returns from a press, a way back or a tapped
 * push. The answer waits for the page that press leads to, so one that ends on
 * a list or a record tells nothing. A redraw, a sync, a site switch or a return
 * to the foreground calls nothing.
 */
export function useFeedOpening(
  feed: { open: () => void; refresh: () => void } | undefined,
  inView: boolean,
): (options?: { tryAgain: boolean }) => void {
  const [asked, setAsked] = useState({ times: 0, tryAgain: false });
  useEffect(() => {
    if (asked.times === 0) return;
    if (inView) feed?.open();
    // The Snackbar's Try again can outlast the feed on screen.
    else if (asked.tryAgain) feed?.refresh();
  }, [asked]);
  return useCallback(
    ({ tryAgain } = { tryAgain: false }) =>
      setAsked((was) => ({ times: was.times + 1, tryAgain })),
    [],
  );
}
