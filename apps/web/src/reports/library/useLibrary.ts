import { useCallback, useEffect, useRef, useState } from "react";
import type { Result } from "../../api-call.ts";
import { isSignedOut, libraryErrorText } from "./report-library-model.ts";

export type Answer<T> = Promise<Result<T, { error: string }>>;

export interface LibraryNotice {
  text: string;
  failed: boolean;
}

/** Both answers together, or the first refusal. */
export async function both<A, B>(
  first: Answer<A>,
  second: Answer<B>,
): Answer<[A, B]> {
  const [a, b] = await Promise.all([first, second]);
  if (!a.ok) return a;
  if (!b.ok) return b;
  return { ok: true, value: [a.value, b.value] };
}

/** One save at a time, with its outcome in words. */
export function useLibraryAction(onSignedOut: () => void) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<LibraryNotice | null>(null);
  const running = useRef(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const run = useCallback(
    async <T>(
      work: () => Answer<T>,
      done: (value: T) => string | null,
      refused?: (error: string) => void,
    ): Promise<void> => {
      if (running.current) return;
      running.current = true;
      setBusy(true);
      setNotice(null);
      const result = await work();
      running.current = false;
      if (!live.current) return;
      setBusy(false);
      if (result.ok) {
        const text = done(result.value);
        if (text !== null) setNotice({ text, failed: false });
        return;
      }
      const { error } = result.error;
      if (isSignedOut(error)) onSignedOut();
      refused?.(error);
      setNotice({ text: libraryErrorText(error), failed: true });
    },
    [onSignedOut],
  );
  return { busy, notice, run };
}

export type LibraryAction = ReturnType<typeof useLibraryAction>;

/** Keeps one id per thing being made, so a repeat after a lost answer is safe. */
export function useRequestIds() {
  const ids = useRef(new Map<string, string>());
  const idFor = useCallback((key: string): string => {
    const kept = ids.current.get(key) ?? crypto.randomUUID();
    ids.current.set(key, kept);
    return kept;
  }, []);
  const settle = useCallback((key: string) => {
    ids.current.delete(key);
  }, []);
  return { idFor, settle };
}
