import { t } from "@hum/i18n/web";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { FullExportApi } from "../full-export-api.ts";
import { createFullExportWatch } from "../full-export-watch.ts";
import type { ToastAction } from "../shell/Toast.tsx";

/**
 * The company's full exports, mounted once in the shell, so the Admin who
 * started one is told wherever they are in Hum when it ends.
 */
export function useFullExport({
  api,
  personId,
  siteId,
  enabled,
  online,
  notify,
  onOpen,
  onSignedOut,
  onRefused,
}: {
  api: FullExportApi;
  personId: string;
  /** The open site, whose mail service sends the email first. */
  siteId: string;
  /** Whether this person may make one. */
  enabled: boolean;
  online: boolean;
  notify: (text: string, done?: boolean, action?: ToastAction) => void;
  /** Opens Settings › Full export. */
  onOpen: () => void;
  onSignedOut: () => void;
  onRefused: () => void;
}) {
  const latest = useRef({ notify, onOpen, onSignedOut, onRefused });
  latest.current = { notify, onOpen, onSignedOut, onRefused };
  const watch = useMemo(
    () =>
      createFullExportWatch({
        api,
        personId,
        tell: {
          toast: ({ text, done }) =>
            latest.current.notify(text, done, {
              label: t("web.fullExport.toast.open"),
              run: () => latest.current.onOpen(),
            }),
          signedOut: () => latest.current.onSignedOut(),
          refused: () => latest.current.onRefused(),
        },
      }),
    [api, personId],
  );
  const state = useSyncExternalStore(watch.subscribe, watch.snapshot);

  useEffect(() => {
    const seen = () => watch.set({ visible: !document.hidden });
    seen();
    document.addEventListener("visibilitychange", seen);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      watch.set({ enabled: false });
    };
  }, [watch]);
  useEffect(() => watch.set({ enabled, online }), [watch, enabled, online]);

  return {
    ...state,
    enter: watch.enter,
    reload: watch.reload,
    start: () => watch.start(siteId),
  };
}

export type FullExports = ReturnType<typeof useFullExport>;
