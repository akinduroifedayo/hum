import {
  type AssetType,
  type AssetTypeCommand,
  assetTypeMatch,
  type CreateAssetType,
  criticalityLabels,
  criticalityQuestions,
  currentSite,
  fieldKindLabels,
  type Session,
} from "@hum/session";
import {
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ContextMenuTrigger, type MenuPoint } from "@/context-menu.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import type { AssetTypesApi } from "../asset-types-api.ts";
import { assetTypesCopy as words } from "../asset-types-copy.ts";
import {
  activityPeople,
  catalogReachable,
  type DetailState,
  formatDay,
  type Identity,
  levelSummary,
  mayChange,
  refreshProblem,
  shownTypeId,
  starterCount,
  type TypeFilter,
  trayRows,
  typeFilters,
  usedOnText,
} from "../asset-types-model.ts";
import type { KeyValueStore } from "../device.ts";
import { arrowDownOpens, underMore } from "../locations/menu-point.ts";
import { useWidth } from "../pms/pm-drafts/use-width.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { SectionMenu } from "../shell/SectionMenu.tsx";
import { LoadFailed, TryAgain } from "../shell/States.tsx";
import type { Layout } from "../shell-model.ts";
import { SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";
import { loadFailureBody } from "../states-model.ts";
import { DefaultPms, DefaultPmsSkeleton } from "./DefaultPms.tsx";
import { Drawing } from "./Drawing.tsx";
import { defaultPmsLook, type TypeSubPage } from "./default-pms-model.ts";
import { FieldMenu, type FieldMenuAt } from "./FieldMenu.tsx";
import { TypeDialog, type TypeDialogMode } from "./TypeDialogs.tsx";
import { TypeRail, TypeRailSkeleton } from "./TypeRail.tsx";
import { TypeSubPages } from "./TypeSubPages.tsx";
import { useAssetTypes, type WriteOutcome } from "./useAssetTypes.ts";

const focusable =
  'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

const kindIcon = {
  text: "kind-text",
  number: "kind-number",
  date: "calendar",
  choice: "kind-choice",
  boolean: "kind-boolean",
} as const;

type Banner =
  | { kind: "save_failed"; what: string; type: string; retry: () => void }
  | { kind: "conflict"; type: string }
  | { kind: "refused" }
  | { kind: "stale" };

export interface AssetTypesPageProps {
  session: Session;
  organisation: string;
  identity: Identity;
  api: AssetTypesApi;
  store: KeyValueStore;
  online: boolean;
  layout: Layout;
  filterRef: RefObject<HTMLInputElement | null>;
  drawer: { open: boolean; onOpen: () => void; onClose: () => void };
  notify: (message: string, done?: boolean) => void;
  onSignedOut: () => void;
  /** Back to Settings › Sites, for the people who may manage sites. */
  onManage?: () => void;
  /** The settings list, behind its button when compact (#1494). */
  settingsTray?: Omit<
    ComponentProps<typeof SettingsTray>,
    "current" | "notify" | "onClose"
  >;
  /** A type to show first, when the audit trail opened it. */
  openType?: string | null;
  /** Technical documents (#172) for the open asset type. */
  documents?: (typeId: string) => ReactNode;
  /** Shared spare parts list (#1104) for the open asset type. */
  spareParts?: (type: AssetType) => ReactNode;
  openDefaults?: boolean;
  onDefaultsShown?: () => void;
}

export function AssetTypesPage({
  session,
  organisation,
  identity,
  api,
  store,
  online,
  layout,
  filterRef,
  drawer,
  notify,
  onSignedOut,
  onManage,
  settingsTray,
  openType = null,
  documents,
  spareParts,
  openDefaults = false,
  onDefaultsShown,
}: AssetTypesPageProps) {
  const site = currentSite(session);
  const compact = layout === "compact";
  const narrow = useWidth() === "narrow";
  const types = useAssetTypes({
    api,
    identity,
    siteId: site.id,
    store,
    online,
    onSignedOut,
  });
  const { state, reload, loadDetail } = types;
  const { list } = state;
  const view = list.kind === "loaded" ? list.view : null;
  const all = view?.types ?? [];
  const editable = mayChange(state, online);
  const reachable = catalogReachable(state, online);
  const refreshFailed = refreshProblem(state);

  const [filter, setFilter] = useState<TypeFilter>("all");
  const [query, setQuery] = useState("");
  const [mostUsed, setMostUsed] = useState(false);
  const [chosen, setChosen] = useState<string | null>(openType);
  const [dialog, setDialog] = useState<TypeDialogMode | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [menu, setMenu] = useState<FieldMenuAt | null>(null);
  const [subPage, setSubPage] = useState<{
    typeId: string;
    page: TypeSubPage;
  } | null>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const drawerId = useId();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsTrigger = useRef<HTMLButtonElement>(null);
  const settingsRef = useRef<HTMLElement>(null);
  const settingsId = useId();

  const rows = trayRows(all, filter, query, mostUsed);
  const shownId = shownTypeId(rows, chosen);
  const type = all.find((t) => t.id === shownId) ?? null;
  const starters = starterCount(all);
  const openSub = narrow && subPage?.typeId === shownId ? subPage.page : null;
  const settings = compact && !openSub ? settingsTray : undefined;

  useEffect(() => {
    if (shownId !== null) loadDetail(shownId);
  }, [shownId, loadDetail]);

  useEffect(() => {
    if (!editable) setMenu(null);
  }, [editable]);

  const retry = () => {
    reload();
    if (shownId !== null) loadDetail(shownId);
  };

  const openDialog = (mode: TypeDialogMode) => {
    returnTo.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setMenu(null);
    setDialog(mode);
  };
  const closeDialog = useCallback(() => {
    setDialog(null);
    returnTo.current?.focus();
  }, []);

  /** Page-level results of a write; a dialog keeps only its own problems. */
  const settle = useCallback(
    (
      outcome: WriteOutcome,
      what: string,
      typeName: string,
      again: () => void,
    ) => {
      switch (outcome.kind) {
        case "saved":
          setBanner(null);
          break;
        case "failed":
          setBanner({
            kind: "save_failed",
            what,
            type: typeName,
            retry: again,
          });
          break;
        case "conflict":
          setBanner({ kind: "conflict", type: typeName });
          break;
        case "refused":
          setBanner({ kind: "refused" });
          break;
        case "stale":
          setBanner({ kind: "stale" });
          break;
        default:
          break;
      }
    },
    [],
  );

  const change = useCallback(
    async (
      target: AssetType,
      command: AssetTypeCommand,
      what: string,
      done: string | null,
    ): Promise<WriteOutcome> => {
      const run = async (): Promise<WriteOutcome> => {
        const outcome = await types.change(target.id, command);
        settle(outcome, what, target.name, () => {
          setRetrying(true);
          run().finally(() => setRetrying(false));
        });
        if (outcome.kind === "saved") {
          setChosen(target.id);
          if (done) notify(done, true);
        }
        return outcome;
      };
      return run();
    },
    [types, settle, notify],
  );

  const create = useCallback(
    async (input: CreateAssetType): Promise<WriteOutcome> => {
      const run = async (): Promise<WriteOutcome> => {
        const outcome = await types.create(input);
        settle(outcome, input.name, organisation, () => {
          setRetrying(true);
          run().finally(() => setRetrying(false));
        });
        if (outcome.kind === "saved") {
          setChosen(outcome.detail.type.id);
          setQuery("");
          setFilter((f) => (f === "starter" ? "all" : f));
          notify(words.toastCreated(outcome.detail.type.name), true);
        }
        return outcome;
      };
      return run();
    },
    [types, settle, notify, organisation],
  );

  const closeTypes = () => {
    drawer.onClose();
    triggerRef.current?.focus();
  };

  const choose = (id: string) => {
    setChosen(id);
    setSubPage(null);
    setBanner(null);
    if (compact) closeTypes();
  };

  const resetSearch = () => {
    setQuery("");
    filterRef.current?.focus();
  };

  const onDrawerKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeTypes();
      return;
    }
    if (e.key !== "Tab" || !drawerRef.current) return;
    const items = [
      ...drawerRef.current.querySelectorAll<HTMLElement>(focusable),
    ];
    const first = items[0];
    const last = items.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  };

  useEffect(() => {
    if (compact && drawer.open) filterRef.current?.focus();
  }, [compact, drawer.open, filterRef]);

  const closeSettings = () => {
    setSettingsOpen(false);
    settingsTrigger.current?.focus();
  };
  useLayoutEffect(() => {
    if (settingsOpen) settingsRef.current?.querySelector("button")?.focus();
  }, [settingsOpen]);
  // `/` opens the types from anywhere, so the settings make way for them.
  useLayoutEffect(() => {
    if (drawer.open) setSettingsOpen(false);
  }, [drawer.open]);

  const tray = (
    <TypesTray
      list={list}
      rows={rows}
      filter={filter}
      query={query}
      shownId={shownId}
      siteName={site.name}
      organisation={organisation}
      total={all.length}
      starters={starters}
      editable={editable}
      filterRef={filterRef}
      mostUsed={mostUsed}
      onSort={() => setMostUsed((value) => !value)}
      onFilter={setFilter}
      onQuery={setQuery}
      onChoose={choose}
      onReset={resetSearch}
      onNewNamed={(name) => openDialog({ kind: "new", name })}
      onNew={
        narrow && editable
          ? () => {
              closeTypes();
              openDialog({ kind: "new" });
            }
          : undefined
      }
      onClose={compact ? closeTypes : undefined}
    />
  );

  const detailState = shownId === null ? undefined : state.details[shownId];
  const rail = type ? (
    <TypeRail
      key={type.id}
      type={type}
      detail={detailState}
      organisation={organisation}
      siteName={site.name}
      timeZone={site.time_zone}
      editable={editable}
      compact={compact}
      onDrawing={() => openDialog({ kind: "edit-type", typeId: type.id })}
      onDefaults={() => openDialog({ kind: "defaults", typeId: type.id })}
      onRetry={() => loadDetail(type.id)}
    />
  ) : list.kind === "loading" ? (
    <TypeRailSkeleton />
  ) : null;

  const customEmpty =
    view !== null &&
    filter === "custom" &&
    query.trim() === "" &&
    rows.active.length === 0 &&
    rows.archived.length === 0;

  return (
    <>
      {compact ? (
        <>
          <div
            className={`tray-scrim${drawer.open ? " is-open" : ""}`}
            aria-hidden="true"
            onClick={closeTypes}
          />
          <aside
            ref={drawerRef}
            id={drawerId}
            className={`shell-tray at-tray is-drawer${drawer.open ? " is-open" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={words.typesLabel}
            inert={!drawer.open}
            onKeyDown={onDrawerKey}
          >
            {tray}
          </aside>
        </>
      ) : (
        <aside className="shell-tray at-tray" aria-label={words.typesLabel}>
          {tray}
        </aside>
      )}
      {settings ? (
        <div
          className={`tray-scrim${settingsOpen ? " is-open" : ""}`}
          aria-hidden="true"
          onClick={closeSettings}
        />
      ) : null}
      {settings && settingsOpen ? (
        <aside
          ref={settingsRef}
          id={settingsId}
          className="shell-tray settings-tray is-drawer is-open"
          aria-label={sitesCopy.settings}
          onKeyDown={(e) => {
            if (e.key === "Escape") closeSettings();
          }}
        >
          <SettingsTray
            {...settings}
            notify={notify}
            current="asset-types"
            onClose={closeSettings}
          />
        </aside>
      ) : null}
      <main className="shell-sheet at-sheet">
        <header className="sheet-head at-head">
          {settings ? (
            <button
              ref={settingsTrigger}
              type="button"
              className="hum-btn hum-btn--secondary sites-tray-button"
              aria-label={sitesCopy.openSettingsTray}
              aria-expanded={settingsOpen}
              aria-controls={settingsOpen ? settingsId : undefined}
              onClick={() => setSettingsOpen(true)}
            >
              <Icon id="sidebar" size={16} />
            </button>
          ) : null}
          {openSub ? null : narrow && type ? (
            <button
              ref={triggerRef}
              type="button"
              className="dpm-back"
              aria-expanded={drawer.open}
              aria-controls={drawerId}
              onClick={drawer.onOpen}
            >
              <Icon id="chevron-right" size={16} />
              {words.assetTypes}
            </button>
          ) : compact ? (
            <button
              ref={triggerRef}
              type="button"
              className="hum-btn hum-btn--secondary sheet-tray-button"
              aria-label={words.openTypes}
              aria-expanded={drawer.open}
              aria-controls={drawerId}
              onClick={drawer.onOpen}
            >
              <Icon id="tree" size={14} />
              {words.typesButton}
            </button>
          ) : null}
          <nav aria-label={words.breadcrumb} className="at-crumbs-nav">
            <ol className="sheet-crumbs is-chevron at-crumbs">
              <li className={onManage && !compact ? "at-manage" : undefined}>
                {onManage ? (
                  <button type="button" className="at-crumb" onClick={onManage}>
                    {words.manage}
                  </button>
                ) : (
                  <span className="at-crumb">{words.manage}</span>
                )}
              </li>
              <li aria-current={type || customEmpty ? undefined : "page"}>
                <span className="at-crumb">{words.assetTypes}</span>
              </li>
              {type ? (
                <li aria-current="page">
                  <span className="at-crumb" title={type.name}>
                    {type.name}
                  </span>
                </li>
              ) : customEmpty ? (
                <li aria-current="page">
                  <span className="at-crumb">{words.custom}</span>
                </li>
              ) : null}
            </ol>
          </nav>
          {editable && type && !openSub ? (
            <div className="at-actions">
              {type.archivedAt !== null ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--primary"
                  aria-busy={dialog === null && retrying ? true : undefined}
                  onClick={() =>
                    void change(
                      type,
                      { kind: "restore" },
                      words.saveLabels.restore,
                      words.toastRestored(type.name),
                    )
                  }
                >
                  <Icon id="history" size={14} />
                  {words.bringBack}
                </button>
              ) : (
                <>
                  {type.starter ? null : (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={() =>
                        openDialog({ kind: "archive", typeId: type.id })
                      }
                    >
                      <Icon id="archive" size={14} />
                      {words.archive}
                    </button>
                  )}
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() =>
                      openDialog({ kind: "edit-type", typeId: type.id })
                    }
                  >
                    <Icon id="pencil" size={14} />
                    {words.editType}
                  </button>
                  {narrow ? null : (
                    <button
                      type="button"
                      className="hum-btn hum-btn--primary"
                      onClick={() => openDialog({ kind: "new" })}
                    >
                      <Icon id="plus" size={14} />
                      {words.newAssetType}
                    </button>
                  )}
                </>
              )}
            </div>
          ) : null}

          <SectionMenu scope=".at-sheet" headings=".at-body h2" />
        </header>
        <div className="at-body">
          {view?.mayEdit && !online ? (
            <div className="at-note" role="status">
              <Icon id="wifi-off" size={16} />
              <div>
                <p className="at-note-title">{words.offlineTitle}</p>
                <p>{words.offlineBody}</p>
              </div>
            </div>
          ) : refreshFailed ? (
            <div className="at-note" role="status">
              <Icon id="wifi-off" size={16} />
              <div>
                <p className="at-note-title">{words.savedCopy}</p>
                <p>
                  {refreshFailed.error === "no_connection"
                    ? words.savedCopyBody
                    : words.serverErrorBody}
                </p>
              </div>
              <TryAgain onClick={retry} />
            </div>
          ) : null}
          {banner ? (
            <PageBanner
              banner={banner}
              busy={retrying}
              mayRetry={editable}
              onDismiss={() => setBanner(null)}
            />
          ) : null}
          {list.kind === "loading" ? (
            <SheetSkeleton />
          ) : list.kind === "failed" ? (
            <LoadFailed
              title={words.loadFailedTitle}
              body={
                loadFailureBody(online) === "server"
                  ? statesCopy.serverBody
                  : words.loadNoConnection
              }
              offline={!online}
              onRetry={reload}
            />
          ) : customEmpty ? (
            <div className="at-empty">
              <h1 className="hum-type-title-page">{words.noCustomTitle}</h1>
              <p className="hum-type-body at-empty-body">
                {words.noCustomBody(starters)}
              </p>
              {/* One action (#822): an editor starts a type; anyone else
                  browses the starter types. */}
              <div className="sheet-actions">
                {editable ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() => openDialog({ kind: "new" })}
                  >
                    <Icon id="plus" size={14} />
                    {words.newAssetType}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() => setFilter("starter")}
                  >
                    {words.browseStarter(starters)}
                  </button>
                )}
              </div>
            </div>
          ) : type ? (
            <TypePage
              type={type}
              organisation={organisation}
              siteName={site.name}
              mayEdit={Boolean(view?.mayEdit)}
              editable={editable}
              detail={detailState}
              timeZone={site.time_zone}
              onAddField={() =>
                openDialog({ kind: "add-field", typeId: type.id })
              }
              onDefaults={() =>
                openDialog({ kind: "defaults", typeId: type.id })
              }
              onMenu={(fieldId, at) => setMenu({ fieldId, at })}
              documents={documents?.(type.id)}
              spareParts={spareParts?.(type)}
              narrow={narrow}
              subPage={openSub}
              onSubPage={(page) =>
                setSubPage(page ? { typeId: type.id, page } : null)
              }
              details={rail}
              defaultPms={
                <DefaultPms
                  type={type}
                  organisation={organisation}
                  timeZone={site.time_zone}
                  mayEdit={Boolean(view?.mayEdit) && type.archivedAt === null}
                  showControls={editable && type.archivedAt === null}
                  reachable={reachable}
                  narrow={narrow}
                  changed={
                    (detailState?.kind === "loaded"
                      ? detailState.detail
                      : detailState?.saved
                    )?.defaultPmsChanged ?? null
                  }
                  send={(command) => types.change(type.id, command)}
                  change={(command, what, toast) =>
                    change(type, command, what, toast)
                  }
                  notify={notify}
                  scrollTo={openDefaults && openType === type.id}
                  onScrolled={onDefaultsShown}
                  look={defaultPmsLook(detailState, reachable)}
                  onRetry={() => loadDetail(type.id)}
                />
              }
            />
          ) : null}
          {compact && !narrow ? rail : null}
        </div>
      </main>
      {compact ? null : (
        <aside
          className="shell-rail at-rail"
          aria-label={type ? words.railLabel(type.name) : words.loading}
        >
          {rail}
        </aside>
      )}
      {menu && type && editable ? (
        <FieldMenu
          type={type}
          at={menu}
          onClose={() => setMenu(null)}
          onEdit={(fieldId) =>
            openDialog({ kind: "edit-field", typeId: type.id, fieldId })
          }
          onRemove={(fieldId) =>
            openDialog({ kind: "remove-field", typeId: type.id, fieldId })
          }
          onMove={(fieldId, direction) => {
            setMenu(null);
            const field = type.fields.find((f) => f.id === fieldId);
            void change(
              type,
              { kind: "move-field", fieldId, direction },
              field?.name ?? words.saveLabels.order,
              words.toastMoved(field?.name ?? words.saveLabels.order),
            );
          }}
        />
      ) : null}
      {dialog ? (
        <TypeDialog
          key={`${dialog.kind}-${"typeId" in dialog ? dialog.typeId : ""}`}
          mode={dialog}
          types={all}
          organisation={organisation}
          siteName={site.name}
          online={reachable}
          onChange={async (target, command, what, done) => {
            const outcome = await change(target, command, what, done);
            if (outcome.kind !== "invalid" && outcome.kind !== "in_use")
              closeDialog();
            return outcome;
          }}
          onCreate={async (input) => {
            const outcome = await create(input);
            if (outcome.kind !== "invalid") closeDialog();
            return outcome;
          }}
          onClose={closeDialog}
        />
      ) : null}
    </>
  );
}

function PageBanner({
  banner,
  busy,
  mayRetry,
  onDismiss,
}: {
  banner: Banner;
  busy: boolean;
  mayRetry: boolean;
  onDismiss: () => void;
}) {
  if (banner.kind === "save_failed")
    return (
      <div className="at-banner is-redline" role="alert">
        <Icon id="alert" size={18} />
        <div>
          <p className="at-banner-title">
            {words.saveFailedTitle(banner.what, banner.type)}
          </p>
          <p>{words.saveFailedBody}</p>
        </div>
        {mayRetry ? <TryAgain busy={busy} onClick={banner.retry} /> : null}
      </div>
    );
  const [title, body] =
    banner.kind === "conflict"
      ? [words.conflictTitle(banner.type), words.conflictBody]
      : banner.kind === "refused"
        ? [words.refusedTitle, words.refusedBody]
        : [words.goneTitle, words.goneBody];
  return (
    <div className="at-banner" role="alert">
      <div>
        <p className="at-banner-title">{title}</p>
        <p>{body}</p>
      </div>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={onDismiss}
      >
        {words.ok}
      </button>
    </div>
  );
}

function TypesTray({
  list,
  rows,
  filter,
  query,
  shownId,
  siteName,
  organisation,
  total,
  starters,
  editable,
  filterRef,
  mostUsed,
  onSort,
  onFilter,
  onQuery,
  onChoose,
  onReset,
  onNewNamed,
  onNew,
  onClose,
}: {
  list: ReturnType<typeof useAssetTypes>["state"]["list"];
  rows: ReturnType<typeof trayRows>;
  filter: TypeFilter;
  query: string;
  shownId: string | null;
  siteName: string;
  organisation: string;
  total: number;
  starters: number;
  editable: boolean;
  filterRef: RefObject<HTMLInputElement | null>;
  mostUsed: boolean;
  onSort: () => void;
  onFilter: (filter: TypeFilter) => void;
  onQuery: (query: string) => void;
  onChoose: (id: string) => void;
  onReset: () => void;
  onNewNamed: (name: string) => void;
  onNew?: () => void;
  onClose?: () => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const navigate = (event: KeyboardEvent<HTMLElement>) => {
    const key = event.key;
    if (
      (key !== "ArrowDown" &&
        key !== "ArrowUp" &&
        key !== "Home" &&
        key !== "End") ||
      event.nativeEvent.isComposing ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey
    )
      return;
    const buttons = Array.from(
      body.current?.querySelectorAll<HTMLButtonElement>("button.at-row") ?? [],
    );
    if (!buttons.length) return;
    const index = buttons.findIndex((node) => node === event.currentTarget);
    const fromSearch = filterRef.current === event.currentTarget;
    if (fromSearch && key !== "ArrowDown") return;
    event.preventDefault();
    if (key === "ArrowUp" && index === 0) filterRef.current?.focus();
    else {
      const next =
        key === "Home"
          ? 0
          : key === "End"
            ? buttons.length - 1
            : key === "ArrowUp"
              ? index - 1
              : index + 1;
      buttons[next]?.focus();
    }
  };
  const loaded = list.kind === "loaded";
  const nothing =
    loaded &&
    query.trim() !== "" &&
    rows.active.length === 0 &&
    rows.archived.length === 0;
  const label = {
    all: words.all,
    starter: words.starter,
    custom: words.custom,
  };
  const row = (t: AssetType) => {
    const hit = assetTypeMatch(t, query);
    return (
      <li key={t.id}>
        <button
          type="button"
          className={`at-row${t.id === shownId ? " is-selected" : ""}`}
          aria-current={t.id === shownId ? "true" : undefined}
          title={t.name}
          onClick={() => onChoose(t.id)}
          onKeyDown={navigate}
        >
          <Drawing id={t.drawing} size={24} muted={t.archivedAt !== null} />
          <span className="at-row-name">
            {t.name}
            {hit && hit !== t.name ? (
              <span className="at-field-hit">{hit}</span>
            ) : null}
          </span>
          {t.archivedAt !== null ? (
            <span className="at-tag">{words.archived}</span>
          ) : t.starter ? null : (
            <span className="at-tag">{words.custom}</span>
          )}
          <span className="at-row-count" aria-hidden="true">
            {words.number(t.siteCount)}
          </span>
          <span className="sr-only">
            {words.rowCount(t.siteCount, siteName)}
          </span>
        </button>
      </li>
    );
  };

  const order =
    loaded && total > 1 ? (
      <button
        type="button"
        className="at-order"
        aria-pressed={mostUsed}
        onClick={() => {
          onSort();
          body.current?.scrollTo({ top: 0 });
        }}
      >
        <Icon id="arrow-down" size={14} />
        {words.mostUsed}
      </button>
    ) : null;

  return (
    <>
      <div className="tray-head">
        <div className="tray-title">
          <h2 className="hum-type-title-section">
            {words.assetTypes}
            <span className="tray-count">
              {loaded ? words.number(total) : "–"}
            </span>
          </h2>
          {onClose ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary tray-close"
              aria-label={words.closeTypes}
              onClick={onClose}
            >
              <Icon id="close" size={16} />
            </button>
          ) : (
            order
          )}
        </div>
        <SegmentedControl
          className="at-filter"
          aria-label={words.filterLabel}
          selectedKeys={[filter]}
          onSelectionChange={onChoice<(typeof typeFilters)[number]>(onFilter)}
        >
          {typeFilters.map((f) => (
            <SegmentedControlItem key={f} id={f}>
              {label[f]}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        <div className="tray-filter">
          <Icon id="search" size={14} />
          <input
            ref={filterRef}
            type="search"
            className="hum-input"
            aria-label={words.findLabel}
            aria-keyshortcuts="/"
            placeholder={words.findLabel}
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              navigate(e);
              if (e.key === "Escape" && query !== "") {
                e.preventDefault();
                e.stopPropagation();
                onReset();
              }
            }}
          />
          {query === "" ? (
            <span className="tray-key" aria-hidden="true">
              /
            </span>
          ) : (
            <button
              type="button"
              className="tray-clear"
              aria-label={words.resetSearch}
              onClick={onReset}
            >
              <Icon id="close" size={14} />
            </button>
          )}
        </div>
        {onClose ? order : null}
        {onNew ? (
          <button
            type="button"
            className="hum-btn hum-btn--primary at-tray-new"
            onClick={onNew}
          >
            <Icon id="plus" size={14} />
            {words.newAssetType}
          </button>
        ) : null}
      </div>
      <div className="at-tray-body" ref={body}>
        {list.kind === "loading" ? (
          <ul className="at-rows" aria-busy="true" aria-label={words.loading}>
            {[118, 150, 136, 170, 124, 148, 160, 112, 140, 166, 130, 152].map(
              (w, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed skeleton rows
                <li key={i} className="at-row is-skeleton" aria-hidden="true">
                  <span className="hum-skeleton at-skeleton-tile" />
                  <span className="hum-skeleton" style={{ width: w }} />
                  <span className="hum-skeleton at-skeleton-count" />
                </li>
              ),
            )}
          </ul>
        ) : nothing ? (
          <div className="at-tray-empty" role="status">
            <p className="tray-empty-title">{words.noMatches(query.trim())}</p>
            <p className="hum-type-body tray-empty-hint">
              {words.noMatchesHint(starters)}
            </p>
            <div className="at-tray-empty-actions">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={onReset}
              >
                {words.resetSearch}
              </button>
              {editable ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() => onNewNamed(query.trim())}
                >
                  <Icon id="plus" size={14} />
                  {words.newTypeNamed(query.trim())}
                </button>
              ) : null}
            </div>
          </div>
        ) : loaded ? (
          <>
            <ul className="at-rows" aria-label={words.typesLabel}>
              {rows.active.map(row)}
            </ul>
            {rows.archived.length > 0 ? (
              <>
                <h3 className="at-group">
                  {words.archivedGroup(rows.archived.length)}
                </h3>
                <ul className="at-rows" aria-label={words.archived}>
                  {rows.archived.map(row)}
                </ul>
              </>
            ) : null}
          </>
        ) : null}
      </div>
      <div className="tray-foot">
        <span>{organisation}</span>
        <span className="tray-foot-count">
          {loaded
            ? words.footCount(total, starters)
            : list.kind === "loading"
              ? `${words.loading}…`
              : ""}
        </span>
      </div>
    </>
  );
}

function TypePage({
  type,
  organisation,
  siteName,
  mayEdit,
  editable,
  detail,
  timeZone,
  onAddField,
  onDefaults,
  onMenu,
  documents,
  spareParts,
  narrow,
  subPage,
  onSubPage,
  defaultPms,
  details,
}: {
  type: AssetType;
  organisation: string;
  siteName: string;
  mayEdit: boolean;
  editable: boolean;
  detail: DetailState | undefined;
  timeZone: string;
  onAddField: () => void;
  onDefaults: () => void;
  onMenu: (fieldId: string, at: MenuPoint) => void;
  documents?: ReactNode;
  spareParts?: ReactNode;
  narrow: boolean;
  subPage: TypeSubPage | null;
  onSubPage: (page: TypeSubPage | null) => void;
  defaultPms: ReactNode;
  details: ReactNode;
}) {
  const archived = type.archivedAt !== null;
  const canEdit = editable && !archived;
  const summary = levelSummary(type.defaults);
  const shown = detail?.kind === "loaded" ? detail.detail : detail?.saved;
  const { archivedBy } = activityPeople(shown?.activity ?? []);
  const readOnly = mayEdit ? null : (
    <p className="dpm-readonly">
      <Icon id="lock" size={14} />
      {words.readOnly}
    </p>
  );

  const header = (
    <>
      {archived && type.archivedAt ? (
        <div className="at-archived" role="note">
          <Icon id="archive" size={16} />
          <div>
            <p className="at-note-title">
              {words.archivedTitle(
                formatDay(type.archivedAt, timeZone),
                archivedBy,
              )}
            </p>
            <p>
              {editable
                ? words.archivedBodyEditable(type.name)
                : words.archivedBody(type.name)}
            </p>
          </div>
        </div>
      ) : null}
      <section className="at-nameplate">
        <Drawing id={type.drawing} size={48} muted={archived} />
        <div className="at-nameplate-text">
          <h1 className="hum-type-title-page at-name">{type.name}</h1>
          <p className="at-subtitle">
            {words.subtitle(
              type.starter,
              organisation,
              type.siteCount,
              siteName,
            )}
          </p>
          {narrow ? readOnly : null}
          <ul className="at-chips">
            {archived ? (
              <li className="at-chip">{words.archivedChip}</li>
            ) : null}
            <li className="at-chip">{words.fieldsChip(type.fields.length)}</li>
            {type.drawing === null ? (
              <li className="at-chip">{words.fallbackChip}</li>
            ) : null}
            {summary ? (
              <>
                <li className="at-chip">{words.crit(summary.level)}</li>
                <li className="at-chip-note">
                  {words.setsLevel(summary.question, summary.answer)}
                </li>
              </>
            ) : (
              <>
                <li className="at-chip is-amber">
                  <Icon id="not-scored" size={14} />
                  {words.notScored}
                </li>
                <li className="at-chip-note">{words.treatedAsC}</li>
              </>
            )}
          </ul>
          {narrow ? null : readOnly}
        </div>
      </section>
    </>
  );

  const fields = (
    <>
      <section className="at-section" aria-labelledby={`at-fields-${type.id}`}>
        <div className="at-section-head">
          <div>
            <h2 id={`at-fields-${type.id}`} className="hum-type-title-section">
              {words.extraFields}
              <span className="at-count">
                {words.number(type.fields.length)}
              </span>
            </h2>
            <p className="at-section-note">
              {words.extraFieldsNote(type.name)}
            </p>
          </div>
          {canEdit ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={onAddField}
            >
              <Icon id="plus" size={14} />
              {words.addField}
            </button>
          ) : null}
        </div>
        {type.fields.length === 0 ? (
          <p className="at-none">{words.noFields(type.name)}</p>
        ) : (
          <ContextMenuTrigger
            isDisabled={!canEdit}
            onOpen={(at, target, by) => {
              // Right-click only: no key opening on a field row (DESIGN.md ›
              // Menus and action pop-ups (web) › Right-click).
              if (by === "keyboard") return false;
              const id =
                target.closest<HTMLElement>("tr[data-field-id]")?.dataset
                  .fieldId;
              if (!id) return false;
              onMenu(id, at);
              return true;
            }}
          >
            <table className="at-fields">
              <thead>
                <tr>
                  <th scope="col">{words.columns.name}</th>
                  <th scope="col" className="at-col-kind">
                    {words.columns.kind}
                  </th>
                  <th scope="col" className="at-col-unit">
                    {words.columns.unit}
                  </th>
                  <th scope="col" className="at-col-required">
                    {words.columns.required}
                  </th>
                  <th scope="col" className="at-col-used">
                    {words.columns.usedOn}
                  </th>
                  {canEdit ? (
                    <th scope="col" className="at-col-menu">
                      <span className="sr-only">
                        {words.fieldActions(type.name)}
                      </span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {type.fields.map((f) => (
                  <tr key={f.id} data-field-id={f.id}>
                    <th scope="row" className="at-col-name">
                      <span className="at-field-name">{f.name}</span>
                      {f.kind === "choice" && f.options ? (
                        <span className="at-field-choices">
                          {words.choicesList(
                            f.options
                              .filter((o) => !o.removed)
                              .map((o) => o.label),
                          )}
                        </span>
                      ) : null}
                    </th>
                    <td className="at-col-kind">
                      <span className="at-kind">
                        <Icon id={kindIcon[f.kind]} size={14} />
                        {fieldKindLabels[f.kind]}
                      </span>
                    </td>
                    <td className="at-col-unit">
                      {f.kind === "number" && f.unit ? f.unit : "—"}
                    </td>
                    <td className="at-col-required">
                      {f.required ? (
                        <span className="at-tag">{words.required}</span>
                      ) : (
                        <span className="at-optional">{words.optional}</span>
                      )}
                    </td>
                    <td className="at-col-used">
                      {usedOnText(f.usedOn, type.totalCount)}
                    </td>
                    {canEdit ? (
                      <td className="at-col-menu">
                        <button
                          type="button"
                          className="loc-row-more at-more"
                          aria-label={words.fieldActions(f.name)}
                          aria-haspopup="menu"
                          onClick={(e) =>
                            onMenu(f.id, underMore(e.currentTarget))
                          }
                          onKeyDown={arrowDownOpens((at) => onMenu(f.id, at))}
                        >
                          <Icon id="more" size={14} />
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </ContextMenuTrigger>
        )}
      </section>
      {type.removedFields.length > 0 ? (
        <section
          className="at-section at-removed"
          aria-labelledby={`at-removed-${type.id}`}
        >
          <h3 id={`at-removed-${type.id}`} className="at-removed-title">
            {words.removedFields}
            <span className="at-count">
              {words.number(type.removedFields.length)}
            </span>
          </h3>
          <p className="at-section-note">{words.removedNote}</p>
          <ul className="at-removed-rows">
            {type.removedFields.map((f) => (
              <li key={f.id}>
                <span className="at-removed-name">
                  {f.name}
                  {f.kind === "number" && f.unit ? (
                    <span className="at-removed-unit">{f.unit}</span>
                  ) : null}
                </span>
                <span className="at-removed-kept">
                  {words.valuesKept(f.usedOn)}
                </span>
                <span className="at-removed-when">
                  {words.removedOn(
                    formatDay(f.removedAt, timeZone),
                    f.removedBy.startsWith("system:")
                      ? words.systemActor
                      : f.removedBy,
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );

  const criticality = (
    <section className="at-section" aria-labelledby={`at-defaults-${type.id}`}>
      <div className="at-section-head">
        <div>
          <h2 id={`at-defaults-${type.id}`} className="hum-type-title-section">
            {words.defaultsTitle}
          </h2>
          <p className="at-section-note">{words.defaultsNote(type.name)}</p>
        </div>
        {canEdit ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onDefaults}
          >
            <Icon id="pencil" size={14} />
            {words.editDefaults}
          </button>
        ) : null}
      </div>
      {summary && type.defaults ? (
        <>
          <div className="at-level">
            <span className="at-level-tile">{summary.level}</span>
            <div>
              <p className="at-level-title">
                {words.levelTitle(summary.level)}
              </p>
              <p>{words.levelBody(summary.question, summary.answer)}</p>
            </div>
          </div>
          <dl className="at-answers">
            {criticalityQuestions.map((q) => (
              <div key={q}>
                <dt>
                  {criticalityLabels[q]}
                  {q === summary.setBy ? (
                    <span className="at-tag">{words.levelSetsTag}</span>
                  ) : null}
                </dt>
                <dd>
                  <span className="at-answer">{type.defaults?.[q]}</span>
                  <span className="at-out-of">{words.outOfFive}</span>
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <div className="at-unscored">
          <Icon id="alert" size={18} />
          <div>
            <p className="at-level-title">{words.noDefaultsTitle}</p>
            <p>{words.noDefaultsBody(type.name)}</p>
          </div>
        </div>
      )}
    </section>
  );

  return (
    <article className={`at-page${archived ? " is-archived" : ""}`}>
      {narrow ? (
        <TypeSubPages
          key={type.id}
          type={type}
          open={subPage}
          onOpen={onSubPage}
          pages={{
            fields,
            criticality,
            details: (
              <>
                {details}
                {documents}
                {spareParts}
              </>
            ),
          }}
        >
          {header}
          {defaultPms}
        </TypeSubPages>
      ) : (
        <>
          {header}
          {fields}
          {criticality}
          {defaultPms}
          {spareParts}
          {documents}
        </>
      )}
    </article>
  );
}

function SheetSkeleton() {
  return (
    <div
      className="at-page at-skeleton"
      role="status"
      aria-busy="true"
      aria-label={words.loading}
    >
      <div className="at-nameplate">
        <span className="hum-skeleton at-skeleton-plate" />
        <div className="at-nameplate-text">
          <span className="hum-skeleton" style={{ width: 200, height: 14 }} />
          <span className="hum-skeleton" style={{ width: 350 }} />
          <span className="at-chips">
            <span
              className="hum-skeleton at-skeleton-chip"
              style={{ width: 92 }}
            />
            <span
              className="hum-skeleton at-skeleton-chip"
              style={{ width: 106 }}
            />
            <span
              className="hum-skeleton at-skeleton-chip"
              style={{ width: 80 }}
            />
          </span>
        </div>
      </div>
      <div className="at-section">
        <span className="hum-skeleton" style={{ width: 156, height: 12 }} />
        {[132, 165, 197, 141, 172, 205].map((w) => (
          <div key={w} className="at-skeleton-row">
            <span className="hum-skeleton" style={{ width: w }} />
            <span className="hum-skeleton" style={{ width: 70 }} />
            <span className="hum-skeleton" style={{ width: 48 }} />
            <span className="hum-skeleton" style={{ width: 70 }} />
            <span className="hum-skeleton" style={{ width: 74 }} />
          </div>
        ))}
      </div>
      <div className="at-section">
        <span className="hum-skeleton" style={{ width: 222, height: 12 }} />
        <span className="hum-skeleton at-skeleton-block" />
        <div className="at-skeleton-answers">
          {criticalityQuestions.map((q) => (
            <span key={q} className="hum-skeleton at-skeleton-block" />
          ))}
        </div>
      </div>
      <DefaultPmsSkeleton />
    </div>
  );
}
