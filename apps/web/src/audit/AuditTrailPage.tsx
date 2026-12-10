import {
  auditEntryTitle,
  auditKindName,
  auditSourceName,
  currentSite,
  type Session,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { assetTypesCopy } from "../asset-types-copy.ts";
import {
  type AuditApi,
  type AuditEntryView,
  auditKinds,
  auditSources,
} from "../audit-api.ts";
import { auditCopy as words } from "../audit-copy.ts";
import {
  activeFilterCount,
  auditZoneLabel,
  clockText,
  countText,
  dateRanges,
  dayGroups,
  emptyState,
  exportStrip,
  filterSummary,
  footer,
  isPerson,
  mayOpenTrail,
  NO_FILTERS,
  type RecordRef,
  recordChoices,
  recordCodeClass,
  recordIcon,
  roleText,
  searchTerm,
  shownTime,
  showsEmails,
  toggleSource,
} from "../audit-model.ts";
import type { KeyValueStore } from "../device.ts";
import { peopleCopy } from "../people-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { EmptyView } from "../shell/States.tsx";
import type { IconId, Layout } from "../shell-model.ts";
import { sitesCopy } from "../sites-copy.ts";
import {
  InlineChange,
  Marks,
  SourceGlyph,
  StackedChange,
} from "./AuditEntry.tsx";
import { EntryRail } from "./EntryRail.tsx";
import { ExportDialog } from "./ExportDialog.tsx";
import type { AuditExports } from "./useAuditExport.ts";
import { useAuditTrail } from "./useAuditTrail.ts";

const SKELETON_AFTER_MS = 300;

// Below 768px the ledger is a list of entries, never a table (B6-03).
const phoneQuery = "(max-width: 767px)";

function subscribePhone(onChange: () => void) {
  const media = window.matchMedia(phoneQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function usePhoneList(): boolean {
  return useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(phoneQuery).matches,
  );
}

function useDelayed(on: boolean, ms: number): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!on) {
      setShown(false);
      return;
    }
    const timer = setTimeout(() => setShown(true), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return shown;
}

export interface ManageNav {
  onSites?: () => void;
  onPeople?: () => void;
  onAssetTypes?: () => void;
}

function ManageTray({
  nav,
  organisation,
  onClose,
}: {
  nav: ManageNav;
  organisation: string;
  onClose?: () => void;
}) {
  const item = (label: string, icon: IconId, run?: () => void) =>
    run ? (
      <button type="button" className="settings-item" onClick={run}>
        <Icon id={icon} size={iconSize.small} />
        {label}
      </button>
    ) : null;
  return (
    <>
      <div className="settings-head">
        <h2 className="hum-type-title-section">{words.manage}</h2>
        {onClose ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary tray-close"
            aria-label={words.closeManageTray}
            onClick={onClose}
          >
            <Icon id="close" size={iconSize.small} />
          </button>
        ) : null}
      </div>
      <nav className="settings-nav" aria-label={words.manageNav}>
        <p className="settings-group">{organisation}</p>
        {item(sitesCopy.sites, "building", nav.onSites)}
        {item(peopleCopy.peopleAndRoles, "person", nav.onPeople)}
        {item(assetTypesCopy.assetTypes, "cube", nav.onAssetTypes)}
        <span className="settings-item is-current" aria-current="page">
          <Icon id="history" size={iconSize.small} />
          {words.auditTrail}
        </span>
      </nav>
    </>
  );
}

/** A filter chip and its popover; an active chip shows the selection ring and `×`. */
export function ChipMenu({
  label,
  active,
  onClear,
  children,
}: {
  label: string;
  active: boolean;
  onClear: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    ref.current
      ?.querySelector<HTMLElement>("[role=menu] button, [role=menu] input")
      ?.focus();
    const onPointer = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !ref.current?.contains(e.target))
        setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  return (
    <div ref={ref} className={`audit-chip-wrap${active ? " is-active" : ""}`}>
      <button
        ref={buttonRef}
        type="button"
        className="audit-chip"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((was) => !was)}
      >
        <span className="audit-chip-text">{label}</span>
        <span className="audit-chip-caret">
          <Icon id="chevron-down" size={iconSize.compact} />
        </span>
      </button>
      {active ? (
        <button
          type="button"
          className="audit-chip-clear"
          aria-label={words.clear(label)}
          onClick={onClear}
        >
          <Icon id="close" size={12} />
        </button>
      ) : null}
      {open ? (
        <div id={id} className="audit-menu" role="menu">
          {children(close)}
        </div>
      ) : null}
    </div>
  );
}

export function MenuOption({
  label,
  checked,
  onPick,
  icon,
  count,
}: {
  label: string;
  checked: boolean;
  onPick: () => void;
  icon?: ReactNode;
  /** The server's count with every other filter applied, when it sent one. */
  count?: number;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      className="audit-menu-row"
      onClick={onPick}
    >
      <span className="audit-menu-check" aria-hidden="true">
        {checked ? <Icon id="check" size={14} /> : null}
      </span>
      {icon}
      <span className="audit-menu-label">{label}</span>
      {count === undefined ? null : (
        <span className="audit-menu-count">
          {count.toLocaleString("en-US")}
        </span>
      )}
    </button>
  );
}

function WhoCell({ entry }: { entry: AuditEntryView }) {
  if (!isPerson(entry))
    return (
      <span className="audit-who">
        <SourceGlyph source={entry.source} />
        <span>{auditSourceName(entry.source)}</span>
        {entry.source === "Hum" ? null : (
          <span className="audit-muted"> · {entry.actorName}</span>
        )}
      </span>
    );
  const role = roleText(entry);
  return (
    <span className="audit-who">
      <span className="audit-who-name">{entry.actorName}</span>
      {role ? <span className="audit-muted">· {role}</span> : null}
    </span>
  );
}

function SkeletonRows({ count, wide }: { count: number; wide: boolean }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed skeleton rows
        <tr key={i} className="audit-row is-skeleton">
          <td>
            <span className="hum-skeleton" style={{ width: 36 }} />
          </td>
          <td>
            <span className="hum-skeleton" style={{ width: 110 }} />
          </td>
          <td>
            <span className="hum-skeleton" style={{ width: 150 }} />
          </td>
          <td>
            <span className="hum-skeleton" style={{ width: 120 }} />
          </td>
          {wide ? (
            <td>
              <span className="hum-skeleton" style={{ width: 140 }} />
            </td>
          ) : null}
        </tr>
      ))}
    </>
  );
}

function PhoneSkeleton({ count }: { count: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="audit-phone-entry is-skeleton">
          <span className="hum-skeleton" style={{ width: 150 }} />
          <span className="hum-skeleton" style={{ width: 110 }} />
        </li>
      ))}
    </>
  );
}

export interface AuditTrailPageProps {
  session: Session;
  organisation: string;
  /** The shell's scope for this person, site and role (`trailScope`). */
  scope: string;
  api: AuditApi;
  /** The shell's export, kept while the person is elsewhere in Hum. */
  exports: AuditExports;
  store: KeyValueStore;
  online: boolean;
  layout: Layout;
  filterRef: RefObject<HTMLInputElement | null>;
  nav: ManageNav;
  /** Set when a record's `Open in audit trail` opened the page. */
  initialRecord?: RecordRef | null;
  onSignedOut: () => void;
  onRefused: () => void;
  /** How to open an entry's record from here, or undefined when it can't be. */
  openRecord: (entry: AuditEntryView) => (() => void) | undefined;
}

/** `Manage › Audit trail` (56-01): every change at the site, newest first. */
export function AuditTrailPage({
  session,
  organisation,
  scope,
  api,
  exports,
  store,
  online,
  layout,
  filterRef,
  nav,
  initialRecord,
  onSignedOut,
  onRefused,
  openRecord,
}: AuditTrailPageProps) {
  const site = currentSite(session);
  const compact = layout === "compact";
  const trail = useAuditTrail({
    api,
    store,
    scope,
    siteId: site.id,
    timeZone: site.time_zone,
    online,
    initial: initialRecord ? { record: initialRecord } : undefined,
    onSignedOut,
    onRefused,
  });
  const { filters, setFilters, state, applied } = trail;
  const timeZone = state.timeZone ?? site.time_zone;
  const mayExport = mayOpenTrail(session);
  const admin = showsEmails(session);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement | null>(null);
  const phoneBodyRef = useRef<HTMLOListElement | null>(null);
  const focusFrom = useRef<number | null>(null);
  const phone = usePhoneList();
  const now = new Date();

  const selected = state.entries.find((e) => e.id === selectedId) ?? null;
  const personName = (id: string) =>
    state.people.find((p) => p.id === id)?.name ?? null;
  const showSkeleton = useDelayed(
    state.status === "loading",
    SKELETON_AFTER_MS,
  );
  const asOf =
    !online && state.loadedAt ? clockText(state.loadedAt, timeZone) : null;
  const foot = footer(state, applied, online);
  const strip = exportStrip(exports.job, timeZone, online, exports.downloaded);
  const preparing = exports.job?.state === "preparing";
  const groups = dayGroups(state.entries, timeZone, now);
  const wideTable = !compact;

  // After `Load older entries`, focus goes to the first new row.
  useEffect(() => {
    const from = focusFrom.current;
    if (from === null || state.more === "loading") return;
    focusFrom.current = null;
    (bodyRef.current ?? phoneBodyRef.current)
      ?.querySelector<HTMLElement>(`[data-index="${from}"] .audit-row-select`)
      ?.focus();
  }, [state.more]);

  const toggle = (id: string) =>
    setSelectedId((was) => (was === id ? null : id));
  // The one primary: Export CSV, unless the export strip's own button is.
  const stripPrimary =
    strip.kind === "ready" || (strip.kind === "failed" && online);

  const set = (patch: Partial<typeof filters>) => {
    setSelectedId(null);
    setFilters((was) => ({ ...was, ...patch }));
  };

  const tray = (
    <ManageTray
      nav={nav}
      organisation={organisation}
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

  const empty = emptyState(applied, site.name, personName);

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
            aria-label={words.manage}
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
        <aside className="shell-tray settings-tray" aria-label={words.manage}>
          {tray}
        </aside>
      )}
      <main className="shell-sheet audit-sheet">
        <header className="sheet-head">
          {compact ? (
            <button
              ref={triggerRef}
              type="button"
              className="hum-btn hum-btn--secondary sites-tray-button"
              aria-label={words.openManageTray}
              aria-expanded={drawerOpen}
              aria-controls={drawerId}
              onClick={() => setDrawerOpen(true)}
            >
              <Icon id="sidebar" size={iconSize.small} />
            </button>
          ) : null}
          <nav aria-label={words.breadcrumb}>
            <ol className="sheet-crumbs is-chevron">
              <li>{words.manage}</li>
              <li aria-current="page">{words.auditTrail}</li>
            </ol>
          </nav>
          {!mayExport ? null : preparing ? (
            <span className="audit-preparing" role="status">
              <span className="audit-ring" aria-hidden="true" />
              {words.preparingChip}
            </span>
          ) : online && state.status === "loaded" && state.total > 0 ? (
            <button
              type="button"
              className={`hum-btn${stripPrimary ? " hum-btn--secondary" : ""} audit-export-button`}
              onClick={() => {
                exports.clearRun();
                setExporting(true);
              }}
            >
              <Icon id="download" size={iconSize.small} />
              {words.exportCsv}
            </button>
          ) : null}
        </header>
        <div className="audit-body">
          <div className="audit-title">
            <h1 className="hum-type-title-page">{words.auditTrail}</h1>
            {state.status === "loaded" ? (
              <span className="audit-count">
                {countText(state, applied, asOf)}
              </span>
            ) : null}
          </div>
          <p className="audit-subtitle">{words.subtitle(site.name)}</p>
          {mayExport && strip.kind !== "none" ? (
            <div
              className={`audit-strip is-${strip.kind}`}
              role={strip.kind === "failed" ? "alert" : "status"}
            >
              {strip.kind === "preparing" ? (
                <span className="audit-ring" aria-hidden="true" />
              ) : (
                <Icon
                  id={
                    strip.kind === "ready"
                      ? "check-circle"
                      : strip.kind === "failed"
                        ? "alert"
                        : "clock"
                  }
                  size={16}
                />
              )}
              <div>
                <p className="audit-strip-title">{strip.title}</p>
                <p className="audit-strip-body">{strip.body}</p>
              </div>
              {strip.kind === "ready" ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--primary"
                  disabled={strip.offline}
                  onClick={() => void exports.download()}
                >
                  {strip.button}
                </button>
              ) : strip.kind === "failed" || strip.kind === "expired" ? (
                online ? (
                  <button
                    type="button"
                    className={`hum-btn ${strip.kind === "failed" ? "hum-btn--primary" : "hum-btn--secondary"}`}
                    onClick={() => void exports.retry(trail.filter)}
                  >
                    {strip.button}
                  </button>
                ) : null
              ) : null}
            </div>
          ) : null}
          {asOf ? (
            <div className="audit-offline" role="status">
              <Icon id="wifi-off" size={16} />
              <div>
                <p className="audit-strip-title">{words.offlineTitle}</p>
                <p className="audit-strip-body">{words.offlineBody(asOf)}</p>
              </div>
            </div>
          ) : null}
          <fieldset className="audit-filters">
            <legend className="sr-only">{words.filters}</legend>
            <label className="audit-search">
              <Icon id="search" size={14} />
              <span className="sr-only">{words.search}</span>
              <input
                ref={filterRef}
                type="search"
                placeholder={words.search}
                value={filters.query}
                onChange={(e) => set({ query: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && filters.query !== "") {
                    e.preventDefault();
                    set({ query: "" });
                  }
                }}
              />
              {filters.query === "" ? (
                <kbd className="audit-key">{words.searchKey}</kbd>
              ) : (
                <button
                  type="button"
                  className="audit-search-clear"
                  aria-label={words.clearSearch}
                  onClick={() => set({ query: "" })}
                >
                  <Icon id="close" size={12} />
                </button>
              )}
            </label>
            <ChipMenu
              label={
                filters.date === "any"
                  ? words.date
                  : `${words.date}: ${words.dates[filters.date]}`
              }
              active={filters.date !== "any"}
              onClear={() => set({ date: "any" })}
            >
              {(close) =>
                dateRanges.map((range) => (
                  <MenuOption
                    key={range}
                    label={words.dates[range]}
                    checked={filters.date === range}
                    onPick={() => {
                      set({ date: range });
                      close();
                    }}
                  />
                ))
              }
            </ChipMenu>
            <ChipMenu
              label={
                filters.actor
                  ? `${words.person}: ${personName(filters.actor) ?? words.person}`
                  : words.person
              }
              active={filters.actor !== null}
              onClear={() => set({ actor: null })}
            >
              {(close) => (
                <>
                  <MenuOption
                    label={words.anyone}
                    checked={filters.actor === null}
                    onPick={() => {
                      set({ actor: null });
                      close();
                    }}
                  />
                  {state.people.map((p) => (
                    <MenuOption
                      key={p.id}
                      label={p.name}
                      checked={filters.actor === p.id}
                      onPick={() => {
                        set({ actor: p.id });
                        close();
                      }}
                    />
                  ))}
                </>
              )}
            </ChipMenu>
            <ChipMenu
              label={
                filters.record
                  ? `${words.record}: ${filters.record.label}`
                  : words.record
              }
              active={filters.record !== null}
              onClear={() => set({ record: null })}
            >
              {(close) => (
                <>
                  <MenuOption
                    label={words.anyRecord}
                    checked={filters.record === null}
                    onPick={() => {
                      set({ record: null });
                      close();
                    }}
                  />
                  {[
                    ...(filters.record ? [filters.record] : []),
                    ...recordChoices(state.entries).filter(
                      (r) => r.id !== filters.record?.id,
                    ),
                  ].map((r) => (
                    <MenuOption
                      key={r.id}
                      label={r.label}
                      checked={filters.record?.id === r.id}
                      onPick={() => {
                        set({ record: r });
                        close();
                      }}
                    />
                  ))}
                </>
              )}
            </ChipMenu>
            <ChipMenu
              label={
                filters.kind
                  ? `${words.change}: ${auditKindName(filters.kind)}`
                  : words.change
              }
              active={filters.kind !== null}
              onClear={() => set({ kind: null })}
            >
              {(close) => (
                <>
                  <MenuOption
                    label={words.anyChange}
                    checked={filters.kind === null}
                    onPick={() => {
                      set({ kind: null });
                      close();
                    }}
                  />
                  {auditKinds.map((kind) => (
                    <MenuOption
                      key={kind}
                      label={auditKindName(kind)}
                      count={state.activityCounts[kind]}
                      checked={filters.kind === kind}
                      onPick={() => {
                        set({ kind });
                        close();
                      }}
                    />
                  ))}
                </>
              )}
            </ChipMenu>
            <ChipMenu
              label={words.sourceChip(filters.sources.map(auditSourceName))}
              active={filters.sources.length > 0}
              onClear={() => set({ sources: [] })}
            >
              {() => (
                <>
                  <MenuOption
                    label={words.allSources}
                    checked={filters.sources.length === 0}
                    onPick={() => set({ sources: [] })}
                  />
                  <hr className="audit-menu-rule" />
                  {auditSources.map((source) => (
                    <button
                      key={source}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={filters.sources.includes(source)}
                      className="audit-menu-row"
                      onClick={() =>
                        set({ sources: toggleSource(filters.sources, source) })
                      }
                    >
                      <span className="audit-menu-box" aria-hidden="true">
                        {filters.sources.includes(source) ? (
                          <Icon id="check" size={12} />
                        ) : null}
                      </span>
                      <SourceGlyph source={source} />
                      <span className="audit-menu-label">
                        {auditSourceName(source)}
                      </span>
                      {state.activityCounts[source] === undefined ? null : (
                        <span className="audit-menu-count">
                          {state.activityCounts[source].toLocaleString("en-US")}
                        </span>
                      )}
                    </button>
                  ))}
                </>
              )}
            </ChipMenu>
            {activeFilterCount(filters) > 0 || filters.query !== "" ? (
              <button
                type="button"
                className="audit-link"
                onClick={() => set({ ...NO_FILTERS })}
              >
                {words.clearFilters}
              </button>
            ) : null}
          </fieldset>

          {state.status === "failed" ? (
            <div className="audit-state" role="alert">
              <p className="audit-state-title">
                {online ? words.failedLoadTitle : words.offlineTitle}
              </p>
              <p className="audit-state-body">
                {online ? words.failedLoadBody : words.offlineNothing}
              </p>
              {online ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={trail.reload}
                >
                  {words.tryAgain}
                </button>
              ) : null}
            </div>
          ) : state.status === "loaded" && state.entries.length === 0 ? (
            empty.kind === "search" ? (
              // A search with no match is text only (DESIGN.md Empty inside a search).
              <div className="audit-state">
                <p className="audit-state-title">{empty.title}</p>
                <p className="audit-state-body">{empty.body}</p>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() => set({ query: "" })}
                >
                  {words.clearSearch}
                </button>
              </div>
            ) : (
              // The whole ledger is empty: the Plate scene in light (#659).
              <EmptyView
                art="plate"
                className="audit-state"
                title={empty.title}
                body={empty.body}
                actions={
                  empty.kind === "new" ? undefined : (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={() => set({ ...NO_FILTERS })}
                    >
                      {words.clearFilters}
                    </button>
                  )
                }
              />
            )
          ) : phone ? (
            <section
              className="audit-phone"
              aria-label={words.ledgerLabel(site.name)}
              aria-busy={state.status === "loading" ? true : undefined}
            >
              {state.status === "loading" ? (
                showSkeleton ? (
                  <ol className="audit-phone-list">
                    <PhoneSkeleton count={6} />
                  </ol>
                ) : null
              ) : (
                groups.map((group, g) => {
                  const offset = groups
                    .slice(0, g)
                    .reduce((sum, x) => sum + x.entries.length, 0);
                  const last = g === groups.length - 1;
                  const match = searchTerm(applied.query) !== null;
                  return (
                    <section
                      key={group.key}
                      className="audit-phone-group"
                      aria-labelledby={`audit-day-${group.key}`}
                    >
                      <h2
                        id={`audit-day-${group.key}`}
                        className="audit-phone-day"
                      >
                        {group.label}
                      </h2>
                      <ol
                        ref={last ? phoneBodyRef : undefined}
                        className="audit-phone-list"
                      >
                        {group.entries.map((entry, i) => {
                          const isSelected = entry.id === selectedId;
                          return (
                            <li
                              key={entry.id}
                              data-index={offset + i}
                              className={`audit-phone-entry${isSelected ? " is-selected" : ""}`}
                            >
                              <div className="audit-phone-top">
                                <button
                                  type="button"
                                  className="audit-row-select audit-phone-title"
                                  aria-pressed={isSelected}
                                  onClick={() => toggle(entry.id)}
                                >
                                  {auditEntryTitle(entry, true)}
                                </button>
                                <time
                                  className="audit-phone-time is-mono"
                                  dateTime={shownTime(entry)}
                                >
                                  {clockText(shownTime(entry), timeZone)}
                                </time>
                              </div>
                              <WhoCell entry={entry} />
                              <span
                                className={`audit-record${match ? " is-match" : ""}`}
                              >
                                <Icon id={recordIcon(entry.table)} size={14} />
                                {entry.code ? (
                                  <span className={recordCodeClass(entry)}>
                                    {entry.code}
                                  </span>
                                ) : null}
                                <span className="audit-record-name">
                                  {entry.name}
                                </span>
                              </span>
                              <Marks entry={entry} />
                              <StackedChange entry={entry} />
                            </li>
                          );
                        })}
                        {last && state.more === "loading" ? (
                          <PhoneSkeleton count={3} />
                        ) : null}
                      </ol>
                    </section>
                  );
                })
              )}
            </section>
          ) : (
            <table
              className={`audit-ledger${wideTable ? "" : " is-narrow"}`}
              aria-label={words.ledgerLabel(site.name)}
              aria-busy={state.status === "loading" ? true : undefined}
            >
              <thead>
                <tr>
                  <th scope="col" className="audit-col-when">
                    {words.columns.when}
                  </th>
                  <th scope="col" className="audit-col-who">
                    {words.columns.who}
                  </th>
                  <th scope="col" className="audit-col-record">
                    {words.columns.record}
                  </th>
                  <th scope="col">{words.columns.change}</th>
                  {wideTable ? (
                    <th scope="col" className="audit-col-diff">
                      <span aria-hidden="true">
                        {words.columns.beforeAfter}
                      </span>
                      <span className="sr-only">
                        {words.columns.beforeAfterSpoken}
                      </span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              {state.status === "loading" ? (
                <tbody>
                  {showSkeleton ? (
                    <SkeletonRows count={6} wide={wideTable} />
                  ) : null}
                </tbody>
              ) : (
                groups.map((group, g) => {
                  const offset = groups
                    .slice(0, g)
                    .reduce((sum, x) => sum + x.entries.length, 0);
                  const last = g === groups.length - 1;
                  return (
                    <tbody key={group.key} ref={last ? bodyRef : undefined}>
                      <tr className="audit-day">
                        <th scope="rowgroup" colSpan={wideTable ? 5 : 4}>
                          {group.label}
                        </th>
                      </tr>
                      {group.entries.map((entry, i) => {
                        const isSelected = entry.id === selectedId;
                        const match = searchTerm(applied.query) !== null;
                        return (
                          <tr
                            key={entry.id}
                            data-index={offset + i}
                            className={`audit-row${isSelected ? " is-selected" : ""}`}
                            onClick={() =>
                              setSelectedId(isSelected ? null : entry.id)
                            }
                          >
                            <td className="audit-when is-mono">
                              {clockText(shownTime(entry), timeZone)}
                            </td>
                            <td>
                              <WhoCell entry={entry} />
                            </td>
                            <td>
                              <span
                                className={`audit-record${match ? " is-match" : ""}`}
                              >
                                <Icon id={recordIcon(entry.table)} size={14} />
                                {entry.code ? (
                                  <span className={recordCodeClass(entry)}>
                                    {entry.code}
                                  </span>
                                ) : null}
                                <span className="audit-record-name">
                                  {entry.name}
                                </span>
                              </span>
                            </td>
                            <td>
                              <div className="audit-change-cell">
                                <button
                                  type="button"
                                  className="audit-row-select"
                                  aria-pressed={isSelected}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedId(isSelected ? null : entry.id);
                                  }}
                                >
                                  {auditEntryTitle(entry, true)}
                                </button>
                                <Marks entry={entry} />
                              </div>
                            </td>
                            {wideTable ? (
                              <td>
                                <InlineChange entry={entry} />
                              </td>
                            ) : null}
                          </tr>
                        );
                      })}
                      {last && state.more === "loading" ? (
                        <SkeletonRows count={3} wide={wideTable} />
                      ) : null}
                    </tbody>
                  );
                })
              )}
            </table>
          )}

          {foot.kind === "none" ? null : (
            <div className="audit-foot">
              {foot.kind === "more" ? (
                <>
                  <span className="audit-foot-count">{foot.text}</span>
                  {state.more === "failed" ? (
                    <span className="audit-foot-failed" role="alert">
                      {words.olderFailed}
                      <button
                        type="button"
                        className="audit-link"
                        onClick={() => {
                          focusFrom.current = state.entries.length;
                          trail.loadMore();
                        }}
                      >
                        {words.tryAgain}
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      aria-busy={state.more === "loading" ? true : undefined}
                      disabled={state.more === "loading"}
                      onClick={() => {
                        focusFrom.current = state.entries.length;
                        trail.loadMore();
                      }}
                    >
                      {state.more === "loading"
                        ? words.loading
                        : words.loadOlder}
                    </button>
                  )}
                </>
              ) : foot.kind === "offline" ? (
                <span className="audit-foot-count">{foot.text}</span>
              ) : (
                <>
                  <span className="audit-foot-count">{foot.text}</span>
                  {foot.further ? (
                    <button
                      type="button"
                      className="audit-link"
                      onClick={() => set({ date: "any" })}
                    >
                      {words.lookFurther}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          )}
          {state.entries.length > 0 ? (
            <p className="audit-zone-note">
              {words.zoneNote(site.name, auditZoneLabel(timeZone))}
            </p>
          ) : null}
        </div>
      </main>
      {selected ? (
        <EntryRail
          key={selected.id}
          entry={selected}
          siteName={site.name}
          timeZone={timeZone}
          showEmail={admin}
          overlay={compact}
          onOpen={openRecord(selected)}
          onClose={() => setSelectedId(null)}
        />
      ) : null}
      {mayExport ? (
        <ExportDialog
          open={exporting}
          siteName={site.name}
          timeZone={timeZone}
          filters={filterSummary(applied, personName)}
          count={state.total}
          admin={admin}
          run={exports.run}
          onExport={() =>
            void exports.start(trail.filter).then((ok) => {
              if (ok) setExporting(false);
            })
          }
          onClose={() => setExporting(false)}
        />
      ) : null}
    </>
  );
}
