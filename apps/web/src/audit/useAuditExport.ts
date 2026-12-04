import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AuditApi,
  AuditExport,
  AuditFailure,
  AuditFile,
  AuditFilter,
} from "../audit-api.ts";
import { auditCopy as words } from "../audit-copy.ts";
import { failureEffect, writeSavedTrail } from "../audit-model.ts";
import type { KeyValueStore } from "../device.ts";
import type { ToastAction } from "../shell/Toast.tsx";

const POLL_MS = 5000;

/** Hands a CSV to the browser's downloads; the link never outlives the click. */
export function saveFile(file: AuditFile): void {
  const url = URL.createObjectURL(file.blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export type ExportRun =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "problem"; text: string };

/** An export at one scope, read through the API and site it was found at. */
interface Watch {
  api: AuditApi;
  siteId: string;
  job: AuditExport | null;
  downloaded: boolean;
  /** The filters it was started with in this session, for `Try again`. */
  filter: AuditFilter | null;
}

/**
 * Exports, mounted once in the shell (56-23): a background one is polled
 * wherever the person is in Hum, and its ready toast offers `Download`.
 * Each scope (organisation, person, site, role) keeps its own export, so
 * the strip only shows at the site it was started for.
 */
export function useAuditExport({
  api,
  store,
  scope,
  siteId,
  enabled,
  online,
  notify,
  onSignedOut,
  onRefused,
}: {
  /** Undefined where this Hum has no audit trail. */
  api: AuditApi | undefined;
  store: KeyValueStore;
  scope: string;
  siteId: string;
  /** Whether this person may export at the open site. */
  enabled: boolean;
  online: boolean;
  notify: (text: string, done?: boolean, action?: ToastAction) => void;
  onSignedOut: () => void;
  onRefused: () => void;
}) {
  const [watches, setWatches] = useState<Record<string, Watch>>({});
  const watchesRef = useRef(watches);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const [run, setRun] = useState<ExportRun>({ kind: "idle" });
  const latest = useRef({ notify, onSignedOut, onRefused, store });
  latest.current = { notify, onSignedOut, onRefused, store };

  const put = useCallback(
    (key: string, next: (was: Watch | undefined) => Watch | null) => {
      const all = { ...watchesRef.current };
      const value = next(all[key]);
      if (value) all[key] = value;
      else delete all[key];
      watchesRef.current = all;
      setWatches(all);
    },
    [],
  );

  const fail = useCallback(
    (failure: AuditFailure, key: string) => {
      const effect = failureEffect(failure);
      if (effect === "signed_out") latest.current.onSignedOut();
      if (effect === "refused") {
        // A role that lost the trail must not keep reading it offline.
        writeSavedTrail(latest.current.store, key, null);
        put(key, () => null);
        latest.current.onRefused();
      }
    },
    [put],
  );

  const download = useCallback(
    async (
      key: string,
      target?: { api: AuditApi; siteId: string; jobId: string },
    ) => {
      const watch = watchesRef.current[key];
      const request =
        target ??
        (watch?.job
          ? { api: watch.api, siteId: watch.siteId, jobId: watch.job.id }
          : null);
      if (!request) return;
      const result = await request.api.download(request.siteId, request.jobId);
      if (!live.current) return;
      if (result.ok) {
        saveFile(result.value);
        put(key, (was) =>
          was?.job?.id === request.jobId
            ? { ...was, downloaded: true }
            : (was ?? null),
        );
        return;
      }
      if (result.error.error === "expired") {
        put(key, (was) =>
          was?.job?.id === request.jobId
            ? { ...was, job: { ...was.job, state: "expired" } }
            : (was ?? null),
        );
        latest.current.notify(words.expiredTitle);
      } else if (failureEffect(result.error) === "offline") {
        latest.current.notify(words.downloadOffline);
      } else {
        if (result.error.error !== "not_found") fail(result.error, key);
        latest.current.notify(words.exportFailed);
      }
    },
    [put, fail],
  );

  const read = useCallback(
    (key: string, from: { api: AuditApi; siteId: string }) => {
      from.api.latestExport(from.siteId).then((result) => {
        if (!live.current) return;
        if (!result.ok) {
          if (failureEffect(result.error) !== "offline")
            fail(result.error, key);
          return;
        }
        const was = watchesRef.current[key];
        const next = result.value;
        if (
          was?.job?.state === "preparing" &&
          next?.id === was.job.id &&
          next.state !== "preparing"
        ) {
          if (next.state === "ready")
            latest.current.notify(words.readyToast, true, {
              label: words.readyToastAction,
              run: () => void download(key, { ...from, jobId: next.id }),
            });
          else latest.current.notify(words.failedTitle);
        }
        put(key, (w) => {
          const same = w !== undefined && next?.id === w.job?.id;
          return {
            api: same ? w.api : from.api,
            siteId: from.siteId,
            job: next,
            downloaded: same ? w.downloaded : false,
            filter: next?.filter ?? (same ? w.filter : null),
          };
        });
      });
    },
    [fail, put, download],
  );

  useEffect(() => {
    if (api && enabled && online) read(scope, { api, siteId });
  }, [enabled, online, scope, api, siteId, read]);

  // One watch for the person: whichever export is still preparing, at any site.
  const preparing = Object.keys(watches)
    .filter((key) => watches[key]?.job?.state === "preparing")
    .join(" ");
  useEffect(() => {
    if (!online || preparing === "") return;
    const timer = setInterval(() => {
      for (const [key, watch] of Object.entries(watchesRef.current))
        if (watch.job?.state === "preparing") read(key, watch);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [online, preparing, read]);

  const start = useCallback(
    async (filter: AuditFilter): Promise<boolean> => {
      if (!api) return false;
      const key = scope;
      const from = { api, siteId };
      setRun({ kind: "sending" });
      const result = await api.startExport(siteId, filter);
      if (!live.current) return false;
      if (result.ok) {
        setRun({ kind: "idle" });
        if (result.value.kind === "file") {
          saveFile(result.value.file);
          latest.current.notify(words.downloaded, true);
        } else {
          const { job } = result.value;
          put(key, () => ({ ...from, job, downloaded: false, filter }));
        }
        return true;
      }
      // One export per person: one already running is the one to show.
      if (result.error.error === "export_running") {
        setRun({ kind: "idle" });
        read(key, from);
        return true;
      }
      const effect = failureEffect(result.error);
      fail(result.error, key);
      setRun({
        kind: "problem",
        text:
          effect === "offline"
            ? words.exportOffline
            : effect === "refused"
              ? words.exportRefused
              : words.exportFailed,
      });
      return false;
    },
    [scope, api, siteId, put, read, fail],
  );

  const clearRun = useCallback(() => setRun({ kind: "idle" }), []);
  const here = enabled ? watches[scope] : undefined;
  return {
    job: here?.job ?? null,
    downloaded: here?.downloaded ?? false,
    run,
    clearRun,
    /** Starts an export of the trail as filtered on screen. */
    start,
    /** `Try again` / `Prepare again`: the same filters when this session has them. */
    retry: (fallback: AuditFilter) =>
      start(watchesRef.current[scope]?.filter ?? fallback),
    download: () => download(scope),
  };
}

export type AuditExports = ReturnType<typeof useAuditExport>;
