import {
  auditEntryTitle,
  auditKindName,
  auditSourceName,
  creditedWords,
  currentSite,
  type Session,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import {
  createContext,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { MenuItem, MenuList, MenuSection, MenuSeparator } from "@/menu.tsx";
import { Popover, PopoverTrigger } from "@/popover.tsx";
import { placeLink, placeOfLink, STOPS } from "../activity-return-dom.ts";
import {
  type AuditApi,
  type AuditEntryView,
  auditKinds,
  auditSources,
} from "../audit-api.ts";
import { auditCopy as words } from "../audit-copy.ts";
import {
  activeFilterCount,
  auditFocusScroll,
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
  recordChoices,
  recordCodeClass,
  recordIcon,
  roleText,
  searchTerm,
  shownTime,
  showsEmails,
  type TrailFilters,
  type TrailPlace,
  toggleSource,
} from "../audit-model.ts";
import type { KeyValueStore } from "../device.ts";
import { ProgramName } from "../people/ProgramBadge.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import { FilterFold, useFolded } from "../shell/FilterFold.tsx";
import { Icon } from "../shell/Icon.tsx";
import { EmptyView, LoadFailed } from "../shell/States.tsx";
import type { Layout } from "../shell-model.ts";
import { type SettingsLinks, SettingsTray } from "../sites/SitesPage.tsx";
import {
  InlineChange,
  Marks,
  SourceGlyph,
  StackedChange,
} from "./AuditEntry.tsx";
import {
  ANY,
  type ChipChoice,
  chipKey,
  closesOnPick,
  focusOnOpen,
  openAfterPress,
} from "./chip-menu.ts";
import { EntryRail } from "./EntryRail.tsx";
import { ExportDialog } from "./ExportDialog.tsx";
import { cyclePanelFocus } from "./panel-focus.ts";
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

interface ChipMenuState {
  name: string;
  choice: ChipChoice;
  menuId: string;
  close: () => void;
}

const ChipMenuContext = createContext<ChipMenuState | null>(null);

/**
 * A filter chip and its pop-up; an active chip shows the selection ring and
 * `×`. The shared Popover places it under the chip's leading edge, flips and
 * shifts it, shuts it on Escape or a press outside and hands focus back to the
 * chip; `chip-menu.ts` holds the chip's own rules. The pop-up holds
 * `ChipMenuRows`, with the Person search's field and lines around them.
 */
export function ChipMenu({
  label,
  name,
  active,
  onClear,
  choice,
  children,
}: {
  label: string;
  /** The filter's name, which names the pop-up and its rows. */
  name: string;
  active: boolean;
  onClear: () => void;
  choice: ChipChoice;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const chipRef = useRef<HTMLButtonElement>(null);
  const openAtPress = useRef<boolean | null>(null);
  // A press on the chip or `×` while the menu is open leaves focus in the
  // menu, so the menu doesn't shut on blur: `×` clears and keeps it open, as
  // before, and the chip shuts it and gets focus back.
  const keepFocus = (e: MouseEvent) => {
    if (open) e.preventDefault();
  };
  return (
    <PopoverTrigger isOpen={open} onOpenChange={setOpen}>
      <div className={`audit-chip-wrap${active ? " is-active" : ""}`}>
        <button
          ref={chipRef}
          type="button"
          className="audit-chip"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onPointerDown={() => {
            openAtPress.current = open;
          }}
          onMouseDown={keepFocus}
          onClick={() => {
            setOpen(openAfterPress(openAtPress.current, open));
            openAtPress.current = null;
          }}
          onKeyDown={(e) => {
            if (chipKey(e.key) !== "open" || open) return;
            e.preventDefault();
            setOpen(true);
          }}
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
            onMouseDown={keepFocus}
            onClick={onClear}
          >
            <Icon id="close" size={12} />
          </button>
        ) : null}
      </div>
      <Popover
        aria-label={name}
        triggerRef={chipRef}
        placement="bottom start"
        offset={4}
        className="chip-menu"
        dialogClassName="chip-menu-body"
      >
        <ChipMenuContext.Provider
          value={{ name, choice, menuId, close: () => setOpen(false) }}
        >
          {children}
        </ChipMenuContext.Provider>
      </Popover>
    </PopoverTrigger>
  );
}

/**
 * The chip menu's rows. With `selected`, every row is one choice of the
 * chip's kind; without it, the rows sit in `ChipMenuGroup`s (an "All" row
 * above a rule, then the checkboxes). A single-choice chip shuts on a pick.
 */
export function ChipMenuRows({
  selected,
  search = false,
  children,
}: {
  selected?: Iterable<string>;
  /** A search field above the rows takes focus on open instead. */
  search?: boolean;
  children: ReactNode;
}) {
  const menu = useContext(ChipMenuContext);
  if (!menu) return null;
  return (
    <MenuList
      id={menu.menuId}
      aria-label={menu.name}
      autoFocus={focusOnOpen(search) === "first-row" ? "first" : false}
      selectionMode={selected ? menu.choice : undefined}
      selectedKeys={selected}
      onAction={() => {
        if (closesOnPick(menu.choice)) menu.close();
      }}
    >
      {children}
    </MenuList>
  );
}

/** Rows that share one kind of choice inside a chip menu. */
export function ChipMenuGroup({
  choice,
  selected,
  children,
}: {
  choice: ChipChoice;
  selected: Iterable<string>;
  children: ReactNode;
}) {
  return (
    <MenuSection selectionMode={choice} selectedKeys={selected}>
      {children}
    </MenuSection>
  );
}

/** One row: the part's check or checkbox, then an icon, the label and the count. */
export function MenuOption({
  id,
  label,
  onPick,
  icon,
  count,
}: {
  id: string;
  label: string;
  onPick: () => void;
  icon?: ReactNode;
  /** The server's count with every other filter applied, when it sent one. */
  count?: number;
}) {
  return (
    <MenuItem id={id} textValue={label} onAction={onPick}>
      <span className="chip-menu-row">
        {icon}
        <span className="chip-menu-label">{label}</span>
        {count === undefined ? null : (
          <span className="chip-menu-count">
            {count.toLocaleString("en-US")}
          </span>
        )}
      </span>
    </MenuItem>
  );
}

function WhoCell({ entry }: { entry: AuditEntryView }) {
  if (entry.source === "Integration")
    return (
      <span className="audit-who is-program">
        <SourceGlyph source="Integration" />
        <ProgramName kind="integration" name={entry.actorName} />
      </span>
    );
  if (!isPerson(entry))
    return (
      <span className="audit-who">
        <SourceGlyph source={entry.source} />
        <span className="audit-who-source">
          {auditSourceName(entry.source)}
        </span>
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
  nav: SettingsLinks;
  initial?: Partial<TrailFilters>;
  returning?: TrailPlace;
  onSignedOut: () => void;
  onRefused: () => void;
  /** How to open an entry's record from here, or undefined when it can't be. */
  openRecord: (
    entry: AuditEntryView,
    filters: TrailFilters,
    place: () => TrailPlace,
  ) => (() => void) | undefined;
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
  initial,
  returning,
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
    initial,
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
  const ledger = useRef<HTMLDivElement | null>(null);
  const phone = usePhoneList();
  const [filterRow, folded] = useFolded();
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

  const selectedRow = useRef<HTMLButtonElement>(null);
  const pending = useRef(returning);
  // As in AssetWork, a new action wins over a late answer on Back.
  useLayoutEffect(() => {
    if (!pending.current || pending.current !== returning) return;
    const cancel = () => {
      pending.current = undefined;
    };
    if (state.status === "loading" || state.more === "loading") {
      for (const type of STOPS)
        window.addEventListener(type, cancel, { capture: true, passive: true });
      return () => {
        for (const type of STOPS)
          window.removeEventListener(type, cancel, true);
      };
    }
    const { id, offset, loaded } = pending.current;
    const index = state.entries.findIndex((entry) => entry.id === id);
    if (
      index < 0 &&
      state.entries.length < loaded &&
      state.nextCursor &&
      state.more === "idle"
    )
      return trail.loadMore();
    cancel();
    const row = ledger.current?.querySelector<HTMLButtonElement>(
      `[data-index="${index}"] .audit-row-select`,
    );
    if (
      row &&
      (document.activeElement === document.body ||
        document.activeElement?.matches("h1"))
    )
      placeLink(row, offset);
  }, [returning, state, trail.loadMore]);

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
  const moveEntry = (event: KeyboardEvent<HTMLButtonElement>, at: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    if (event.key === "Escape" && selectedId) {
      event.preventDefault();
      event.stopPropagation();
      setSelectedId(null);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const next = at + (event.key === "ArrowDown" ? 1 : -1);
    event.preventDefault();
    if (next < 0) {
      filterRef.current?.focus();
      return;
    }
    const entry = state.entries[next];
    if (!entry) return;
    ledger.current
      ?.querySelector<HTMLButtonElement>(
        `[data-index="${next}"] .audit-row-select`,
      )
      ?.focus();
    if (selectedId && !compact) setSelectedId(entry.id);
  };

  // The one primary: Export CSV, unless the export strip's own button is.
  const stripPrimary =
    strip.kind === "ready" || (strip.kind === "failed" && online);

  const set = (patch: Partial<typeof filters>) => {
    setSelectedId(null);
    setFilters((was) => ({ ...was, ...patch }));
  };

  const drawerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (drawerOpen) drawerRef.current?.querySelector("button")?.focus();
  }, [drawerOpen]);
  const closeDrawer = () => {
    setDrawerOpen(false);
    triggerRef.current?.focus();
  };

  const tray = (
    <SettingsTray
      {...nav}
      current="audit"
      count={null}
      siteName={site.name}
      organisation={organisation}
      onClose={compact ? closeDrawer : undefined}
    />
  );

  const empty = emptyState(applied, site.name, personName);
  const nothing = state.status === "loaded" && state.entries.length === 0;
  const noMatch =
    nothing && empty.kind !== "new" ? (
      <div className="audit-state">
        <p className="audit-state-title">{empty.title}</p>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => set({ ...NO_FILTERS })}
        >
          {words.clearFilters}
        </button>
      </div>
    ) : null;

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
            aria-label={words.manage}
            inert={!drawerOpen}
            onKeyDown={(e) => {
              if (e.key === "Escape") closeDrawer();
              else cyclePanelFocus(e);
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
        <div
          className="audit-body"
          ref={ledger}
          onFocusCapture={(event) => {
            const body = event.currentTarget;
            const sheet = body.parentElement;
            const head = body.previousElementSibling;
            if (
              !compact ||
              !sheet ||
              !head ||
              !body.contains(event.target) ||
              !event.target.matches(":focus-visible")
            )
              return;
            const visible = {
              top: head.getBoundingClientRect().bottom,
              bottom: sheet.getBoundingClientRect().bottom,
            };
            const row = event.target
              .closest(".audit-phone-entry")
              ?.getBoundingClientRect();
            sheet.scrollTop += auditFocusScroll(
              visible,
              event.target.getBoundingClientRect(),
              row,
            );
          }}
        >
          <h1 className="hum-type-title-page">{words.auditTrail}</h1>
          <p className="hum-type-meta audit-subtitle">
            <span>{words.subtitle(site.name)}</span>
            {state.status === "loaded" ? (
              <>
                {" "}
                <span className="audit-count">
                  {countText(state, applied, asOf)}
                </span>
              </>
            ) : null}
          </p>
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
          <fieldset ref={filterRow} className="audit-filters">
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
                  if (
                    e.key === "ArrowDown" &&
                    !e.nativeEvent.isComposing &&
                    !e.ctrlKey &&
                    !e.altKey &&
                    !e.metaKey &&
                    !e.shiftKey
                  ) {
                    const first =
                      ledger.current?.querySelector<HTMLButtonElement>(
                        ".audit-row-select",
                      );
                    if (first) {
                      e.preventDefault();
                      first.focus();
                    }
                  }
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
            <FilterFold
              kind="filter"
              folded={folded}
              on={activeFilterCount(filters)}
            >
              <ChipMenu
                label={
                  filters.date === "any"
                    ? words.date
                    : `${words.date}: ${words.dates[filters.date]}`
                }
                name={words.date}
                active={filters.date !== "any"}
                onClear={() => set({ date: "any" })}
                choice="single"
              >
                <ChipMenuRows selected={[filters.date]}>
                  {dateRanges.map((range) => (
                    <MenuOption
                      key={range}
                      id={range}
                      label={words.dates[range]}
                      onPick={() => set({ date: range })}
                    />
                  ))}
                </ChipMenuRows>
              </ChipMenu>
              <ChipMenu
                label={
                  filters.actor
                    ? `${words.person}: ${personName(filters.actor) ?? words.person}`
                    : words.person
                }
                name={words.person}
                active={filters.actor !== null}
                onClear={() => set({ actor: null })}
                choice="single"
              >
                <ChipMenuRows selected={[filters.actor ?? ANY]}>
                  <MenuOption
                    id={ANY}
                    label={words.anyone}
                    onPick={() => set({ actor: null })}
                  />
                  {state.people.map((p) => (
                    <MenuOption
                      key={p.id}
                      id={p.id}
                      label={p.name}
                      onPick={() => set({ actor: p.id })}
                    />
                  ))}
                </ChipMenuRows>
              </ChipMenu>
              <ChipMenu
                label={
                  filters.record
                    ? `${words.record}: ${filters.record.label}`
                    : words.record
                }
                name={words.record}
                active={filters.record !== null}
                onClear={() => set({ record: null })}
                choice="single"
              >
                <ChipMenuRows selected={[filters.record?.id ?? ANY]}>
                  <MenuOption
                    id={ANY}
                    label={words.anyRecord}
                    onPick={() => set({ record: null })}
                  />
                  {[
                    ...(filters.record ? [filters.record] : []),
                    ...recordChoices(state.entries).filter(
                      (r) => r.id !== filters.record?.id,
                    ),
                  ].map((r) => (
                    <MenuOption
                      key={r.id}
                      id={r.id}
                      label={r.label}
                      onPick={() => set({ record: r })}
                    />
                  ))}
                </ChipMenuRows>
              </ChipMenu>
              <ChipMenu
                label={
                  filters.kind
                    ? `${words.change}: ${auditKindName(filters.kind)}`
                    : words.change
                }
                name={words.change}
                active={filters.kind !== null}
                onClear={() => set({ kind: null })}
                choice="single"
              >
                <ChipMenuRows selected={[filters.kind ?? ANY]}>
                  <MenuOption
                    id={ANY}
                    label={words.anyChange}
                    onPick={() => set({ kind: null })}
                  />
                  {auditKinds.map((kind) => (
                    <MenuOption
                      key={kind}
                      id={kind}
                      label={auditKindName(kind)}
                      count={state.activityCounts[kind]}
                      onPick={() => set({ kind })}
                    />
                  ))}
                </ChipMenuRows>
              </ChipMenu>
              <ChipMenu
                label={words.sourceChip(filters.sources.map(auditSourceName))}
                name={words.source}
                active={filters.sources.length > 0}
                onClear={() => set({ sources: [] })}
                choice="multiple"
              >
                <ChipMenuRows>
                  <ChipMenuGroup
                    choice="single"
                    selected={filters.sources.length === 0 ? [ANY] : []}
                  >
                    <MenuOption
                      id={ANY}
                      label={words.allSources}
                      onPick={() => set({ sources: [] })}
                    />
                  </ChipMenuGroup>
                  <MenuSeparator />
                  <ChipMenuGroup choice="multiple" selected={filters.sources}>
                    {auditSources.map((source) => (
                      <MenuOption
                        key={source}
                        id={source}
                        label={auditSourceName(source)}
                        icon={<SourceGlyph source={source} />}
                        count={state.activityCounts[source]}
                        onPick={() =>
                          set({
                            sources: toggleSource(filters.sources, source),
                          })
                        }
                      />
                    ))}
                  </ChipMenuGroup>
                </ChipMenuRows>
              </ChipMenu>
            </FilterFold>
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
            <LoadFailed
              title={online ? words.failedLoadTitle : words.offlineTitle}
              body={online ? words.failedLoadBody : words.offlineNothing}
              offline={!online}
              onRetry={trail.reload}
            />
          ) : noMatch && phone ? (
            noMatch
          ) : nothing && !noMatch ? (
            <EmptyView
              className="audit-state"
              title={empty.title}
              body={empty.body}
            />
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
                                  ref={isSelected ? selectedRow : undefined}
                                  aria-pressed={isSelected}
                                  aria-label={[
                                    auditEntryTitle(entry, true),
                                    entry.code,
                                    creditedWords(entry.name, entry.name_by),
                                    clockText(shownTime(entry), timeZone),
                                  ]
                                    .filter(Boolean)
                                    .join(", ")}
                                  onKeyDown={(e) => moveEntry(e, offset + i)}
                                  onClick={() => toggle(entry.id)}
                                >
                                  {auditEntryTitle(entry, true)}
                                </button>
                                <time
                                  className="audit-phone-time"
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
                                <WordsBy by={entry.name_by} />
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
                  <th scope="col" className="audit-col-change">
                    {words.columns.change}
                  </th>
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
                            onClick={(event) => {
                              if (compact)
                                event.currentTarget
                                  .querySelector<HTMLButtonElement>(
                                    ".audit-row-select",
                                  )
                                  ?.focus();
                              toggle(entry.id);
                            }}
                          >
                            <td className="audit-when">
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
                                <WordsBy by={entry.name_by} />
                              </span>
                            </td>
                            <td>
                              <div className="audit-change-cell">
                                <button
                                  type="button"
                                  className="audit-row-select"
                                  ref={isSelected ? selectedRow : undefined}
                                  aria-pressed={isSelected}
                                  aria-label={[
                                    auditEntryTitle(entry, true),
                                    entry.code,
                                    creditedWords(entry.name, entry.name_by),
                                    clockText(shownTime(entry), timeZone),
                                  ]
                                    .filter(Boolean)
                                    .join(", ")}
                                  onKeyDown={(e) => moveEntry(e, offset + i)}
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
          {phone ? null : noMatch}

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
          onOpen={openRecord(selected, applied, () => ({
            id: selected.id,
            loaded: state.entries.length,
            offset: selectedRow.current
              ? placeOfLink(selectedRow.current).offset
              : 0,
          }))}
          onClose={() => setSelectedId(null)}
        />
      ) : null}
      {mayExport && exporting ? (
        <ExportDialog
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
