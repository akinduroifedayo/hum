import { t } from "@hum/i18n/web";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { SheetNote } from "../auth/Field.tsx";
import {
  contentsRows,
  contentsShown,
  earlierRows,
  type PanelAction,
  type PanelView,
  panelView,
} from "../full-export-model.ts";
import { isStarting } from "../full-export-watch.ts";
import { restoredView } from "../restored-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, TryAgain } from "../shell/States.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { type SettingsLinks, SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { type RestoredLinks, RestoredPanels } from "./RestoredPanels.tsx";
import type { FullExports } from "./useFullExport.ts";
import type { RestoredList } from "./useRestored.ts";

/** Settings › Full export, for the whole company (#1466), and what a restore left to do (#1487). */
export function FullExportPage({
  exports,
  restored,
  openRestored,
  organisation,
  siteName,
  timeZone,
  online,
  layout,
  nav,
}: {
  exports: FullExports;
  restored: RestoredList;
  /** Opens where a line is settled; absent when this person can't open it. */
  openRestored: RestoredLinks;
  organisation: string;
  siteName: string;
  /** The open site's, for every time on the page. */
  timeZone: string;
  online: boolean;
  layout: Layout;
  nav: SettingsLinks;
}) {
  const compact = layout === "compact";
  const { page, reload, enter } = exports;
  const { list } = restored;
  const listShown = list !== null;
  const exportPart = useRef<HTMLDivElement>(null);
  // A list that arrives while a control of the export has the focus, or while
  // a start has yet to end, joins the page above it. The export goes once the
  // person is done there.
  const [inUse, setInUse] = useState(!listShown);
  const exportShown = !listShown || inUse;
  const starts = exports.start !== "idle";
  useLayoutEffect(() => {
    const used = exportPart.current?.contains(document.activeElement);
    setInUse((was) => !listShown || used === true || (was && starts));
  });
  useEffect(() => {
    const part = exportPart.current;
    if (!listShown || !inUse || !part) return;
    const onLeave = ({ relatedTarget }: FocusEvent) => {
      // Not when the whole window loses the focus, which it gives back.
      if (document.hasFocus())
        setInUse(starts || part.contains(relatedTarget as Node));
    };
    part.addEventListener("focusout", onLeave);
    return () => part.removeEventListener("focusout", onLeave);
  }, [listShown, inUse, starts]);
  useLayoutEffect(
    () => (exportShown ? enter() : undefined),
    [enter, exportShown],
  );
  // What an earlier visit left is out of date until this one has read.
  const current = exports.settled || !online ? page : null;
  const { contents } = contentsShown(page, exports.counted);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerId = useId();
  const drawerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (drawerOpen) drawerRef.current?.querySelector("button")?.focus();
  }, [drawerOpen]);
  const closeDrawer = () => {
    setDrawerOpen(false);
    triggerRef.current?.focus();
  };
  const onDrawerKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeDrawer();
      return;
    }
    if (event.key !== "Tab") return;
    const items = event.currentTarget.querySelectorAll<HTMLElement>(
      "button:not([disabled]), a[href]",
    );
    const first = items[0];
    const last = items[items.length - 1];
    if (document.activeElement !== (event.shiftKey ? first : last)) return;
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  };
  const tray = (
    <SettingsTray
      {...nav}
      current="full-export"
      organisation={organisation}
      siteName={siteName}
      count={null}
      onClose={compact ? closeDrawer : undefined}
    />
  );

  const back = list && restoredView(list, { timeZone, now: new Date() });
  const lines = back?.groups.flatMap(({ rows }) => rows).length ?? 0;
  const title = useRef<HTMLHeadingElement>(null);
  const focusWithin = useRef(false);
  // The title takes focus when the list opens, and when the line or the button
  // that held it goes. It never takes it from anything else.
  const links = Object.values(openRestored).filter(Boolean).length;
  const focusFor = listShown ? `${list.id} ${lines} ${links}` : "";
  const focusedFor = useRef("");
  useLayoutEffect(() => {
    const opened = listShown && focusedFor.current === "";
    focusedFor.current = focusFor;
    if (!opened && !focusWithin.current) return;
    if (document.activeElement && document.activeElement !== document.body)
      return;
    title.current?.focus();
  }, [focusFor, listShown]);

  const earlier = current ? earlierRows(current, timeZone) : [];
  // Making and downloading an export never waits for a restore to be checked.
  const checked = restored.known || restored.failed || !online;
  const exportBody = !exportShown ? null : current && checked ? (
    <div ref={exportPart} className="settings-page">
      {online && !restored.known ? (
        <SheetNote
          tone="neutral"
          icon="alert"
          body={t("web.restored.notChecked")}
          action={<TryAgain onClick={restored.reload} />}
        />
      ) : null}
      {online || listShown ? null : (
        <SheetNote
          tone="neutral"
          icon="wifi-off"
          body={t("web.fullExport.offline")}
        />
      )}
      <ExportPanel
        view={panelView(current, { timeZone, now: new Date() })}
        exports={exports}
        online={online}
      />
      <section className="form-panel" aria-labelledby={`${drawerId}-contents`}>
        <h2 id={`${drawerId}-contents`}>
          {t("web.fullExport.contents.title")}
        </h2>
        <dl className="fx-rows">
          {contentsRows(contents).map((row) => (
            <div key={row.group} className="fx-row">
              <dt>{row.label}</dt>
              <dd>{row.count}</dd>
            </div>
          ))}
        </dl>
        <p className="fx-never">
          <Icon id="lock" size={16} />
          <span>{t("web.fullExport.never")}</span>
        </p>
      </section>
      {earlier.length > 0 ? (
        <section className="form-panel" aria-labelledby={`${drawerId}-earlier`}>
          <h2 id={`${drawerId}-earlier`}>
            {t("web.fullExport.earlier.title")}
          </h2>
          <ul className="fx-rows">
            {earlier.map((row) => (
              <li key={row.id} className="fx-row fx-earlier">
                <span className="fx-when">{row.when}</span>
                <span className="fx-who">{row.name}</span>
                <span className="fx-size">{row.size}</span>
                <span className="fx-end">
                  {row.download && online ? (
                    <a
                      className="fx-link"
                      href={row.download.href}
                      download
                      aria-label={row.download.label}
                    >
                      {t("web.fullExport.earlier.download")}
                    </a>
                  ) : row.download ? (
                    <button
                      type="button"
                      className="ai-text-button"
                      aria-label={row.download.label}
                      disabled
                    >
                      {t("web.fullExport.earlier.download")}
                    </button>
                  ) : (
                    row.deleted
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="ai-row-detail">{t("web.fullExport.restore")}</p>
    </div>
  ) : listShown ? null : (checked && exports.failed) || !online ? (
    <div className="settings-page">
      <div className="form-panel">
        <LoadFailed
          title={t("web.fullExport.loadFailed")}
          body={
            online
              ? t("web.fullExport.loadFailedBody")
              : t("web.fullExport.loadOffline")
          }
          offline={!online}
          onRetry={reload}
        />
      </div>
    </div>
  ) : (
    <Loading />
  );
  const body = (
    <>
      {back ? (
        <RestoredPanels
          view={back}
          restored={restored}
          open={openRestored}
          online={online}
        />
      ) : null}
      {exportBody}
    </>
  );

  return (
    <>
      {compact ? (
        <>
          <div
            className={`tray-scrim${drawerOpen ? " is-open" : ""}`}
            aria-hidden="true"
            onClick={closeDrawer}
          />
          <aside
            ref={drawerRef}
            id={drawerId}
            className={`shell-tray settings-tray is-drawer${drawerOpen ? " is-open" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={sitesCopy.settings}
            inert={!drawerOpen}
            onKeyDown={onDrawerKey}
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
        className="shell-sheet sites-sheet"
        onFocus={() => {
          focusWithin.current = true;
        }}
        onBlur={() => {
          focusWithin.current = false;
        }}
      >
        <header className="sheet-head">
          {compact ? (
            <button
              ref={triggerRef}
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
              <li>{organisation}</li>
              <li aria-current="page">{t("web.fullExport.title")}</li>
            </ol>
          </nav>
        </header>
        <div className="sites-body fx-body">
          <div className="sites-title">
            <h1 ref={title} className="hum-type-title-page" tabIndex={-1}>
              {back ? back.title : t("web.fullExport.title")}
            </h1>
            <p className="hum-type-body">
              {back ? back.lede : t("web.fullExport.lede", { organisation })}
            </p>
          </div>
          {body}
        </div>
      </main>
    </>
  );
}

function ExportPanel({
  view,
  exports,
  online,
}: {
  view: PanelView;
  exports: FullExports;
  online: boolean;
}) {
  const { begin, start } = exports;
  const starting = isStarting(start);
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const { progress, deadline } = view;
  const press = async () => {
    if (await begin()) title.current?.focus();
  };
  const action = ({ label, href }: PanelAction, index: number): ReactNode => {
    const look = index === 0 ? "hum-btn--primary" : "hum-btn--secondary";
    if (href !== null && online)
      return (
        <a key={label} className={`hum-btn ${look}`} href={href} download>
          <Icon id="download" size={16} />
          {label}
        </a>
      );
    return (
      <button
        key={label}
        type="button"
        className={`hum-btn ${look}`}
        disabled={!online || starting}
        aria-busy={href === null && starting}
        onClick={href === null ? () => void press() : undefined}
      >
        {href === null && starting ? (
          <>
            <span className="hum-spinner" aria-hidden="true" />
            {t("web.fullExport.starting")}
          </>
        ) : (
          label
        )}
      </button>
    );
  };
  return (
    <section
      className={`form-panel fx-panel is-${view.tone}`}
      aria-labelledby={titleId}
    >
      <h2 ref={title} id={titleId} className="fx-title" tabIndex={-1}>
        <Icon id={view.icon} size={20} />
        {view.title}
      </h2>
      <p className="fx-text">{view.body}</p>
      {progress ? (
        <div className="fx-progress">
          <progress
            aria-label={t("web.fullExport.building.progress")}
            max={100}
            value={progress.percent}
          />
          <p>{progress.line}</p>
          <p className="fx-started">{progress.started}</p>
        </div>
      ) : null}
      {deadline ? (
        <p className="fx-deadline">
          <Icon id="calendar" size={16} />
          <span>
            <strong>{deadline.by}</strong> {deadline.after}
          </span>
        </p>
      ) : null}
      {start === "failed" && online ? (
        <p className="hum-field-error" role="alert">
          {t("web.fullExport.startFailed")}
        </p>
      ) : null}
      {view.actions.length > 0 ? (
        <div className="fx-actions">{view.actions.map(action)}</div>
      ) : null}
      {/* A change of state or of kind, and not every number. */}
      <p className="sr-only" role="status">
        {[view.title, progress?.group].filter(Boolean).join(". ")}
      </p>
    </section>
  );
}

/** The panels with still shapes in them, once the wait is long enough to see. */
function Loading() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), 300);
    return () => clearTimeout(timer);
  }, []);
  if (!shown) return null;
  return (
    <div
      className="settings-page"
      role="status"
      aria-label={t("web.fullExport.loading")}
    >
      <div className="form-panel fx-panel" aria-hidden="true">
        <span className="hum-skeleton fx-bar is-title" />
        <span className="hum-skeleton fx-bar" />
        <span className="hum-skeleton fx-bar is-button" />
      </div>
      <section className="form-panel" aria-hidden="true">
        <h2>{t("web.fullExport.contents.title")}</h2>
        <div className="fx-rows">
          {contentsRows(null).map((row) => (
            <div key={row.group} className="fx-row">
              <span className="fx-who">{row.label}</span>
              <span className="hum-skeleton fx-bar is-count" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
