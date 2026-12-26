import { t } from "@hum/i18n/web";
import {
  currencyLabel,
  currentSite,
  notificationSettingsCopy,
  pmCapabilities,
  type Session,
  type SiteDetails,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { aiCopy } from "../ai-copy.ts";
import { assetTypesCopy } from "../asset-types-copy.ts";
import { ActivityPanel } from "../audit/RecordActivity.tsx";
import { auditCopy } from "../audit-copy.ts";
import { closeOutSettingsCopy } from "../close-out-settings-copy.ts";
import { holdReasonsCopy } from "../hold-reasons-copy.ts";
import { ImportTrayRow } from "../import/ImportTray.tsx";
import { MailServiceTrayRow } from "../mail-service/MailServiceTray.tsx";
import { AgentsTrayRow } from "../people/AgentsTray.tsx";
import { peopleCopy } from "../people-copy.ts";
import { SiteTolerance } from "../pms/SiteTolerance.tsx";
import { priorityCopy } from "../priority-copy.ts";
import { requestLinksCopy } from "../request-links-copy.ts";
import { scheduleCopy } from "../schedule-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { ProfileContext } from "../shell/Profile.tsx";
import { LoadFailed } from "../shell/States.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { type SiteChoices, timeZoneLabel } from "../site-fields.ts";
import type { SitesApi } from "../sites-api.ts";
import { sitesCopy } from "../sites-copy.ts";
import {
  type SiteFormMode,
  type SitesList,
  shownRole,
  showsNewSite,
  siteSubtitle,
  siteTag,
} from "../sites-model.ts";
import { SiteBacklogLimits } from "./SiteBacklogLimits.tsx";
import { SiteForm, type SiteFormOutcome } from "./SiteForm.tsx";

const skeletonRows = [0, 1, 2, 3, 4];

export interface SitesPageProps {
  session: Session;
  organisation: string;
  online: boolean;
  api: SitesApi;
  choices: () => SiteChoices;
  locale: string;
  defaults: { timeZone: string; currency: string };
  layout: Layout;
  notify: (message: string) => void;
  onSitesChanged: () => void;
  onAssetTypes: () => void;
  /** Opens Settings › People & roles; absent when the person may not. */
  onPeople?: () => void;
  /** Opens Manage › Audit trail; absent when the person may not. */
  onAudit?: () => void;
  /** Opens Settings › AI for the open site; absent when the person may not. */
  onAi?: () => void;
  onPurchasing?: () => void;
  /** Opens Settings › Approval rules (#1476); absent when the person may not. */
  onApprovalRules?: () => void;
  /** Opens Settings › Automation rules (#1494); absent when the person may not. */
  onAutomationRules?: () => void;
  /** Opens Settings › Priority for the open site; absent when the person may not. */
  onPriority?: () => void;
  /** Opens Settings › Hold reasons (#158 / #151); absent when the person may not. */
  onHoldReasons?: () => void;
  /** Opens Settings › Close-out (#162); absent when the person may not. */
  onCloseOut?: () => void;
  /** Opens Settings › Request links for the open site; absent when the person may not. */
  onRequestLinks?: () => void;
  /** Opens Settings › Crews & shifts for the open site; absent when the person may not. */
  onCrews?: () => void;
  onLabour?: () => void;
  onNotificationDefaults?: () => void;
  /** Opens Settings › Full export; absent when the person may not. */
  onFullExport?: () => void;
}

/** Optional links are absent when the current site or role does not allow them. */
export type SettingsLinks = Omit<
  Parameters<typeof SettingsTray>[0],
  "current" | "organisation" | "siteName" | "count" | "notify" | "onClose"
>;

/** The Settings sections: the organisation's, the open site's, then yours. */
export function SettingsTray({
  current,
  organisation,
  siteName,
  count,
  onSites,
  onAssetTypes,
  onPeople,
  onAudit,
  onAi,
  onPurchasing,
  onApprovalRules,
  onAutomationRules,
  onPriority,
  onHoldReasons,
  onCloseOut,
  onRequestLinks,
  onCrews,
  onLabour,
  onNotificationDefaults,
  onFullExport,
  onClose,
}: {
  current:
    | "sites"
    | "asset-types"
    | "labour"
    | "audit"
    | "purchase-approval-settings"
    | "approval-rules"
    | "automation-rules"
    | "ai"
    | "priority"
    | "hold-reasons"
    | "close-out"
    | "request-links"
    | "crews"
    | "mail-service"
    | "import"
    | "full-export";
  organisation: string;
  siteName: string;
  count: number | null;
  notify?: (message: string) => void;
  onSites?: () => void;
  onAssetTypes: () => void;
  onPeople?: () => void;
  onAudit?: () => void;
  onAi?: () => void;
  onPurchasing?: () => void;
  /** Opens Settings › Approval rules (#1476); absent when the person may not. */
  onApprovalRules?: () => void;
  /** Opens Settings › Automation rules (#1494); absent when the person may not. */
  onAutomationRules?: () => void;
  onPriority?: () => void;
  onHoldReasons?: () => void;
  /** Opens Settings › Close-out (#162); absent when the person may not. */
  onCloseOut?: () => void;
  /** Opens Settings › Request links (#167); absent when the person may not. */
  onRequestLinks?: () => void;
  /** Opens Settings › Crews & shifts (#157); absent when the person may not. */
  onCrews?: () => void;
  onLabour?: () => void;
  onNotificationDefaults?: () => void;
  /** Opens Settings › Full export (#1466); absent when the person may not. */
  onFullExport?: () => void;
  onClose?: () => void;
}) {
  const openProfile = useContext(ProfileContext);
  const [query, setQuery] = useState("");
  const navigation = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = navigation.current;
    if (!nav) return;
    const term = query.trim().toLocaleLowerCase();
    for (const item of nav.querySelectorAll<HTMLElement>(".settings-item")) {
      item.hidden =
        !!term &&
        !`${item.textContent} ${item.dataset.find ?? ""}`
          .toLocaleLowerCase()
          .includes(term);
    }
  });
  const typeahead = useRef({ text: "", at: 0 });
  const item = (
    page:
      | "sites"
      | "asset-types"
      | "labour"
      | "audit"
      | "purchase-approval-settings"
      | "approval-rules"
      | "automation-rules"
      | "ai"
      | "priority"
      | "hold-reasons"
      | "close-out"
      | "request-links"
      | "crews"
      | "full-export",
    onOpen: (() => void) | undefined,
    content: ReactNode,
    /** More words Find settings answers to; the row itself stays one line. */
    find?: string,
  ) =>
    current === page ? (
      <span
        className="settings-item is-current"
        aria-current="page"
        data-find={find}
      >
        {content}
      </span>
    ) : (
      <button
        type="button"
        className="settings-item"
        data-find={find}
        onClick={onOpen}
      >
        {content}
      </button>
    );
  return (
    <>
      <div className="settings-head">
        <h2 className="hum-type-title-section">{sitesCopy.settings}</h2>
        {onClose ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary tray-close"
            aria-label={sitesCopy.closeSettingsTray}
            onClick={onClose}
          >
            <Icon id="close" size={16} />
          </button>
        ) : null}
      </div>
      <label className="settings-find">
        <Icon id="search" size={16} />
        <input
          type="search"
          placeholder={t("web.settings.find")}
          aria-label={t("web.settings.find")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape" && query) {
              e.preventDefault();
              e.stopPropagation();
              setQuery("");
            }
            if (e.key === "ArrowDown" || e.key === "Enter") {
              e.preventDefault();
              navigation.current
                ?.querySelector<HTMLButtonElement>(
                  "button.settings-item:not([hidden]):enabled",
                )
                ?.focus();
            }
          }}
        />
      </label>
      <nav
        ref={navigation}
        data-filtering={!!query.trim()}
        className="settings-nav"
        aria-label={sitesCopy.settingsNav}
        onKeyDown={(event) => {
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.altKey ||
            event.nativeEvent.isComposing
          )
            return;
          const links = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>(
              "button.settings-item:not(:disabled):not([hidden])",
            ),
          );
          const index = links.indexOf(event.target as HTMLButtonElement);
          if (index < 0) return;
          let target: HTMLButtonElement | undefined;
          if (event.key === "ArrowDown")
            target = links[(index + 1) % links.length];
          else if (event.key === "ArrowUp")
            target = links[(index + links.length - 1) % links.length];
          else if (event.key === "Home") target = links[0];
          else if (event.key === "End") target = links.at(-1);
          else if (event.key.length === 1 && event.key.trim()) {
            const now = event.timeStamp;
            const text =
              (now - typeahead.current.at < 650 ? typeahead.current.text : "") +
              event.key.toLocaleLowerCase();
            typeahead.current = { text, at: now };
            target = links.find((link) =>
              link.textContent?.trim().toLocaleLowerCase().startsWith(text),
            );
          }
          if (target) {
            event.preventDefault();
            target.focus();
          }
        }}
      >
        <p role="status" className="settings-no-results">
          {t("web.settings.noResults")}
        </p>
        <p className="settings-group">{organisation}</p>
        {onSites || current === "sites"
          ? item(
              "sites",
              onSites,
              <>
                <Icon id="building" size={16} />
                {sitesCopy.sites}
                {count === null ? null : (
                  <span className="settings-count">{count}</span>
                )}
              </>,
            )
          : null}
        {onPeople ? (
          <button type="button" className="settings-item" onClick={onPeople}>
            <Icon id="person" size={iconSize.small} />
            {peopleCopy.peopleAndRoles}
          </button>
        ) : null}
        {onPeople ? <AgentsTrayRow /> : null}
        {item(
          "asset-types",
          onAssetTypes,
          <>
            <Icon id="cube" size={16} />
            {assetTypesCopy.assetTypes}
          </>,
        )}
        {onAudit || current === "audit"
          ? item(
              "audit",
              onAudit,
              <>
                <Icon id="history" size={iconSize.small} />
                {auditCopy.auditTrail}
              </>,
            )
          : null}
        {onFullExport || current === "full-export"
          ? item(
              "full-export",
              onFullExport,
              <>
                <Icon id="download" size={iconSize.small} />
                {t("web.fullExport.title")}
              </>,
            )
          : null}
        {onAi ||
        onPurchasing ||
        onApprovalRules ||
        onAutomationRules ||
        onPriority ||
        onHoldReasons ||
        onCloseOut ||
        onRequestLinks ||
        onCrews ||
        onLabour ||
        onNotificationDefaults ||
        (current !== "sites" &&
          current !== "asset-types" &&
          current !== "audit" &&
          current !== "full-export") ? (
          <p className="settings-group site-name">{siteName}</p>
        ) : null}
        {onLabour || current === "labour"
          ? item(
              "labour",
              onLabour,
              <>
                <Icon id="clock" size={iconSize.small} />
                {t("web.labour.title")}
              </>,
            )
          : null}
        {onPriority || current === "priority"
          ? item(
              "priority",
              onPriority,
              <>
                <Icon id="bars" size={iconSize.small} />
                {priorityCopy.priority}
              </>,
              priorityCopy.trayHelp,
            )
          : null}
        {onHoldReasons || current === "hold-reasons"
          ? item(
              "hold-reasons",
              onHoldReasons,
              <>
                <Icon id="hold" size={iconSize.small} />
                {holdReasonsCopy.navLabel}
              </>,
              holdReasonsCopy.navHelper,
            )
          : null}
        {onCloseOut || current === "close-out"
          ? item(
              "close-out",
              onCloseOut,
              <>
                <Icon id="check-circle" size={iconSize.small} />
                {closeOutSettingsCopy.navLabel}
              </>,
              closeOutSettingsCopy.navHelper,
            )
          : null}
        {onApprovalRules || current === "approval-rules"
          ? item(
              "approval-rules",
              onApprovalRules,
              <>
                <Icon id="approval" size={iconSize.small} />
                {t("web.approvalRules.title")}
              </>,
            )
          : null}
        {onAutomationRules || current === "automation-rules"
          ? item(
              "automation-rules",
              onAutomationRules,
              <>
                <Icon id="source-automation" size={iconSize.small} />
                {t("web.automationRules.title")}
              </>,
            )
          : null}
        {onRequestLinks || current === "request-links"
          ? item(
              "request-links",
              onRequestLinks,
              <>
                <Icon id="link" size={iconSize.small} />
                {requestLinksCopy.requestLinks}
              </>,
            )
          : null}
        {onNotificationDefaults ? (
          <button
            type="button"
            className="settings-item"
            onClick={onNotificationDefaults}
          >
            <Icon id="bell" size={iconSize.small} />
            {notificationSettingsCopy.title}
          </button>
        ) : null}
        {onCrews || current === "crews"
          ? item(
              "crews",
              onCrews,
              <>
                <Icon id="calendar" size={iconSize.small} />
                {scheduleCopy.crewsAndShifts}
              </>,
              scheduleCopy.trayHelp,
            )
          : null}
        {onPurchasing || current === "purchase-approval-settings"
          ? item(
              "purchase-approval-settings",
              onPurchasing,
              <>
                <Icon id="receipt" size={iconSize.small} />
                {t("web.purchase-approval.section")}
              </>,
            )
          : null}
        {onAi || current === "ai"
          ? item(
              "ai",
              onAi,
              <>
                <Icon id="power" size={iconSize.small} />
                {aiCopy.ai}
              </>,
            )
          : null}
        <ImportTrayRow current={current === "import"} />
        <MailServiceTrayRow current={current === "mail-service"} />
        {openProfile && (
          <>
            <p className="settings-group">{sitesCopy.you}</p>
            <button
              type="button"
              className="settings-item"
              onClick={openProfile}
            >
              <Icon id="person" size={iconSize.small} />
              {sitesCopy.yourProfile}
            </button>
          </>
        )}
      </nav>
      <div className="tray-foot">
        <span>{organisation}</span>
        {count === null ? null : (
          <span className="tray-foot-count">{sitesCopy.siteCount(count)}</span>
        )}
      </div>
    </>
  );
}

function SitePanel({
  site,
  focused,
  session,
  choices,
  locale,
  now,
  online,
  notify,
  onSignedOut,
  onEdit,
  onClose,
}: {
  site: SiteDetails;
  focused: boolean;
  session: Session;
  choices: () => SiteChoices;
  locale: string;
  now: Date;
  online: boolean;
  notify: (message: string) => void;
  onSignedOut: () => void;
  onEdit: () => void;
  onClose?: () => void;
}) {
  const currentId = currentSite(session).id;
  const pm = pmCapabilities(
    session.rolesAt[site.code] ?? [],
    session.guest !== undefined,
  );
  return (
    <>
      <div className="panel-head">
        <div className="panel-title-row">
          <span className="panel-code" aria-hidden={!focused}>
            {site.code}
          </span>
          {onClose ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary tray-close"
              aria-label={sitesCopy.closeDetails}
              onClick={onClose}
            >
              <Icon id="close" size={16} />
            </button>
          ) : null}
        </div>
        {focused ? (
          <h1 className="hum-type-title-page site-name">{site.name}</h1>
        ) : (
          <h2 className="panel-name site-name">{site.name}</h2>
        )}
        <p className="panel-subtitle">{siteSubtitle(site, currentId, now)}</p>
        {site.may_edit ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary panel-edit"
            onClick={onEdit}
          >
            <Icon id="pencil" size={14} />
            {sitesCopy.editSite}
          </button>
        ) : null}
      </div>
      <dl className="panel-rows">
        <div className="site-code">
          <dt>{sitesCopy.rows.shortCode}</dt>
          <dd className="is-mono">{site.code}</dd>
        </div>
        <div>
          <dt>{sitesCopy.rows.timeZone}</dt>
          <dd>{timeZoneLabel(site.time_zone, choices().timeZones)}</dd>
        </div>
        <div>
          <dt>{sitesCopy.rows.currency}</dt>
          <dd>{currencyLabel(site.currency, locale)}</dd>
        </div>
        <div>
          <dt>{sitesCopy.rows.people}</dt>
          <dd className="is-number">{site.people}</dd>
        </div>
        <div>
          <dt>{sitesCopy.rows.yourRole}</dt>
          <dd>{shownRole(site, session) ?? copy.emptyValue}</dd>
        </div>
      </dl>
      {pm.read ? (
        <div className="site-limits">
          <SiteTolerance
            key={`tolerance:${site.id}`}
            siteId={site.id}
            mayEdit={pm.editTolerance}
            online={online}
            notify={notify}
            onSignedOut={onSignedOut}
          />
          <SiteBacklogLimits
            key={`backlog:${site.id}`}
            siteId={site.id}
            mayEdit={site.may_edit}
            online={online}
            notify={notify}
            onSignedOut={onSignedOut}
          />
        </div>
      ) : null}
    </>
  );
}

function PanelSkeleton() {
  return (
    <div className="panel-skeleton" aria-hidden="true">
      <div className="panel-head">
        <span className="hum-skeleton is-tile" />
        <span className="hum-skeleton" style={{ width: 150 }} />
        <span className="hum-skeleton" style={{ width: 110 }} />
        <span className="hum-skeleton is-button" />
      </div>
      <div className="panel-rows">
        {[60, 100, 84, 40, 30].map((w) => (
          <div key={w}>
            <span className="hum-skeleton" style={{ width: 64 }} />
            <span className="hum-skeleton" style={{ width: w }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function SitesPage({
  session,
  organisation,
  online,
  api,
  choices,
  locale,
  defaults,
  layout,
  notify,
  onSitesChanged,
  onAssetTypes,
  onPeople,
  onAudit,
  onAi,
  onPurchasing,
  onApprovalRules,
  onAutomationRules,
  onPriority,
  onHoldReasons,
  onCloseOut,
  onRequestLinks,
  onCrews,
  onLabour,
  onNotificationDefaults,
  onFullExport,
}: SitesPageProps) {
  const compact = layout === "compact";
  const [list, setList] = useState<SitesList>({ kind: "loading" });
  const [picked, setPicked] = useState<string | null>(null);
  const [form, setForm] = useState<SiteFormMode | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const formReturnRef = useRef<HTMLElement | null>(null);
  const site = currentSite(session);
  const now = new Date();

  const load = useCallback(() => {
    api.list().then((result) => {
      if (result.ok) setList({ kind: "loaded", view: result.value });
      else if (
        result.error.error === "signed_out" ||
        result.error.error === "session_ended"
      )
        onSitesChanged();
      else
        setList((was) =>
          was.kind === "loaded"
            ? was
            : { kind: "failed", failure: result.error },
        );
    });
  }, [api, onSitesChanged]);

  useEffect(load, [load]);

  const view = list.kind === "loaded" ? list.view : null;
  const sites = view?.sites ?? [];
  const focused = sites.length === 1 && sites[0]?.id === site.id;
  const selectedId = focused ? site.id : (picked ?? (compact ? null : site.id));
  const selected = sites.find((s) => s.id === selectedId) ?? null;
  const mayCreate = showsNewSite(session, list);

  const openForm = (mode: SiteFormMode) => {
    formReturnRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setForm(mode);
  };
  const closeForm = useCallback(() => {
    setForm(null);
    formReturnRef.current?.focus();
  }, []);

  const onFormDone = useCallback(
    (outcome: SiteFormOutcome) => {
      const mode = form;
      closeForm();
      if (outcome.kind === "saved") {
        if (outcome.site) setPicked(outcome.site.id);
        if (outcome.site || mode?.kind === "new") {
          load();
          onSitesChanged();
        }
      } else if (outcome.kind === "refused") {
        setRefused(
          sitesCopy.refusedBody(
            mode?.kind === "edit" ? mode.site.name : site.name,
            mode?.kind === "edit"
              ? sitesCopy.refusedEdit
              : sitesCopy.refusedCreate,
          ),
        );
        load();
        onSitesChanged();
      } else {
        onSitesChanged();
      }
    },
    [form, closeForm, load, onSitesChanged, site.name],
  );

  const count = view ? sites.length : null;
  const tray = (
    <SettingsTray
      current="sites"
      organisation={organisation}
      siteName={site.name}
      count={count}
      notify={notify}
      onAssetTypes={onAssetTypes}
      onPeople={onPeople}
      onAudit={onAudit}
      onAi={onAi}
      onPurchasing={onPurchasing}
      onApprovalRules={onApprovalRules}
      onAutomationRules={onAutomationRules}
      onPriority={onPriority}
      onHoldReasons={onHoldReasons}
      onCloseOut={onCloseOut}
      onRequestLinks={onRequestLinks}
      onCrews={onCrews}
      onLabour={onLabour}
      onNotificationDefaults={onNotificationDefaults}
      onFullExport={onFullExport}
      onClose={
        compact
          ? () => {
              setDrawerOpen(false);
              triggerRef.current?.focus();
            }
          : undefined
      }
    />
  );

  const history = selected ? (
    selected.id === site.id ? (
      <ActivityPanel
        key={selected.id}
        table="site"
        recordId={selected.id}
        label={selected.name}
        rail={focused && !compact}
        trailChevron
      />
    ) : (
      <p className="panel-note">{sitesCopy.emptySite(selected.name)}</p>
    )
  ) : null;
  const panel = selected ? (
    <>
      <SitePanel
        focused={focused}
        site={selected}
        session={session}
        choices={choices}
        locale={locale}
        now={now}
        online={online}
        notify={notify}
        onSignedOut={onSitesChanged}
        onEdit={() => openForm({ kind: "edit", site: selected })}
        onClose={compact && !focused ? () => setPicked(null) : undefined}
      />
      {focused && !compact ? null : history}
    </>
  ) : list.kind === "loading" && !compact ? (
    <PanelSkeleton />
  ) : null;

  return (
    <>
      {compact ? (
        <>
          <div
            className={`tray-scrim${drawerOpen ? " is-open" : ""}`}
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            id={drawerId}
            className={`shell-tray settings-tray is-drawer${drawerOpen ? " is-open" : ""}`}
            aria-label={sitesCopy.settings}
            inert={!drawerOpen}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setDrawerOpen(false);
                triggerRef.current?.focus();
              }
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
              <li>{sitesCopy.settings}</li>
              <li aria-current="page">{sitesCopy.sites}</li>
            </ol>
          </nav>
          {mayCreate && !online ? (
            <p className="sites-new-reason" role="status">
              {sitesCopy.offlineBody}
            </p>
          ) : null}
          {mayCreate ? (
            <button
              type="button"
              className="hum-btn hum-btn--primary sites-new"
              disabled={!online}
              onClick={() => openForm({ kind: "new" })}
            >
              <Icon id="plus" size={16} />
              {sitesCopy.newSite}
            </button>
          ) : null}
        </header>
        <div className="sites-body">
          {refused ? (
            <div className="sites-banner" role="alert">
              <div>
                <p className="sites-banner-title">{sitesCopy.refusedTitle}</p>
                <p>{refused}</p>
              </div>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => setRefused(null)}
              >
                {sitesCopy.ok}
              </button>
            </div>
          ) : null}
          {focused ? (
            <section className="site-panel site-profile">{panel}</section>
          ) : (
            <div className="sites-title">
              <h1 className="hum-type-title-page">{sitesCopy.sites}</h1>
              {count === null ? null : (
                <p className="hum-type-meta sites-count">{count}</p>
              )}
            </div>
          )}
          {focused ? null : list.kind === "failed" ? (
            <LoadFailed
              className="sites-failed"
              title={
                list.failure.error === "no_connection"
                  ? sitesCopy.offlineTitle
                  : sitesCopy.serverErrorTitle
              }
              body={
                list.failure.error === "no_connection"
                  ? sitesCopy.loadNoConnection
                  : sitesCopy.serverErrorBody
              }
              offline={!online}
              onRetry={() => {
                setList({ kind: "loading" });
                load();
              }}
            />
          ) : (
            <table
              className="sites-table"
              aria-busy={list.kind === "loading"}
              aria-label={
                list.kind === "loading" ? sitesCopy.loading : undefined
              }
            >
              <thead>
                <tr>
                  <th scope="col">{sitesCopy.columns.code}</th>
                  <th scope="col">{sitesCopy.columns.name}</th>
                  <th scope="col">{sitesCopy.columns.timeZone}</th>
                  <th scope="col">{sitesCopy.columns.currency}</th>
                  <th scope="col" className="is-number">
                    {sitesCopy.columns.people}
                  </th>
                  {compact ? <td className="sites-chevron" /> : null}
                </tr>
              </thead>
              <tbody>
                {list.kind === "loading"
                  ? skeletonRows.map((i) => (
                      <tr key={i} className="is-skeleton">
                        <td>
                          <span
                            className="hum-skeleton"
                            style={{ width: "80%" }}
                          />
                        </td>
                        <td>
                          <span
                            className="hum-skeleton"
                            style={{
                              width: ["60%", "70%", "45%", "90%", "40%"][i],
                            }}
                          />
                        </td>
                        <td>
                          <span
                            className="hum-skeleton"
                            style={{ width: "75%" }}
                          />
                        </td>
                        <td>
                          <span
                            className="hum-skeleton"
                            style={{ width: "50%" }}
                          />
                        </td>
                        <td className="is-number">
                          <span
                            className="hum-skeleton"
                            style={{ width: "40%" }}
                          />
                        </td>
                        {compact ? <td className="sites-chevron" /> : null}
                      </tr>
                    ))
                  : sites.map((s) => {
                      const tag = siteTag(s, site.id, now);
                      const isSelected = s.id === selected?.id;
                      return (
                        <tr
                          key={s.id}
                          className={isSelected ? "is-selected" : undefined}
                          onClick={() => setPicked(s.id)}
                        >
                          <td className="is-mono">
                            <button
                              type="button"
                              className="sites-row-button"
                              aria-pressed={isSelected}
                              aria-label={sitesCopy.siteDetails(s.name)}
                              onClick={(e) => {
                                e.stopPropagation();
                                setPicked(s.id);
                              }}
                            >
                              {s.code}
                            </button>
                          </td>
                          <td>
                            <span className="sites-name">
                              <span className="site-name" title={s.name}>
                                {s.name}
                              </span>
                              {tag === "current" ? (
                                <span className="sites-tag">
                                  {sitesCopy.current}
                                </span>
                              ) : tag === "created_today" ? (
                                <span className="sites-tag">
                                  {sitesCopy.createdToday}
                                </span>
                              ) : null}
                            </span>
                            <span className="sites-narrow">
                              <span className="sites-zone-narrow">
                                {timeZoneLabel(
                                  s.time_zone,
                                  choices().timeZones,
                                )}
                              </span>
                              <span>{s.currency}</span>
                            </span>
                          </td>
                          <td>
                            {timeZoneLabel(s.time_zone, choices().timeZones)}
                          </td>
                          <td className="is-mono">{s.currency}</td>
                          <td className="is-mono is-number">{s.people}</td>
                          {compact ? (
                            <td className="sites-chevron" aria-hidden="true">
                              <Icon id="chevron-right" size={16} />
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
              </tbody>
            </table>
          )}
          {compact && selected && !focused ? (
            <section
              className="site-panel is-inline"
              aria-label={sitesCopy.siteDetails(selected.name)}
            >
              {panel}
            </section>
          ) : null}
        </div>
      </main>
      {compact ? null : focused ? (
        history
      ) : (
        <aside
          className="shell-rail site-panel"
          aria-label={
            selected ? sitesCopy.siteDetails(selected.name) : sitesCopy.loading
          }
        >
          {panel}
        </aside>
      )}
      {form ? (
        <SiteForm
          key={form.kind === "edit" ? form.site.id : "new"}
          mode={form}
          organisation={organisation}
          online={online}
          api={api}
          choices={choices()}
          defaults={defaults}
          onDone={onFormDone}
          onCancel={closeForm}
        />
      ) : null}
    </>
  );
}
