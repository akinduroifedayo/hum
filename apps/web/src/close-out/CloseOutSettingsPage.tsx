import { t } from "@hum/i18n/web";
import {
  type CloseOutSetting,
  componentOffered,
  currentSite,
  MAX_COMPONENTS,
  pickLists,
  type Session,
  unknownCauseLabel,
  type WorkType,
  workTypeLabels,
  workTypes,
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
import { Checkbox } from "@/checkbox.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { AiSwitch } from "../ai/AiSettingsPage.tsx";
import { SheetNote } from "../auth/Field.tsx";
import { closeOutSettingsCopy as words } from "../close-out-settings-copy.ts";
import {
  addPick,
  draftOfSetting,
  hasRoom,
  isSettingDirty,
  listCountLine,
  MAX_CHOICES,
  mayRestore,
  movePick,
  type PickRowDraft,
  renamePick,
  requiredRows,
  resetRules,
  rulesAreDefault,
  type SettingDraft,
  type SettingList,
  setCloseAutomatically,
  settingDraftError,
  settingFailureMessage,
  splitRows,
  toggleRequired,
  toggleRetired,
  toSettingInput,
} from "../close-out-settings-model.ts";
import { onChoice } from "../segments.ts";
import { SettingsFoot } from "../settings/SettingsFoot.tsx";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, SkeletonLines } from "../shell/States.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { type SettingsLinks, SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";

export interface CloseOutSettingsPageProps {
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
  | { kind: "loaded"; saved: CloseOutSetting; draft: SettingDraft };

type Phase = "idle" | "saving" | "stale" | "error";

/**
 * Settings › Close-out (#162; DESIGN #151 Close-out row): per work type,
 * the fields Complete waits for, Close automatically, and the site's
 * Problem, Cause and Remedy lists (WO rule 23). Choices are retired, never
 * removed, and Other is always last. Saved whole with the version check.
 */
export function CloseOutSettingsPage({
  session,
  organisation,
  api,
  online,
  layout,
  notify,
  nav,
  onDirty,
  onRefused,
}: CloseOutSettingsPageProps) {
  const compact = layout === "compact";
  const site = currentSite(session);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [type, setType] = useState<WorkType>("breakdown");
  const [phase, setPhase] = useState<Phase>("idle");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [renaming, setRenaming] = useState<{
    which: SettingList;
    id: string;
    name: string;
  } | null>(null);
  const [adding, setAdding] = useState<Record<SettingList, string>>({
    problem: "",
    cause: "",
    remedy: "",
    component: "",
  });
  const nextTempId = useRef(1);
  const drawerId = useId();
  const baseId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const renameRef = useRef<HTMLInputElement>(null);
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

  const fetchSetting = useCallback(async () => {
    setLoad({ kind: "loading" });
    setPhase("idle");
    setErrorText(null);
    setRenaming(null);
    const result = await api.closeOutSetting(site.id);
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
      draft: draftOfSetting(result.value),
    });
  }, [api, site.id, onRefused]);

  useEffect(() => {
    void fetchSetting();
  }, [fetchSetting]);

  const loaded = load.kind === "loaded" ? load : null;
  const dirty = loaded ? isSettingDirty(loaded.saved, loaded.draft) : false;
  const typedNew = Object.values(adding).some((name) => name.trim() !== "");
  useEffect(() => {
    onDirty(dirty || renaming !== null || typedNew);
  }, [dirty, renaming, typedNew, onDirty]);

  const update = (next: SettingDraft) => {
    if (!loaded) return;
    setLoad({ ...loaded, draft: next });
    if (errorText && phase !== "stale") setErrorText(null);
  };

  const save = async () => {
    if (!loaded || !online || renaming) return;
    if (phase === "saving" || phase === "stale") return;
    const problem = settingDraftError(loaded.draft, loaded.saved);
    if (problem) {
      setPhase("idle");
      setErrorText(problem);
      return;
    }
    setPhase("saving");
    setErrorText(null);
    const result = await api.saveCloseOutSetting(
      site.id,
      toSettingInput(loaded.saved.version, loaded.draft),
    );
    if (!live.current) return;
    if (result.ok) {
      setLoad({
        kind: "loaded",
        saved: result.value,
        draft: draftOfSetting(result.value),
      });
      onDirty(false);
      setPhase("idle");
      notify(words.savedToast(site.name), true);
      return;
    }
    const err = result.error;
    if (err.error === "role_refused") {
      setPhase("idle");
      onRefused();
      return;
    }
    setPhase(err.error === "closeout_setting_changed" ? "stale" : "error");
    setErrorText(
      settingFailureMessage(
        err.error === "no_connection"
          ? "offline"
          : err.error === "server_error"
            ? "other"
            : err,
      ),
    );
  };

  const discard = () => {
    if (!loaded) return;
    setLoad({ ...loaded, draft: draftOfSetting(loaded.saved) });
    onDirty(false);
    setRenaming(null);
    // The setting is still older than the server's: the way to reload stays.
    if (phase === "stale") return;
    setPhase("idle");
    setErrorText(null);
  };

  const renameButtonId = (which: SettingList, id: string) =>
    `${baseId}-${which}-${id}-rename`;
  const closeRename = () => {
    if (renaming)
      focusAfterRename.current = renameButtonId(renaming.which, renaming.id);
    setRenaming(null);
  };
  const keepRename = () => {
    if (!loaded || !renaming?.name.trim()) return;
    update(
      renamePick(
        loaded.draft,
        type,
        renaming.which,
        renaming.id,
        renaming.name,
      ),
    );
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

  const addTo = (which: SettingList) => (event: FormEvent) => {
    event.preventDefault();
    if (!loaded || !adding[which].trim()) return;
    update(
      addPick(
        loaded.draft,
        type,
        which,
        adding[which],
        `new-${nextTempId.current++}`,
      ),
    );
    setAdding({ ...adding, [which]: "" });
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
      current="close-out"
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
      onAi={navigate(nav.onAi)}
      onPriority={navigate(nav.onPriority)}
      onHoldReasons={navigate(nav.onHoldReasons)}
      onRequestLinks={navigate(nav.onRequestLinks)}
      onCrews={navigate(nav.onCrews)}
      onLabour={navigate(nav.onLabour)}
      onNotificationDefaults={navigate(nav.onNotificationDefaults)}
      onClose={compact ? closeDrawer : undefined}
    />
  );

  const busy = phase === "saving";
  const noConnection = t(
    "web.close-out.CloseOutSettingsPage.CloseOutSettingsPage.title",
  );
  const typeDraft = loaded?.draft[type] ?? null;

  const listGroup = (which: SettingList, rows: PickRowDraft[]) => {
    const { live: liveRows, retired } = splitRows(rows);
    const room = hasRoom(rows, which);
    const count = listCountLine(rows, which);
    const addId = `${baseId}-${which}-add`;
    const headingId = `${baseId}-${which}-heading`;
    const row = (r: PickRowDraft, index: number) => {
      if (renaming?.which === which && renaming.id === r.id)
        return (
          <li key={r.id} className="reason-row">
            <input
              ref={renameRef}
              type="text"
              className="hum-input reason-name"
              aria-label={words.renameLabel(r.name)}
              value={renaming.name}
              onChange={(e) =>
                setRenaming({ which, id: r.id, name: e.target.value })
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
        <li
          key={r.id}
          className={`reason-row${r.retired ? " is-retired" : ""}`}
        >
          <span className="reason-name">{r.name}</span>
          <div className="reason-actions">
            {r.retired ? null : (
              <>
                <button
                  id={renameButtonId(which, r.id)}
                  type="button"
                  className="ai-text-button"
                  aria-label={words.renameLabel(r.name)}
                  disabled={renaming !== null || busy}
                  onClick={() => setRenaming({ which, id: r.id, name: r.name })}
                >
                  {words.rename}
                </button>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary reason-move"
                  aria-label={words.moveUp(r.name)}
                  disabled={index <= 0 || renaming !== null || busy}
                  onClick={() =>
                    loaded &&
                    update(movePick(loaded.draft, type, which, r.id, -1))
                  }
                >
                  <Icon id="arrow-up" size={14} />
                </button>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary reason-move"
                  aria-label={words.moveDown(r.name)}
                  disabled={
                    index >= liveRows.length - 1 || renaming !== null || busy
                  }
                  onClick={() =>
                    loaded &&
                    update(movePick(loaded.draft, type, which, r.id, 1))
                  }
                >
                  <Icon id="arrow-down" size={14} />
                </button>
              </>
            )}
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              aria-label={
                r.retired
                  ? words.restoreLabel(r.name)
                  : words.retireLabel(r.name)
              }
              disabled={
                busy ||
                renaming !== null ||
                (r.retired && !mayRestore(rows, which))
              }
              onClick={() =>
                loaded && update(toggleRetired(loaded.draft, type, which, r.id))
              }
            >
              {r.retired ? words.restore : words.retire}
            </button>
          </div>
        </li>
      );
    };
    return (
      <section key={which} className="form-panel" aria-labelledby={headingId}>
        <div className="form-panel-head">
          <h2 id={headingId}>{words.listHeading[which]}</h2>
          {count ? <p>{count}</p> : null}
        </div>
        {which === "component" ? (
          <p className="ai-row-detail">{words.componentHelp}</p>
        ) : null}
        <ul className="reason-list">
          {liveRows.map(row)}
          {which === "cause" ? (
            <li className="reason-row is-retired">
              <span className="reason-name">{unknownCauseLabel()}</span>
              <span className="reason-used">{words.unknownHelp}</span>
            </li>
          ) : null}
          {which === "component" ? null : (
            <li className="reason-row is-retired">
              <span className="reason-name">{words.otherRow}</span>
              <span className="reason-used">{words.otherHelp}</span>
            </li>
          )}
        </ul>
        <form className="reason-add" onSubmit={addTo(which)}>
          <label htmlFor={addId} className="hum-label">
            {words.addLabel[which]}
          </label>
          <div className="reason-add-row">
            <input
              id={addId}
              type="text"
              className="hum-input"
              value={adding[which]}
              placeholder={words.addPlaceholder[which]}
              disabled={!room || busy}
              aria-describedby={room ? undefined : `${addId}-full`}
              onChange={(e) =>
                setAdding({ ...adding, [which]: e.target.value })
              }
            />
            <button
              type="submit"
              className="hum-btn hum-btn--secondary"
              disabled={!room || !adding[which].trim() || busy}
            >
              <Icon id="plus" size={16} />
              {words.add}
            </button>
          </div>
          {room ? null : (
            <p id={`${addId}-full`} className="hum-field-help">
              {which === "component"
                ? words.componentFull(MAX_COMPONENTS)
                : words.listFull(MAX_CHOICES)}
            </p>
          )}
        </form>
        {retired.length > 0 ? (
          <>
            <p className="ai-row-detail">{words.retiredNote}</p>
            <ul className="reason-list">{retired.map(row)}</ul>
          </>
        ) : null}
      </section>
    );
  };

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
                <h2>{words.requiredHeading}</h2>
                <SkeletonLines label={words.loadingLabel} />
              </section>
            ) : load.kind === "failed" || !loaded || !typeDraft ? (
              <div className="form-panel">
                <LoadFailed
                  title={words.loadFailedTitle}
                  body={online ? statesCopy.serverBody : words.loadOfflineBody}
                  offline={!online}
                  onRetry={fetchSetting}
                />
              </div>
            ) : (
              <>
                <SegmentedControl
                  className="cos-types"
                  aria-label={words.workTypes}
                  isDisabled={renaming !== null}
                  selectedKeys={[type]}
                  onSelectionChange={onChoice<(typeof workTypes)[number]>(
                    setType,
                  )}
                >
                  {workTypes.map((t) => (
                    <SegmentedControlItem key={t} id={t}>
                      {workTypeLabels[t]}
                    </SegmentedControlItem>
                  ))}
                </SegmentedControl>

                <section
                  className="form-panel"
                  aria-labelledby={`${baseId}-required`}
                >
                  <div className="form-panel-head">
                    <h2 id={`${baseId}-required`}>{words.requiredHeading}</h2>
                    {rulesAreDefault(loaded.draft, type) ? (
                      <p>{words.humDefault}</p>
                    ) : (
                      <p>
                        {words.changed}{" "}
                        <button
                          type="button"
                          className="ai-text-button"
                          aria-label={words.resetLabel(workTypeLabels[type])}
                          disabled={busy || renaming !== null}
                          onClick={() => update(resetRules(loaded.draft, type))}
                        >
                          {words.reset}
                        </button>
                      </p>
                    )}
                  </div>
                  <p className="ai-row-detail">{words.requiredHelp}</p>
                  <fieldset className="cos-checks">
                    <legend className="sr-only">{words.requiredHeading}</legend>
                    {requiredRows(typeDraft).map((r) => (
                      <Checkbox
                        key={r.field}
                        className="cos-check"
                        isSelected={r.on}
                        isDisabled={busy}
                        onChange={() =>
                          update(toggleRequired(loaded.draft, type, r.field))
                        }
                      >
                        {r.label}
                      </Checkbox>
                    ))}
                  </fieldset>
                  <div className="ai-row ai-switch-row">
                    <div className="ai-row-text">
                      <span className="ai-row-label">
                        {words.closeAutomatically}
                      </span>
                      <span
                        className="ai-row-detail"
                        id={`${baseId}-auto-detail`}
                      >
                        {words.closeAutomaticallyHelp}
                      </span>
                      <span
                        className="ai-row-detail"
                        id={`${baseId}-auto-later`}
                      >
                        {words.closeAutomaticallyLater}
                      </span>
                    </div>
                    <div className="ai-lane">
                      <AiSwitch
                        label={`${workTypeLabels[type]}: ${words.closeAutomatically}`}
                        describedBy={`${baseId}-auto-detail ${baseId}-auto-later`}
                        checked={typeDraft.close_automatically}
                        disabled={busy}
                        onChange={(on) =>
                          update(setCloseAutomatically(loaded.draft, type, on))
                        }
                      />
                    </div>
                  </div>
                </section>

                {pickLists.map((which) =>
                  listGroup(which, typeDraft.lists[which]),
                )}
                {componentOffered(type)
                  ? listGroup("component", loaded.draft.components)
                  : null}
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
          {phase === "stale" ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={fetchSetting}
            >
              {words.reload}
            </button>
          ) : null}
        </SettingsFoot>
      </main>
    </>
  );
}
