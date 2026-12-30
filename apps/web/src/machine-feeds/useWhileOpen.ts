import { useCallback, useEffect, useState } from "react";

const EVERY_MS = 10_000;

/**
 * Reads now, again every ten seconds while the tab is in front, and at once
 * when it comes back to it. The answer reads once more on demand.
 */
export function useWhileOpen(
  read: (signal: AbortSignal) => Promise<void>,
  ready: boolean,
): () => void {
  const [asked, setAsked] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `asked` is a person asking to read again.
  useEffect(() => {
    if (!ready) return;
    const request = new AbortController();
    let reading = false;
    const go = async () => {
      if (reading || document.visibilityState !== "visible") return;
      reading = true;
      await read(request.signal);
      reading = false;
    };
    void go();
    const timer = setInterval(() => void go(), EVERY_MS);
    const back = () => void go();
    document.addEventListener("visibilitychange", back);
    return () => {
      request.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [read, ready, asked]);
  return useCallback(() => setAsked((n) => n + 1), []);
}
