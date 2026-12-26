import { t } from "@hum/i18n/web";
import type { FullExportPage } from "@hum/session";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FullExportApi, FullExportResult } from "../full-export-api.ts";
import {
  failureEffect,
  finishedToast,
  nextExpiry,
} from "../full-export-model.ts";
import type { ToastAction } from "../shell/Toast.tsx";

const POLL_MS = 3000;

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
  const [page, setPage] = useState<FullExportPage | null>(null);
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const known = useRef<FullExportPage | null>(null);
  const latestRequestId = useRef(0);
  const latest = useRef({ notify, onOpen, onSignedOut, onRefused });
  latest.current = { notify, onOpen, onSignedOut, onRefused };

  const take = useCallback(
    async (
      request: Promise<FullExportResult<FullExportPage>>,
    ): Promise<boolean> => {
      const mine = ++latestRequestId.current;
      const result = await request;
      if (mine !== latestRequestId.current) return result.ok;
      if (result.ok) {
        const toast = finishedToast(known.current, result.value, personId);
        known.current = result.value;
        setPage(result.value);
        setFailed(false);
        if (toast)
          latest.current.notify(toast.text, toast.done, {
            label: t("web.fullExport.toast.open"),
            run: () => latest.current.onOpen(),
          });
        return true;
      }
      const effect = failureEffect(result.error);
      if (effect === "signed_out") latest.current.onSignedOut();
      else if (effect === "refused") {
        known.current = null;
        setPage(null);
        latest.current.onRefused();
      }
      setFailed(true);
      return false;
    },
    [personId],
  );

  const reload = useCallback(() => void take(api.page()), [api, take]);
  useEffect(() => {
    if (enabled) {
      if (online) reload();
      return;
    }
    latestRequestId.current++;
    known.current = null;
    setPage(null);
  }, [enabled, online, reload]);

  const building = enabled && page?.latest?.state === "building";
  useEffect(() => {
    if (!building || !online) return;
    const timer = setInterval(() => void take(api.poll()), POLL_MS);
    return () => clearInterval(timer);
  }, [building, online, api, take]);

  // Set again by every answer: with this clock ahead of the server's, the first
  // read after expiry still says the file is kept.
  useEffect(() => {
    const expires = nextExpiry(page);
    if (expires === null || !online) return;
    const timer = setTimeout(
      () => void take(api.poll()),
      Math.max(POLL_MS, expires - Date.now() + 1000),
    );
    return () => clearTimeout(timer);
  }, [page, online, api, take]);

  const start = useCallback(async (): Promise<boolean> => {
    setStarting(true);
    setStartFailed(false);
    const started = await take(api.start(siteId));
    setStarting(false);
    setStartFailed(!started);
    return started;
  }, [api, siteId, take]);

  return { page, failed, starting, startFailed, reload, start };
}

export type FullExports = ReturnType<typeof useFullExport>;
