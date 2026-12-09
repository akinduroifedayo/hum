import { t } from "@hum/i18n/web";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { saveFile } from "../audit/useAuditExport.ts";
import type { ToastAction } from "../shell/Toast.tsx";
import {
  createTimeSheetExportApi,
  type TimeSheetExportRecord,
  type TimeSheetPress,
  type TimeSheetSelection,
} from "../time-sheet-export-api.ts";
import {
  activeExport,
  EXPORT_CONFIRM_MS,
  EXPORT_POLL_MS,
  emptyExport,
  pressable,
  pressOutcome,
  receiveExport,
  visibleExport,
} from "../time-sheet-export-model.ts";

const api = createTimeSheetExportApi();

function watcher(scope: string) {
  return {
    scope,
    view: emptyExport,
    synced: false,
    connection: 0,
    lost: false,
    started: new Set<string>(),
    attempt: 0,
    /** The connection dropped while the latest press was unanswered. */
    dropped: false,
    confirmation: undefined as ReturnType<typeof setTimeout> | undefined,
    controller: new AbortController(),
  };
}

export function useTimeSheetExport({
  scope,
  siteId,
  enabled,
  online,
  onPage,
  notify,
  clearExportToast,
  onAccessChange,
}: {
  scope: string;
  siteId: string;
  enabled: boolean;
  online: boolean;
  onPage: boolean;
  notify: (text: string, done?: boolean, action?: ToastAction) => void;
  clearExportToast: (text: string) => void;
  onAccessChange: () => void;
}) {
  const current = useRef<ReturnType<typeof watcher> | null>(null);
  const latest = useRef({
    enabled,
    online,
    onPage,
    notify,
    clearExportToast,
    onAccessChange,
  });
  const showingToast = useRef<string | null>(null);
  const [shown, setShown] = useState({
    scope,
    view: emptyExport,
    synced: false,
    lost: false,
  });

  useLayoutEffect(() => {
    latest.current = {
      enabled,
      online,
      onPage,
      notify,
      clearExportToast,
      onAccessChange,
    };
  }, [enabled, online, onPage, notify, clearExportToast, onAccessChange]);

  const show = useCallback((watch: ReturnType<typeof watcher>) => {
    setShown({
      scope: watch.scope,
      view: watch.view,
      synced: watch.synced,
      lost: watch.lost,
    });
  }, []);

  useLayoutEffect(() => {
    const watch = watcher(scope);
    current.current = watch;
    show(watch);
    return () => {
      watch.controller.abort();
      clearTimeout(watch.confirmation);
      current.current = null;
    };
  }, [scope, show]);

  const loseAccess = useCallback(() => {
    const watch = current.current;
    if (!watch || watch.lost) return;
    watch.lost = true;
    watch.view = emptyExport;
    watch.started.clear();
    watch.controller.abort();
    clearTimeout(watch.confirmation);
    show(watch);
    showingToast.current = null;
    latest.current.notify(t("web.labour.exportAccessLost"));
    latest.current.onAccessChange();
  }, [show]);

  useLayoutEffect(() => {
    const watch = current.current;
    if (!watch || online) return;
    watch.connection++;
    watch.synced = false;
    if (watch.view.local?.kind === "starting") watch.dropped = true;
    show(watch);
  }, [online, scope, show]);

  useLayoutEffect(() => {
    const watch = current.current;
    if (!watch) return;
    if (!enabled && (watch.synced || watch.started.size || watch.view.record)) {
      loseAccess();
    }
    if (showingToast.current && (!enabled || !online)) {
      latest.current.clearExportToast(showingToast.current);
      showingToast.current = null;
    }
    if (!onPage && watch.view.local) {
      watch.view = { ...watch.view, local: null };
      show(watch);
    }
  }, [enabled, online, onPage, loseAccess, show]);

  useLayoutEffect(
    () => () => {
      if (showingToast.current) {
        latest.current.clearExportToast(showingToast.current);
        showingToast.current = null;
      }
    },
    [scope],
  );

  const isCurrent = useCallback(
    (watch: ReturnType<typeof watcher>) =>
      current.current === watch && !watch.lost && latest.current.enabled,
    [],
  );

  const [refreshVersion, refreshNow] = useState(0);

  const download = useCallback(
    async (record: TimeSheetExportRecord) => {
      const watch = current.current;
      if (
        !watch ||
        watch.scope !== scope ||
        !isCurrent(watch) ||
        !latest.current.online ||
        !watch.synced ||
        watch.view.record?.version !== record.version ||
        record.state !== "ready" ||
        watch.view.downloading
      )
        return;
      const connection = watch.connection;
      watch.view = { ...watch.view, downloading: true };
      show(watch);
      const result = await api.download(
        siteId,
        record,
        watch.controller.signal,
      );
      if (!isCurrent(watch)) return;
      if (!result.ok && result.error.error === "access") {
        loseAccess();
        return;
      }
      if (watch.view.record?.version !== record.version) return;
      watch.view = { ...watch.view, downloading: false };
      if (!latest.current.online || watch.connection !== connection) {
        show(watch);
        return;
      }
      if (result.ok) {
        saveFile(result.value);
        watch.view = { ...watch.view, downloaded: true, downloadFailed: false };
      } else if (
        result.error.error === "expired" ||
        result.error.error === "missing"
      ) {
        watch.view = {
          ...watch.view,
          downloadFailed: result.error.error === "missing",
        };
        refreshNow((version) => version + 1);
      } else {
        watch.view = { ...watch.view, downloadFailed: true };
      }
      show(watch);
    },
    [scope, siteId, isCurrent, loseAccess, show],
  );

  const accept = useCallback(
    (
      watch: ReturnType<typeof watcher>,
      record: TimeSheetExportRecord | null,
    ) => {
      const previous = watch.view.record;
      const next = receiveExport(watch.view, record);
      if (next === watch.view || !record) return;
      watch.view = next;
      if (activeExport(record)) return;
      const pressedHere = watch.started.delete(record.pressId);
      const wasRunning =
        previous?.pressId === record.pressId && activeExport(previous);
      if ((!pressedHere && !wasRunning) || latest.current.onPage) return;
      if (record.state === "ready") {
        const text = t("web.labour.exportReadyToast");
        showingToast.current = text;
        latest.current.notify(text, true, {
          label: t("web.labour.exportDownload"),
          run: () => void download(record),
        });
      } else if (record.state === "failed") {
        const text = t("web.labour.exportFailedTitle");
        showingToast.current = text;
        latest.current.notify(text);
      }
    },
    [download],
  );

  const read = useCallback(async () => {
    const watch = current.current;
    if (!watch || !isCurrent(watch) || !latest.current.online) return;
    const connection = watch.connection;
    const result = await api.latest(siteId, watch.controller.signal);
    if (
      !isCurrent(watch) ||
      !latest.current.online ||
      watch.connection !== connection
    )
      return;
    if (!result.ok) {
      if (result.error.error === "access" || result.error.error === "missing")
        loseAccess();
      return;
    }
    watch.synced = true;
    accept(watch, result.value);
    // Still no answer when the connection returns: Couldn't confirm, unless the
    // record is live or changed since the press, which visibleExport decides.
    const local = watch.view.local;
    if (watch.dropped && local?.kind === "starting") {
      clearTimeout(watch.confirmation);
      watch.view = pressOutcome(
        watch.view,
        "unconfirmed",
        local.press,
        local.since,
      );
    }
    watch.dropped = false;
    show(watch);
  }, [siteId, isCurrent, loseAccess, accept, show]);

  useEffect(() => {
    if (!enabled || !online || shown.lost) return;
    void read();
    const refresh = () => void read();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => {
      const watch = current.current;
      if (
        onPage ||
        (watch && (watch.started.size || activeExport(watch.view.record)))
      )
        refresh();
    }, EXPORT_POLL_MS);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [scope, enabled, online, onPage, shown.lost, read, refreshVersion]);

  function send(press: TimeSheetPress) {
    const watch = current.current;
    if (
      !watch ||
      !isCurrent(watch) ||
      !online ||
      !watch.synced ||
      !pressable(watch.view)
    )
      return false;
    const attempt = ++watch.attempt;
    watch.started.add(press.pressId);
    watch.dropped = false;
    // Over a finished strip, the earlier strip and its download link go at the press.
    watch.view = pressOutcome(watch.view, "starting", press);
    show(watch);
    clearTimeout(watch.confirmation);
    const updateLocal = (kind: "refused" | "unconfirmed") => {
      if (watch.view.local?.press.pressId !== press.pressId) return;
      // An unanswered press offline waits for the reconnect check.
      if (kind === "unconfirmed" && !latest.current.online) return;
      watch.view = pressOutcome(watch.view, kind, press);
      show(watch);
    };
    watch.confirmation = setTimeout(
      () => updateLocal("unconfirmed"),
      EXPORT_CONFIRM_MS,
    );
    void api.press(siteId, press).then((result) => {
      if (!isCurrent(watch) || attempt !== watch.attempt) return;
      clearTimeout(watch.confirmation);
      if (!result.ok) {
        if (result.error.error === "access" || result.error.error === "missing")
          loseAccess();
        else updateLocal("unconfirmed");
        return;
      }
      if (result.value.decision === "refused")
        watch.started.delete(press.pressId);
      // A late answer, even one that arrives offline, still answers the press.
      watch.dropped = false;
      accept(watch, result.value.record);
      if (result.value.decision === "refused") updateLocal("refused");
      show(watch);
    });
    return true;
  }

  const here = shown.scope === scope;
  return {
    view: here && enabled ? visibleExport(shown.view) : emptyExport,
    lost: here && shown.lost,
    available: online && enabled && here && shown.synced && !shown.lost,
    pressable: here && pressable(shown.view),
    start: (selection: TimeSheetSelection) =>
      send({ ...selection, pressId: crypto.randomUUID() }),
    retry: () => {
      const local = current.current?.view.local;
      return local?.kind === "unconfirmed" && send(local.press);
    },
    download,
    loseAccess,
  };
}

export type TimeSheetExports = ReturnType<typeof useTimeSheetExport>;
