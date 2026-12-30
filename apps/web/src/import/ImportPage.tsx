import { t } from "@hum/i18n/web";
import {
  currentSite,
  type ImportBatch,
  type ImportReport,
  type ImportUpload,
  MAX_IMPORT_BYTES,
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
  useSyncExternalStore,
} from "react";
import type { AiApi } from "../ai-api.ts";
import type { AssetTypesApi } from "../asset-types-api.ts";
import { shortWhen } from "../audit-model.ts";
import type { ImportApi } from "../import-api.ts";
import type { AnswerTarget, AskedReview } from "../import-ask-model.ts";
import { importFileProblem, importCopy as words } from "../import-copy.ts";
import type { MatchLoad, OpenFiles } from "../import-model.ts";
import { importFileName, sourceProblem, toBase64 } from "../import-model.ts";
import {
  asksAboutImports,
  type Disclosure,
  disclosureOf,
  matchingDown,
} from "../import-proposals-model.ts";
import { createSupply } from "../import-supply.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, SkeletonLines } from "../shell/States.tsx";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { type SettingsLinks, SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";
import { ImportAskPanel } from "./ImportAskPanel.tsx";
import { AddFiles, SupplyStatus } from "./ImportFiles.tsx";
import { ImportNote } from "./ImportParts.tsx";
import { ImportReportView } from "./ImportReportView.tsx";
import { ImportStart, type Past } from "./ImportStart.tsx";
import { OpenImport } from "./OpenImport.tsx";
import { SentToAi } from "./ProposalNotes.tsx";
import { SavedList } from "./SavedList.tsx";
import { UndoImport } from "./UndoImport.tsx";
import { useImportAsk, useImportSummary } from "./useImportAsk.ts";
import type { ProposalGate } from "./useProposals.ts";

type View =
  | { kind: "start" }
  | {
      kind: "file";
      open: OpenFiles;
      gate: ProposalGate | null;
      /** Whether Ask Hum answers about these files, and sums up their import. */
      asks: boolean;
    }
  | {
      kind: "report";
      batch: Pick<ImportBatch, "id" | "number">;
      /** Null while it loads. */
      report: ImportReport | "failed" | null;
    };

/** The bar's Ask Hum button while it is about the files on this page. */
export interface ImportAskSlot {
  open: boolean;
  press: () => void;
}

/** Mount per site so unsaved mappings stay with the selected site. */
export function ImportPage({
  session,
  organisation,
  api,
  ai = null,
  assetTypes = null,
  online,
  layout,
  narrow,
  askSheet = false,
  onAsk,
  notify,
  nav,
  onDirty,
  onImported,
  onOpenPart,
  onOpenPeople,
  onOpenPm,
  onSignedOut,
  onRefused,
}: {
  session: Session;
  organisation: string;
  api: ImportApi;
  /** Null where this Hum has no AI settings. */
  ai?: AiApi | null;
  /** The types an import may give new assets. */
  assetTypes?: Pick<AssetTypesApi, "list"> | null;
  online: boolean;
  layout: Layout;
  narrow: boolean;
  /** Whether Ask Hum opens as the full-width sheet. */
  askSheet?: boolean;
  /** Takes the bar's Ask Hum button for these files, or gives it back with null. */
  onAsk?: (slot: ImportAskSlot | null) => void;
  notify: (message: string, done?: boolean) => void;
  nav: SettingsLinks;
  onDirty: (dirty: boolean) => void;
  /** Records came in or went, so what the app has read of them is out of date. */
  onImported: () => void;
  onOpenPart?: (id: string) => void;
  onOpenPeople?: () => void;
  onOpenPm?: (id: string) => void;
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

  const lost = useEffectEvent(refuse);
  const [supply] = useState(() =>
    createSupply(api, site.id, (error) => lost(error)),
  );
  const supplied = useSyncExternalStore(supply.subscribe, supply.state);
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.addEventListener("pagehide", supply.cancel);
    return () => {
      window.removeEventListener("pagehide", supply.cancel);
      supply.cancel();
    };
  }, [supply]);

  const readPast = useCallback(() => {
    void api.list(site.id).then((result) => {
      if (result.ok) setPast({ kind: "loaded", batches: result.value });
      else {
        refuse(result.error.error);
        setPast((was) => (was.kind === "loaded" ? was : { kind: "failed" }));
      }
    });
  }, [api, site.id, refuse]);
  /** What Start says about the AI. Nothing until it is known, and nothing is sent then. */
  const [sends, setSends] = useState<
    Disclosure | { down: string } | "loading" | null
  >(ai ? "loading" : null);
  const [asks, setAsks] = useState(false);
  const readSends = useCallback(() => {
    if (!ai) return;
    setSends("loading");
    setAsks(false);
    void ai.settings(site.id).then((result) => {
      if (!result.ok) return setSends(null);
      const down = matchingDown(result.value);
      setSends(down ? { down } : disclosureOf(result.value));
      setAsks(asksAboutImports(result.value));
    });
  }, [ai, site.id]);
  const loadSends = useEffectEvent(readSends);
  useEffect(() => {
    if (view.kind === "start") loadSends();
  }, [view.kind]);
  const [said, setSaid] = useState("");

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

  const ask = useImportAsk({ api, siteId: site.id, onLost: refuse });
  const summary = useImportSummary({ api, siteId: site.id, onLost: refuse });
  const [pillHost, setPillHost] = useState<HTMLDivElement | null>(null);
  const [review, setReview] = useState<AskedReview | null>(null);
  const follow = useRef<((target: AnswerTarget) => void) | null>(null);
  const asking =
    onAsk && view.kind === "file" && view.asks && view.gate && !refused
      ? view.gate
      : null;
  const pressAsk = useEffectEvent(() =>
    ask.setView(ask.view === "open" ? "minimized" : "open"),
  );
  const offerAsk = useEffectEvent((slot: ImportAskSlot | null) =>
    onAsk?.(slot),
  );
  const offered = asking !== null;
  const askOpen = offered && ask.view === "open";
  useEffect(() => {
    offerAsk(offered ? { open: askOpen, press: () => pressAsk() } : null);
  }, [offered, askOpen]);
  useEffect(() => () => offerAsk(null), []);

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
    ask.end();
    setReview(null);
    summary.clear();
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

  const openFile = async (files: readonly File[], told: boolean) => {
    if (!files.length) return;
    const sheets = new Map<ImportUpload, (string | null)[]>();
    const gate =
      ai && told && sends && typeof sends === "object" && "provider" in sends
        ? { disclosed: sends, sheets, ai }
        : null;
    const open: OpenFiles = { items: [], issues: [] };
    let total = 0;
    setProblem(null);
    for (const file of files) {
      const name = importFileName(file.name);
      const fail = (text: string) => open.issues.push({ file: name, text });
      if (file.size + total > MAX_IMPORT_BYTES) {
        fail(t("web.import.setBytes"));
        continue;
      }
      setReading(name);
      const bytes = await file.arrayBuffer().then(
        (b) => new Uint8Array(b),
        () => null,
      );
      if (!bytes) {
        fail(t("web.import.file.unreadable"));
        continue;
      }
      const upload: ImportUpload = { file_name: name, file: toBase64(bytes) };
      const result = await api.read(site.id, upload);
      if (!result.ok) {
        refuse(result.error.error);
        fail(
          result.error.error === "file"
            ? importFileProblem(result.error)
            : t("web.import.file.unreadable"),
        );
        continue;
      }
      sheets.set(
        upload,
        result.value.map(({ sheet }) => sheet),
      );
      const before = open.items.length;
      for (const source of result.value) {
        const problem = sourceProblem(source, open.items);
        if (problem)
          open.issues.push({
            file: source.name,
            text: importFileProblem({ problem }),
          });
        else open.items.push({ source, upload });
      }
      if (open.items.length > before) total += file.size;
    }
    setReading(null);
    if (open.items.length)
      setView({ kind: "file", open, gate, asks: gate !== null && asks });
    else
      setProblem({
        file: open.issues.map((i) => i.file).join(", "),
        text: open.issues.map((i) => i.text).join(" "),
      });
  };

  const openReport = (batch: Pick<ImportBatch, "id" | "number">) => {
    summary.clear();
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
      ? view.open.items.length > 1
        ? t("web.import.wholeTab")
        : (view.open.items[0]?.source.name ?? null)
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
        className={`shell-sheet sites-sheet ai-sheet import-page${drawer ? " is-edge" : ""}${askOpen && !askSheet ? " has-ask" : ""}`}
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
                  <li
                    aria-current="page"
                    className="import-crumb"
                    title={crumb}
                  >
                    {crumb}
                  </li>
                </>
              )}
            </ol>
          </nav>
        </header>
        <p role="status" className="sr-only">
          {said}
        </p>
        {refused ? (
          <div className="sites-body">
            <ImportNote title={t("web.import.refused", { site: site.name })}>
              {t("web.import.refusedBody")}
            </ImportNote>
          </div>
        ) : view.kind === "start" ? (
          <ImportStart
            asks={sends !== null && typeof sends === "object" && "id" in sends}
            sent={
              sends === "loading" ? (
                <SkeletonLines rows={3} label={t("web.import.ai.settings")} />
              ) : sends && "id" in sends ? (
                <SentToAi disclosed={sends} asks={asks} onAi={nav.onAi} />
              ) : sends ? (
                <section className="form-panel">
                  <h2>{t("web.import.nothingSent")}</h2>
                  <p>{sends.down}</p>
                  <p>{t("web.import.localRead")}</p>
                </section>
              ) : undefined
            }
            saved={
              typeof sets === "string" ? (
                matchStatus
              ) : (
                <SavedList
                  sets={sets}
                  when={when}
                  online={online}
                  edit={async (change) => {
                    const request = ++latest.current;
                    const result = await api.matches(site.id, change);
                    if (request !== latest.current) return null;
                    if (result.ok) {
                      setSets(result.value);
                      if (!result.value.length) heading.current?.focus();
                    } else if (result.error.error === "matches_changed") {
                      const { id, name } = change;
                      const { set } = result.error;
                      if (set) {
                        setSets([set, ...sets.filter((s) => s.id !== id)]);
                        return "matches_changed";
                      }
                      const now = await api.matches(site.id);
                      if (request !== latest.current) return null;
                      const left = now.ok
                        ? now.value
                        : sets.filter((s) => s.id !== id);
                      setSets(left);
                      // A set someone else deleted is as deleted as it was meant to be.
                      if (name === null) {
                        if (!left.length) heading.current?.focus();
                        return null;
                      }
                    } else refuse(result.error.error);
                    return result.ok ? null : result.error.error;
                  }}
                />
              )
            }
            files={
              <div className="import-files">
                <AddFiles
                  supply={supply}
                  online={online}
                  label={t("web.import.files.add")}
                />
                <SupplyStatus
                  supply={supply}
                  state={supplied}
                  online={online}
                />
              </div>
            }
            siteName={site.name}
            problem={problem}
            reading={reading}
            past={past}
            online={online}
            heading={heading}
            when={when}
            onFiles={(files, told) => void openFile(files, told)}
            onOpen={openReport}
            onRetry={() => {
              setPast({ kind: "loading" });
              readPast();
            }}
          />
        ) : view.kind === "file" ? (
          typeof sets === "string" ? (
            <div className="sites-body import-ask">
              {matchStatus}
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={leave.close}
              >
                {t("web.import.otherFiles")}
              </button>
            </div>
          ) : (
            <OpenImport
              gate={view.gate}
              onSay={setSaid}
              sets={sets}
              supply={supply}
              supplied={supplied}
              siteId={site.id}
              siteName={site.name}
              open={view.open}
              api={api}
              assetTypes={assetTypes}
              online={online}
              compact={compact}
              narrow={narrow}
              heading={heading}
              past={past.kind === "loaded" ? past.batches : []}
              when={when}
              onAnother={leave.close}
              onLost={refuse}
              onSetChanged={(id, set) =>
                setSets(
                  set
                    ? sets.map((s) => (s.id === id ? set : s))
                    : sets.filter((s) => s.id !== id),
                )
              }
              onReview={
                asking
                  ? {
                      sheets: asking.sheets,
                      show: setReview,
                      follow,
                      pillHost: setPillHost,
                    }
                  : undefined
              }
              onDone={(report, singleKind) => {
                supply.clear();
                ask.end();
                setReview(null);
                if (view.gate && view.asks)
                  summary.ask(report, view.gate.disclosed);
                setView({ kind: "report", batch: report, report });
                notify(
                  words.doneToast(
                    singleKind,
                    report.number,
                    report.counts,
                    site.name,
                  ),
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
            summary={
              summary.summary?.id === view.report.id
                ? {
                    read: summary.summary.read,
                    provider: summary.provider,
                    online,
                    onAgain: summary.again,
                  }
                : null
            }
            siteName={site.name}
            when={when}
            onOpenPart={onOpenPart}
            onOpenPeople={onOpenPeople}
            onOpenPm={onOpenPm}
            undo={
              <UndoImport
                key={view.report.id}
                siteId={site.id}
                siteName={site.name}
                report={view.report}
                api={api}
                online={online}
                onOpen={openReport}
                onLost={refuse}
                onDone={(report) => {
                  summary.clear();
                  setView({ kind: "report", batch: report, report });
                  notify(
                    t("web.import.undo.toast", {
                      name: words.batch(report.number),
                    }),
                    true,
                  );
                  onImported();
                  heading.current?.focus();
                }}
              />
            }
            compact={compact}
            narrow={narrow}
            heading={heading}
            onNext={start}
          />
        )}
        {asking && review ? (
          <ImportAskPanel
            ask={ask}
            review={review}
            disclosure={asking.disclosed.id}
            provider={asking.disclosed.provider}
            siteName={site.name}
            online={online}
            pillHost={pillHost}
            sheet={askSheet}
            onFollow={(target) => {
              if (askSheet) ask.setView("minimized");
              follow.current?.(target);
            }}
          />
        ) : null}
      </main>
      {leave.question}
    </>
  );
}
