import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { writeSignal } from "../api-call.ts";
import type { RestoredApi } from "../full-export-api.ts";
import { createRestoredWatch } from "../restored-watch.ts";

/**
 * The list after a restore, mounted once in the shell, so the settings menu
 * counts what is left on every settings page.
 */
export function useRestored({
  api,
  personId,
  enabled,
  online,
  settingsPage,
  onSignedOut,
  onRefused,
}: {
  api: RestoredApi;
  personId: string;
  /** Whether this person may see it. */
  enabled: boolean;
  online: boolean;
  /** The settings page that shows; null anywhere else in Hum. */
  settingsPage: string | null;
  onSignedOut: () => void;
  onRefused: () => void;
}) {
  const latest = useRef({ onSignedOut, onRefused });
  latest.current = { onSignedOut, onRefused };
  // Another person starts with nothing read.
  const watch = useMemo(
    () =>
      createRestoredWatch({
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
    const unsubscribe = writeSignal.subscribe(watch.saved);
    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", visible);
      watch.set({ enabled: false });
    };
  }, [watch]);
  useEffect(
    () => watch.set({ enabled, online, page: settingsPage }),
    [watch, enabled, online, settingsPage],
  );

  return { ...state, reload: watch.reload, close: watch.close };
}

export type RestoredList = ReturnType<typeof useRestored>;
