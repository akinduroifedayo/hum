import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type {
  AuditApi,
  AuditExport,
  AuditFailure,
  AuditFile,
} from "../audit-api.ts";
import { auditCopy as words } from "../audit-copy.ts";
import {
  EMPTY_TRAIL,
  failureEffect,
  isFiltered,
  NO_FILTERS,
  readSavedTrail,
  requestKey,
  SEARCH_DELAY_MS,
  savedFrom,
  serverFilter,
  type TrailFilters,
  trailReducer,
  writeSavedTrail,
} from "../audit-model.ts";
import type { KeyValueStore } from "../device.ts";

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

export function useAuditTrail({
  api,
  store,
  scope,
  siteId,
  timeZone,
  online,
  initial,
  notify,
  onSignedOut,
  onRefused,
}: {
  api: AuditApi;
  store: KeyValueStore;
  scope: string;
  siteId: string;
  timeZone: string;
  online: boolean;
  initial?: Partial<TrailFilters>;
  notify: (text: string, done?: boolean) => void;
  onSignedOut: () => void;
  onRefused: () => void;
}) {
  const [filters, setFilters] = useState<TrailFilters>({
    ...NO_FILTERS,
    ...initial,
  });
  // The search asks the server 250ms after typing stops.
  const [query, setQuery] = useState(filters.query);
  useEffect(() => {
    if (filters.query.trim() === "") {
      setQuery("");
      return;
    }
    const timer = setTimeout(() => setQuery(filters.query), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [filters.query]);

  const applied = { ...filters, query };
  const unfiltered = !isFiltered(applied);
  const [day, setDay] = useState(() => new Date());
  const filter = serverFilter(applied, day, timeZone);
  const key = requestKey(scope, filter);
  const [state, dispatch] = useReducer(trailReducer, EMPTY_TRAIL);
  const [reloads, setReloads] = useState(0);
  const filterRef = useRef(filter);
  filterRef.current = filter;
  const cursor = useRef<string | null>(null);
  cursor.current = state.key === key ? state.nextCursor : null;

  const fail = useCallback(
    (failure: AuditFailure) => {
      const effect = failureEffect(failure);
      if (effect === "signed_out") onSignedOut();
      if (effect === "refused") {
        // A role that lost the trail must not keep reading it offline.
        writeSavedTrail(store, scope, null);
        onRefused();
      }
    },
    [onSignedOut, onRefused, store, scope],
  );

  const fetchPage = useCallback(
    (append: boolean) => {
      const wanted = { ...filterRef.current };
      if (append && cursor.current) wanted.cursor = cursor.current;
      api.page(siteId, wanted).then((result) => {
        if (result.ok) {
          dispatch({
            type: "loaded",
            key,
            page: result.value,
            append,
            at: new Date().toISOString(),
          });
          return;
        }
        fail(result.error);
        dispatch({ type: "failed", key, append });
      });
    },
    [api, siteId, key, fail],
  );

  useEffect(() => {
    void reloads;
    dispatch({
      type: "open",
      key,
      saved: unfiltered ? readSavedTrail(store, scope) : null,
    });
    fetchPage(false);
  }, [key, unfiltered, store, scope, fetchPage, reloads]);

  // The unfiltered trail is kept for reading offline.
  useEffect(() => {
    if (!unfiltered || state.key !== key) return;
    const saved = savedFrom(state, new Date());
    if (saved) writeSavedTrail(store, scope, saved);
  }, [state, unfiltered, key, store, scope]);

  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) {
      setDay(new Date());
      setReloads((n) => n + 1);
    }
    wasOnline.current = online;
  }, [online]);

  const loadMore = useCallback(() => {
    if (state.savedAt !== null) {
      setReloads((n) => n + 1);
      return;
    }
    dispatch({ type: "more", key });
    fetchPage(true);
  }, [state.savedAt, key, fetchPage]);

  // Export: one per person; a background one is polled until it settles.
  const [job, setJob] = useState<AuditExport | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [run, setRun] = useState<ExportRun>({ kind: "idle" });
  const jobScope = useRef(scope);
  jobScope.current = scope;
  const jobRef = useRef(job);
  jobRef.current = job;

  const readJob = useCallback(() => {
    const asked = scope;
    api.latestExport(siteId).then((result) => {
      if (jobScope.current !== asked) return;
      if (!result.ok) {
        if (failureEffect(result.error) !== "offline") fail(result.error);
        return;
      }
      const was = jobRef.current;
      const next = result.value;
      if (
        was?.state === "preparing" &&
        next?.id === was.id &&
        next.state !== "preparing"
      )
        notify(
          next.state === "ready" ? words.readyToast : words.failedTitle,
          next.state === "ready",
        );
      if (next?.id !== was?.id) setDownloaded(false);
      jobRef.current = next;
      setJob(next);
    });
  }, [api, siteId, scope, notify, fail]);

  useEffect(() => {
    if (online) readJob();
  }, [online, readJob]);

  useEffect(() => {
    if (!online || job?.state !== "preparing") return;
    const timer = setInterval(readJob, POLL_MS);
    return () => clearInterval(timer);
  }, [online, job?.state, readJob]);

  const startExport = useCallback(async (): Promise<boolean> => {
    setRun({ kind: "sending" });
    const result = await api.startExport(siteId, filterRef.current);
    if (result.ok) {
      setRun({ kind: "idle" });
      if (result.value.kind === "file") {
        saveFile(result.value.file);
        notify(words.downloaded, true);
      } else {
        setJob(result.value.job);
        setDownloaded(false);
      }
      return true;
    }
    // One export per person: one already running is the one to show.
    if (result.error.error === "export_running") {
      setRun({ kind: "idle" });
      readJob();
      return true;
    }
    const effect = failureEffect(result.error);
    fail(result.error);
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
  }, [api, siteId, notify, fail, readJob]);

  const download = useCallback(async () => {
    if (!job) return;
    const result = await api.download(siteId, job.id);
    if (result.ok) {
      saveFile(result.value);
      setDownloaded(true);
      return;
    }
    if (result.error.error === "expired") setJob({ ...job, state: "expired" });
    else if (failureEffect(result.error) === "offline")
      notify(words.downloadOffline);
    else {
      fail(result.error);
      notify(words.exportFailed);
    }
  }, [api, siteId, job, notify, fail]);

  return {
    filters,
    setFilters,
    /** The filters the shown answer is for (search applied after its pause). */
    applied,
    state: state.key === key ? state : { ...EMPTY_TRAIL, key },
    reload: () => setReloads((n) => n + 1),
    loadMore,
    job,
    downloaded,
    run,
    clearRun: () => setRun({ kind: "idle" }),
    startExport,
    download,
  };
}

export type AuditTrail = ReturnType<typeof useAuditTrail>;
