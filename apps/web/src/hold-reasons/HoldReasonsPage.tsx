import { t } from "@hum/i18n/web";
import {
  currentSite,
  type HoldReasonIcon,
  holdReasonIconOf,
  type Session,
} from "@hum/session";
import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { RadioChoice, RadioGroup } from "@/radio.tsx";
import { SheetNote } from "../auth/Field.tsx";
import { holdReasonsCopy as words } from "../hold-reasons-copy.ts";
import {
  addHoldReasonRow,
  draftOfHoldReasons,
  draftRowReason,
  type HoldReasonDraftRow,
  holdReasonIconChoices,
  holdReasonsDraftError,
  holdReasonsFailureMessage,
  isHoldReasonsDirty,
  moveHoldReasonRow,
  renameHoldReasonRow,
  toggleHoldReasonRetired,
  toHoldReasonsInput,
} from "../hold-reasons-model.ts";
import { SettingsFoot } from "../settings/SettingsFoot.tsx";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, SkeletonLines } from "../shell/States.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { type SettingsLinks, SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";
import type { SiteHoldReasonsView, WorkOrdersApi } from "../work-orders-api.ts";

export interface HoldReasonsPageProps {
  session: Session;
  organisation: string;
  api: WorkOrdersApi;
  online: boolean;
  layout: Layout;
  notify: (message: string, done?: boolean) => void;
  nav: SettingsLinks;
  onDirty: (dirty: boolean) => void;
  onRefused: () => void;
}

type Load =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; saved: SiteHoldReasonsView; draft: HoldReasonDraftRow[] };

type Phase = "idle" | "saving" | "stale" | "error";

/**
 * Settings › Hold reasons (#158 / #151): Admin-managed list of hold reasons
 * for the current site. Reasons are never deleted (retired instead so past
 * holds keep their recorded reason).
 */
export function HoldReasonsPage({
  session,
  organisation,
  api,
  online,
  layout,
  notify,
  nav,
  onDirty,
  onRefused,
}: HoldReasonsPageProps) {
  const compact = layout === "compact";
  const site = currentSite(session);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [newName, setNewName] = useState("");
  /** The icon picked for the reason being added (#356), `hold` until changed. */
  const [newIcon, setNewIcon] = useState<HoldReasonIcon>("hold");
  const [phase, setPhase] = useState<Phase>("idle");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  /** The one row being renamed and its unsaved name; local until its own Save. */
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(
    null,
  );
  const nextTempId = useRef(1);
  const drawerId = useId();
  const addId = useId();
  const iconName = useId();
  const rowId = useId();
  const drawerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const renameRef = useRef<HTMLInputElement>(null);
  /** Where focus goes once the inline field closes: that row's Rename button. */
  const focusAfterRename = useRef<string | null>(null);
  const live = useRef(true);
  const renamingId = renaming?.id ?? null;
  useLayoutEffect(() => {
    if (renamingId) {
      renameRef.current?.focus();
      renameRef.current?.select();
      return;
    }
    if (!focusAfterRename.current) return;
    document.getElementById(focusAfterRename.current)?.focus();
    focusAfterRename.current = null;
  }, [renamingId]);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      onDirty(false);
    };
  }, [onDirty]);

  const fetchList = useCallback(async () => {
    setLoad({ kind: "loading" });
    setPhase("idle");
    setErrorText(null);
    setRenaming(null);
    const result = await api.holdReasons(site.id);
    if (!live.current) return;
    if (!result.ok) {
      if (result.error.error === "role_refused") {
        onRefused();
        return;
      }
      setLoad({ kind: "failed" });
      return;
    }
    setLoad({
      kind: "loaded",
      saved: result.value,
      draft: draftOfHoldReasons(result.value),
    });
  }, [api, site.id, onRefused]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  const loaded = load.kind === "loaded" ? load : null;
  const dirty = loaded
    ? isHoldReasonsDirty(loaded.saved.reasons, loaded.draft)
    : false;
  const renameChanged =
    renaming !== null &&
    loaded?.draft.find((row) => row.id === renaming.id)?.name !== renaming.name;
  const typedNew = newName.trim() !== "";
  useEffect(() => {
    onDirty(dirty || renameChanged || typedNew);
  }, [dirty, renameChanged, typedNew, onDirty]);

  const updateDraft = (next: HoldReasonDraftRow[]) => {
    if (!loaded) return;
    setLoad({ ...loaded, draft: next });
    if (errorText && phase !== "stale") setErrorText(null);
  };

  const addNew = (event: FormEvent) => {
    event.preventDefault();
    if (!loaded || !newName.trim()) return;
    const tempId = `new-${nextTempId.current++}`;
    updateDraft(addHoldReasonRow(loaded.draft, newName, tempId, newIcon));
    setNewName("");
    setNewIcon("hold");
  };

  const save = async () => {
    if (!loaded || !online || renaming) return;
    if (phase === "saving" || phase === "stale") return;
    const problem = holdReasonsDraftError(loaded.draft);
    if (problem) {
      setPhase("idle");
      setErrorText(problem);
      return;
    }
    setPhase("saving");
    setErrorText(null);
    const result = await api.saveHoldReasons(
      site.id,
      toHoldReasonsInput(loaded.saved.version, loaded.draft),
    );
    if (!live.current) return;
    if (result.ok) {
      setLoad({
        kind: "loaded",
        saved: result.value,
        draft: draftOfHoldReasons(result.value),
      });
      onDirty(false);
      setPhase("idle");
      notify(words.savedToast(site.name), true);
      return;
    }
    if (result.error.error === "no_connection") {
      setPhase("error");
      setErrorText(holdReasonsFailureMessage("offline"));
      return;
    }
    if (result.error.error === "server_error") {
      setPhase("error");
      setErrorText(holdReasonsFailureMessage("other"));
      return;
    }
    if (result.error.error === "role_refused") {
      setPhase("idle");
      onRefused();
      return;
    }
    if (result.error.error === "hold_reasons_changed") {
      setPhase("stale");
      setErrorText(holdReasonsFailureMessage(result.error));
      return;
    }
    setPhase("error");
    setErrorText(holdReasonsFailureMessage(result.error));
  };

  const discard = () => {
    if (!loaded) return;
    setLoad({ ...loaded, draft: draftOfHoldReasons(loaded.saved) });
    onDirty(false);
    setRenaming(null);
    // The list is still older than the server's: Reload list stays.
    if (phase === "stale") return;
    setPhase("idle");
    setErrorText(null);
  };

  const renameButtonId = (id: string) => `${rowId}-${id}-rename`;
  const startRename = (row: HoldReasonDraftRow) =>
    setRenaming({ id: row.id, name: row.name });
  const closeRename = () => {
    if (renaming) focusAfterRename.current = renameButtonId(renaming.id);
    setRenaming(null);
  };
  /** Puts the local name into the whole-list draft; the bottom Save writes it. */
  const keepRename = () => {
    if (!loaded || !renaming?.name.trim()) return;
    updateDraft(renameHoldReasonRow(loaded.draft, renaming.id, renaming.name));
    closeRename();
  };
  const onRenameKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      keepRename();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeRename();
    }
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    triggerRef.current?.focus();
  };

  const onDrawerKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeDrawer();
    }
  };

  const navigate = (open: (() => void) | undefined) =>
    open
      ? () => {
          setDrawerOpen(false);
          open();
        }
      : undefined;

  const tray = (
    <SettingsTray
      current="hold-reasons"
      organisation={organisation}
      siteName={site.name}
      count={null}
      notify={notify}
      onPurchasing={navigate(nav.onPurchasing)}
      onApprovalRules={navigate(nav.onApprovalRules)}
      onAutomationRules={navigate(nav.onAutomationRules)}
      onSites={navigate(nav.onSites)}
      onAssetTypes={navigate(nav.onAssetTypes) ?? nav.onAssetTypes}
      onPeople={navigate(nav.onPeople)}
      onAudit={navigate(nav.onAudit)}
      onFullExport={navigate(nav.onFullExport)}
      onAi={navigate(nav.onAi)}
      onPriority={navigate(nav.onPriority)}
      onCloseOut={navigate(nav.onCloseOut)}
      onRequestLinks={navigate(nav.onRequestLinks)}
      onCrews={navigate(nav.onCrews)}
      onLabour={navigate(nav.onLabour)}
      onNotificationDefaults={navigate(nav.onNotificationDefaults)}
      onClose={compact ? closeDrawer : undefined}
    />
  );

  const busy = phase === "saving";
  const noConnection = t(
    "web.hold-reasons.HoldReasonsPage.HoldReasonsPage.title",
  );
  const activeRows = loaded ? loaded.draft.filter((r) => !r.retired) : [];
  const retiredRows = loaded ? loaded.draft.filter((r) => r.retired) : [];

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
        className="shell-sheet sites-sheet ai-sheet"
        aria-label={words.title}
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
              <li>{site.name}</li>
              <li aria-current="page">{words.title}</li>
            </ol>
          </nav>
        </header>

        <div className="sites-body ai-body">
          <div className="sites-title">
            <h1 className="hum-type-title-page">{words.title}</h1>
            <p className="hum-type-body">{words.scope(site.name)}</p>
          </div>

          <div className="settings-page">
            {!online ? (
              <SheetNote
                tone="neutral"
                icon="wifi-off"
                title={noConnection}
                body={words.offlineNote}
              />
            ) : null}

            {load.kind === "loading" ? (
              <section className="form-panel">
                <h2>{words.activeHeading}</h2>
                <SkeletonLines label={words.loadingLabel} />
              </section>
            ) : load.kind === "failed" || !loaded ? (
              <div className="form-panel">
                <LoadFailed
                  title={words.loadFailedTitle}
                  body={online ? statesCopy.serverBody : words.loadOfflineBody}
                  offline={!online}
                  onRetry={fetchList}
                />
              </div>
            ) : (
              <>
                <form className="form-panel reason-add" onSubmit={addNew}>
                  <label htmlFor={addId} className="hum-label">
                    {words.addLabel}
                  </label>
                  <input
                    id={addId}
                    type="text"
                    className="hum-input"
                    value={newName}
                    placeholder={words.addPlaceholder}
                    disabled={busy}
                    onChange={(e) => setNewName(e.target.value)}
                  />
                  <fieldset
                    role="presentation"
                    className="reason-icons"
                    disabled={busy}
                  >
                    <legend id={`${iconName}-legend`} className="hum-label">
                      {words.iconLegend}
                    </legend>
                    <RadioGroup
                      aria-labelledby={`${iconName}-legend`}
                      name={iconName}
                      value={newIcon}
                      onChange={(icon) => setNewIcon(icon as HoldReasonIcon)}
                      isDisabled={busy}
                      optionsClassName="reason-icon-row"
                    >
                      {holdReasonIconChoices().map(({ icon, label }) => (
                        <RadioChoice
                          key={icon}
                          className="hum-choice-tile reason-icon-tile"
                          title={label}
                          value={icon}
                        >
                          <Icon id={icon} size={20} />
                          <span className="sr-only">{label}</span>
                        </RadioChoice>
                      ))}
                    </RadioGroup>
                    {/* Screen readers already hear the checked radio's name. */}
                    <p className="hum-field-help" aria-hidden="true">
                      {
                        holdReasonIconChoices().find(
                          ({ icon }) => icon === newIcon,
                        )?.label
                      }
                    </p>
                  </fieldset>
                  {/* Name, then icon, then Add: the order a keyboard reaches them. */}
                  <button
                    type="submit"
                    className="hum-btn hum-btn--secondary"
                    disabled={!newName.trim() || busy}
                  >
                    <Icon id="plus" size={16} />
                    {words.addButton}
                  </button>
                </form>

                <section className="form-panel">
                  <h2>{words.activeHeading}</h2>
                  <ul className="reason-list">
                    {activeRows.map((row) => {
                      const index = loaded.draft.findIndex(
                        (r) => r.id === row.id,
                      );
                      if (renaming?.id === row.id)
                        return (
                          <li key={row.id} className="reason-row">
                            <ReasonIcon row={row} />
                            <input
                              ref={renameRef}
                              type="text"
                              className="hum-input reason-name"
                              aria-label={words.renameLabel(row.name)}
                              value={renaming.name}
                              onChange={(e) =>
                                setRenaming({
                                  id: row.id,
                                  name: e.target.value,
                                })
                              }
                              onKeyDown={onRenameKey}
                            />
                            <div className="reason-actions">
                              <button
                                type="button"
                                className="hum-btn hum-btn--secondary"
                                disabled={!renaming.name.trim()}
                                onClick={keepRename}
                              >
                                {words.saveName}
                              </button>
                              <button
                                type="button"
                                className="hum-btn hum-btn--secondary"
                                onClick={closeRename}
                              >
                                {words.cancelName}
                              </button>
                            </div>
                          </li>
                        );
                      return (
                        <li key={row.id} className="reason-row">
                          <ReasonIcon row={row} />
                          {/* The name is a pointer shortcut; Rename is the keyboard path. */}
                          <button
                            type="button"
                            tabIndex={-1}
                            className="reason-name"
                            disabled={renaming !== null || busy}
                            onClick={() => startRename(row)}
                          >
                            {row.name}
                          </button>
                          <span className="reason-used">
                            {words.usedCount(row.used)}
                          </span>
                          <div className="reason-actions">
                            <button
                              id={renameButtonId(row.id)}
                              type="button"
                              className="ai-text-button"
                              aria-label={words.renameLabel(row.name)}
                              disabled={renaming !== null || busy}
                              onClick={() => startRename(row)}
                            >
                              {words.rename}
                            </button>
                            <button
                              type="button"
                              className="hum-btn hum-btn--secondary reason-move"
                              aria-label={words.moveUp(row.name)}
                              disabled={index <= 0 || busy}
                              onClick={() =>
                                updateDraft(
                                  moveHoldReasonRow(loaded.draft, row.id, -1),
                                )
                              }
                            >
                              <Icon id="arrow-up" size={14} />
                            </button>
                            <button
                              type="button"
                              className="hum-btn hum-btn--secondary reason-move"
                              aria-label={words.moveDown(row.name)}
                              disabled={
                                index >= loaded.draft.length - 1 || busy
                              }
                              onClick={() =>
                                updateDraft(
                                  moveHoldReasonRow(loaded.draft, row.id, 1),
                                )
                              }
                            >
                              <Icon id="arrow-down" size={14} />
                            </button>
                            <button
                              type="button"
                              className="hum-btn hum-btn--secondary"
                              disabled={activeRows.length <= 1 || busy}
                              onClick={() =>
                                updateDraft(
                                  toggleHoldReasonRetired(loaded.draft, row.id),
                                )
                              }
                            >
                              {words.retire}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>

                {retiredRows.length > 0 ? (
                  <section className="form-panel">
                    <h2>{words.retiredHeading}</h2>
                    <p className="ai-row-detail">{words.retiredNote}</p>
                    <ul className="reason-list">
                      {retiredRows.map((row) => (
                        <li key={row.id} className="reason-row is-retired">
                          <ReasonIcon row={row} />
                          <span className="reason-name">{row.name}</span>
                          <span className="reason-used">
                            {words.usedCount(row.used)}
                          </span>
                          <div className="reason-actions">
                            <button
                              type="button"
                              className="hum-btn hum-btn--secondary"
                              disabled={busy}
                              onClick={() =>
                                updateDraft(
                                  toggleHoldReasonRetired(loaded.draft, row.id),
                                )
                              }
                            >
                              {words.restore}
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </>
            )}
          </div>
        </div>
        <SettingsFoot
          words={words}
          dirty={dirty}
          saving={busy}
          blocked={
            !online ? noConnection : renaming ? words.finishName : undefined
          }
          stale={phase === "stale" ? (errorText ?? undefined) : undefined}
          wrong={phase === "idle" ? (errorText ?? undefined) : undefined}
          failed={phase === "error" ? (errorText ?? undefined) : undefined}
          onSave={() => void save()}
          onDiscard={discard}
        >
          {phase === "stale" && errorText ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={fetchList}
            >
              {words.reload}
            </button>
          ) : null}
        </SettingsFoot>
      </main>
    </>
  );
}

function ReasonIcon({ row }: { row: HoldReasonDraftRow }) {
  return (
    <span className="reason-icon" aria-hidden="true">
      <Icon id={holdReasonIconOf(draftRowReason(row))} size={18} />
    </span>
  );
}
