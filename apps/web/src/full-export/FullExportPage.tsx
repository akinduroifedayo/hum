import { t } from "@hum/i18n/web";
import type { FullExportContents } from "@hum/session";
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
import type { FullExportApi } from "../full-export-api.ts";
import {
  contentsRows,
  contentsShown,
  earlierRows,
  type PanelAction,
  type PanelView,
  panelView,
} from "../full-export-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed } from "../shell/States.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { type SettingsLinks, SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import type { FullExports } from "./useFullExport.ts";

/** Settings › Full export, for the whole company (#1466). */
export function FullExportPage({
  api,
  exports,
  organisation,
  siteName,
  timeZone,
  online,
  layout,
  nav,
}: {
  api: FullExportApi;
  exports: FullExports;
  organisation: string;
  siteName: string;
  /** The open site's, for every time on the page. */
  timeZone: string;
  online: boolean;
  layout: Layout;
  nav: SettingsLinks;
}) {
  const compact = layout === "compact";
  const { page, reload } = exports;
  const [counted, setCounted] = useState<FullExportContents | null>(null);
  const { contents, live: wanted } = contentsShown(page, counted);
  const latestId = page?.latest?.id;
  useEffect(() => {
    if (!wanted) setCounted(null);
    if (!wanted || !online) return;
    let live = true;
    void api.contents().then((result) => {
      if (live && result.ok) setCounted(result.value);
    });
    return () => {
      live = false;
    };
  }, [api, online, wanted, latestId]);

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

  const earlier = page ? earlierRows(page, timeZone) : [];
  const body = page ? (
    <div className="settings-page">
      {online ? null : (
        <SheetNote
          tone="neutral"
          icon="wifi-off"
          body={t("web.fullExport.offline")}
        />
      )}
      <ExportPanel
        view={panelView(page, { timeZone, now: new Date() })}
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
  ) : exports.failed || !online ? (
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
      <main className="shell-sheet sites-sheet">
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
            <h1 className="hum-type-title-page">{t("web.fullExport.title")}</h1>
            <p className="hum-type-body">
              {t("web.fullExport.lede", { organisation })}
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
  const { start, starting, startFailed } = exports;
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const { progress, deadline } = view;
  const press = async () => {
    if (await start()) title.current?.focus();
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
      {startFailed && online ? (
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
