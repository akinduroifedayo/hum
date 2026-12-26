import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { OffSince, OffSinceApi } from "../off-since-restore-api.ts";
import {
  createOffSinceWatch,
  type OffKind,
} from "../off-since-restore-watch.ts";

export interface OffSinceRestore {
  /** What is still off at the open site; null when nothing is known. */
  off: OffSince | null;
  /** Whether the answer for this screen is still on its way. */
  checking: boolean;
  settled: (kind: OffKind, id?: string) => void;
}

/** What a restore left off at the open site, mounted once in the shell. */
export function useOffSinceRestore({
  api,
  personId,
  siteId,
  enabled,
  online,
  screen,
  onSignedOut,
  onRefused,
}: {
  api: OffSinceApi;
  personId: string;
  siteId: string;
  /** Whether this person is Admin at that site. */
  enabled: boolean;
  online: boolean;
  /** The screen that settles these, while one shows. */
  screen: string | null;
  onSignedOut: () => void;
  onRefused: () => void;
}): OffSinceRestore & { drop: () => void } {
  const latest = useRef({ onSignedOut, onRefused });
  latest.current = { onSignedOut, onRefused };
  // Another person starts with nothing read.
  const watch = useMemo(
    () =>
      createOffSinceWatch({
        api,
        tell: {
          signedOut: () => latest.current.onSignedOut(),
          refused: () => latest.current.onRefused(),
        },
      }),
    [api, personId],
  );
  const state = useSyncExternalStore(watch.subscribe, watch.snapshot);

  useEffect(() => {
    const visible = () => watch.set({ visible: !document.hidden });
    visible();
    document.addEventListener("visibilitychange", visible);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      watch.set({ siteId: null });
    };
  }, [watch]);
  useEffect(
    () => watch.set({ siteId: enabled ? siteId : null, online, screen }),
    [watch, enabled, siteId, online, screen],
  );

  // Checked here too: the effect above runs after this render has shown.
  const here = enabled && state.siteId === siteId;
  return {
    off: here ? state.off : null,
    checking: enabled && state.checking,
    settled: watch.settled,
    drop: watch.drop,
  };
}
