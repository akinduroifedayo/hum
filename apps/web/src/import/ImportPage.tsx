import { t } from "@hum/i18n/web";
import {
  currentSite,
  type ImportBatch,
  type ImportReport,
  MAX_IMPORT_BYTES,
  readImportCsv,
  type Session,
} from "@hum/session";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { shortWhen } from "../audit-model.ts";
import type { ImportApi } from "../import-api.ts";
import { importFileProblem, importCopy as words } from "../import-copy.ts";
import {
  fileLayouts,
  importFileName,
  type MatchLoad,
  toBase64,
} from "../import-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, SkeletonLines } from "../shell/States.tsx";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { type SettingsLinks, SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";
import { ImportNote } from "./ImportParts.tsx";
import { ImportReportView } from "./ImportReportView.tsx";
import { ImportStart, type Past } from "./ImportStart.tsx";
import { type OpenFile, OpenImport } from "./OpenImport.tsx";
import { SavedList } from "./SavedList.tsx";

type View =
  | { kind: "start" }
  | { kind: "file"; open: OpenFile }
  | {
      kind: "report";
      batch: Pick<ImportBatch, "id" | "number">;
      /** Null while it loads. */
      report: ImportReport | "failed" | null;
    };

/**
 * Settings › Import (#1471): one CSV file of assets or locations into the open
 * site, matched by hand. Mount it per site.
 */
export function ImportPage({
  session,
  organisation,
  api,
  online,
  layout,
  narrow,
  notify,
  nav,
  onDirty,
  onImported,
  onSignedOut,
  onRefused,
}: {
  session: Session;
  organisation: string;
  api: ImportApi;
  online: boolean;
  layout: Layout;
  /** No room for the sheet: everything goes in one column. */
  narrow: boolean;
  notify: (message: string, done?: boolean) => void;
  nav: SettingsLinks;
  onDirty: (dirty: boolean) => void;
  /** Records came in, so what the app has read of them is out of date. */
  onImported: () => void;
  onSignedOut: () => void;
  onRefused: () => void;
}) {
  const site = currentSite(session);
  const [view, setView] = useState<View>({ kind: "start" });
  const [sets, setSets] = useState<MatchLoad>("loading");
  const [past, setPast] = useState<Past>({ kind: "loading" });
  const [reading, setReading] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ file: string; text: string } | null>(
    null,
  );
  const [refused, setRefused] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const refuse = useCallback(
    (error: string) => {
      if (error === "signed_out" || error === "session_ended") onSignedOut();
      else if (error === "role_refused" || error === "not_found") {
        setRefused(true);
        onRefused();
      }
    },
    [onSignedOut, onRefused],
  );

  const readPast = useCallback(() => {
    void api.list(site.id).then((result) => {
      if (result.ok) setPast({ kind: "loaded", batches: result.value });
      else {
        refuse(result.error.error);
        setPast((was) => (was.kind === "loaded" ? was : { kind: "failed" }));
      }
    });
  }, [api, site.id, refuse]);
  const latest = useRef(0);
  const readSets = useCallback(() => {
    const request = ++latest.current;
    setSets("loading");
    void api.matches(site.id).then((result) => {
      if (request !== latest.current) return;
      if (result.ok) setSets(result.value);
      else {
        refuse(result.error.error);
        setSets("failed");
      }
    });
  }, [api, site.id, refuse]);
  useEffect(readPast, [readPast]);
  const loadInitialSets = useEffectEvent(readSets);
  useEffect(() => {
    loadInitialSets();
  }, []);

  const dirty = view.kind === "file" && !refused;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  useEffect(() => {
    if (!dirty) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);

  // Each view starts at its title, except the first one.
  const viewKey =
    view.kind === "report" && view.report === null ? "opening" : view.kind;
  const shown = useRef(viewKey);
  useLayoutEffect(() => {
    if (shown.current === viewKey) return;
    shown.current = viewKey;
    heading.current?.focus();
  }, [viewKey]);

  const start = () => {
    setView({ kind: "start" });
    setProblem(null);
    readPast();
    readSets();
  };
  const leave = useLeaveAsk({
    dirty,
    intro: t("web.import.leave", { site: site.name }),
    onClose: start,
  });

  const openFile = async (files: readonly File[]) => {
    const [file] = files;
    if (!file) return;
    const name = importFileName(file.name);
    const refuseFile = (text: string) => setProblem({ file: name, text });
    if (files.length > 1) return refuseFile(t("web.import.file.several"));
    if (file.size > MAX_IMPORT_BYTES)
      return refuseFile(importFileProblem({ problem: "too_large" }));
    setProblem(null);
    setReading(name);
    const bytes = await file.arrayBuffer().then(
      (buffer) => new Uint8Array(buffer),
      () => null,
    );
    setReading(null);
    if (!bytes) return refuseFile(t("web.import.file.unreadable"));
    const table = readImportCsv(bytes);
    if ("problem" in table) return refuseFile(importFileProblem(table));
    setView({ kind: "file", open: { name, file: toBase64(bytes), table } });
  };

  const openReport = (batch: Pick<ImportBatch, "id" | "number">) => {
    setView({ kind: "report", batch, report: null });
    void api.report(site.id, batch.id).then((result) => {
      if (!result.ok) refuse(result.error.error);
      setView((was) =>
        was.kind === "report" && was.batch.id === batch.id
          ? { ...was, report: result.ok ? result.value : "failed" }
          : was,
      );
    });
  };

  const layouts =
    view.kind === "file" ? fileLayouts(sets, view.open.table) : null;
  const matchStatus =
    sets === "loading" ? (
      <SkeletonLines rows={2} label={t("web.import.matches")} />
    ) : sets === "failed" ? (
      <LoadFailed
        title={t("web.import.matchesFailed")}
        body={t("web.import.matchesRetry")}
        offline={!online}
        onRetry={readSets}
      />
    ) : null;
  const when = (iso: string) => shortWhen(iso, site.time_zone, new Date());
  const compact = layout === "compact";
  // The sheet takes the page from edge to edge, so the sections move to a drawer.
  const drawer = compact || view.kind !== "start";
  const closeDrawer = () => {
    setDrawerOpen(false);
    trigger.current?.focus();
  };
  const tray = (
    <SettingsTray
      {...nav}
      current="import"
      organisation={organisation}
      siteName={site.name}
      count={null}
      onClose={drawer ? closeDrawer : undefined}
    />
  );
  const crumb =
    view.kind === "file"
      ? view.open.name
      : view.kind === "report"
        ? words.batch(view.batch.number)
        : null;

  return (
    <>
      {drawer ? (
        <>
          <div
            className={`tray-scrim${drawerOpen ? " is-open" : ""}`}
            aria-hidden="true"
            onClick={closeDrawer}
          />
          <aside
            id={drawerId}
            className={`shell-tray settings-tray is-drawer${drawerOpen ? " is-open" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={sitesCopy.settings}
            inert={!drawerOpen}
            onKeyDown={(event: KeyboardEvent) => {
              if (event.key !== "Escape") return;
              event.preventDefault();
              closeDrawer();
            }}
          >
            {tray}
          </aside>
        </>
      ) : (
        <aside
          className="shell-tray settings-tray"
          aria-label={sitesCopy.settings}
        >
          {tray}
        </aside>
      )}
      <main
        className={`shell-sheet sites-sheet ai-sheet import-page${drawer ? " is-edge" : ""}`}
      >
        <header className="sheet-head">
          {drawer ? (
            <button
              ref={trigger}
              type="button"
              className="hum-btn hum-btn--secondary sites-tray-button"
              aria-label={sitesCopy.openSettingsTray}
              aria-expanded={drawerOpen}
              aria-controls={drawerId}
              onClick={() => setDrawerOpen(true)}
            >
              <Icon id="sidebar" size={16} />
            </button>
          ) : null}
          <nav aria-label={copy.breadcrumb}>
            <ol className="sheet-crumbs is-chevron">
              {narrow && crumb !== null ? (
                <li aria-label={site.name}>…</li>
              ) : (
                <li>{site.name}</li>
              )}
              {crumb === null ? (
                <li aria-current="page">{t("web.import.title")}</li>
              ) : (
                <>
                  <li>
                    <button
                      type="button"
                      className="ai-crumb"
                      onClick={leave.close}
                    >
                      {t("web.import.title")}
                    </button>
                  </li>
                  <li aria-current="page">{crumb}</li>
                </>
              )}
            </ol>
          </nav>
        </header>
        {refused ? (
          <div className="sites-body">
            <ImportNote title={t("web.import.refused", { site: site.name })}>
              {t("web.import.refusedBody")}
            </ImportNote>
          </div>
        ) : view.kind === "start" ? (
          <ImportStart
            saved={
              typeof sets === "string" ? (
                matchStatus
              ) : (
                <SavedList
                  sets={sets}
                  when={when}
                  edit={async (id, name) => {
                    const result = await api.matches(site.id, { id, name });
                    if (result.ok) setSets(result.value);
                    else refuse(result.error.error);
                    return result.ok ? null : result.error.error;
                  }}
                />
              )
            }
            siteName={site.name}
            problem={problem}
            reading={reading}
            past={past}
            online={online}
            heading={heading}
            when={when}
            onFiles={(files) => void openFile(files)}
            onOpen={openReport}
            onRetry={() => {
              setPast({ kind: "loading" });
              readPast();
            }}
          />
        ) : view.kind === "file" ? (
          !layouts || typeof layouts === "string" ? (
            <div className="sites-body import-ask">
              {matchStatus}
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={leave.close}
              >
                {t("web.import.chooseAnother")}
              </button>
            </div>
          ) : (
            <OpenImport
              {...layouts}
              siteId={site.id}
              siteName={site.name}
              open={view.open}
              api={api}
              online={online}
              compact={compact}
              narrow={narrow}
              heading={heading}
              onAnother={leave.close}
              onLost={refuse}
              onDone={(report) => {
                setView({ kind: "report", batch: report, report });
                notify(
                  words.doneToast(report.kind, report.counts.new, site.name),
                  true,
                );
                onImported();
              }}
            />
          )
        ) : view.report === null ? (
          <div className="sites-body import-ask" aria-busy="true">
            <SkeletonLines rows={6} label={words.batch(view.batch.number)} />
          </div>
        ) : view.report === "failed" ? (
          <div className="sites-body import-ask">
            <LoadFailed
              title={t("web.import.reportFailed")}
              body={
                online ? statesCopy.serverBody : t("web.import.pastOffline")
              }
              offline={!online}
              onRetry={() => openReport(view.batch)}
            />
          </div>
        ) : (
          <ImportReportView
            report={view.report}
            when={when(view.report.created_at)}
            compact={compact}
            narrow={narrow}
            heading={heading}
            onNext={start}
          />
        )}
      </main>
      {leave.question}
    </>
  );
}
