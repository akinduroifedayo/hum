import { currentSite, type Session } from "@hum/session";
import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { SheetNote } from "../auth/Field.tsx";
import { holdReasonsCopy as words } from "../hold-reasons-copy.ts";
import {
  addHoldReasonRow,
  draftOfHoldReasons,
  type HoldReasonDraftRow,
  holdReasonsDraftError,
  holdReasonsFailureMessage,
  isHoldReasonsDirty,
  moveHoldReasonRow,
  renameHoldReasonRow,
  toggleHoldReasonRetired,
  toHoldReasonsInput,
} from "../hold-reasons-model.ts";
import { Icon } from "../shell/Icon.tsx";
import type { Layout } from "../shell-model.ts";
import { SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { holdReasonIcon } from "../work-order-hold-model.ts";
import type { SiteHoldReasonsView, WorkOrdersApi } from "../work-orders-api.ts";

export interface HoldReasonsPageProps {
  session: Session;
  organisation: string;
  api: WorkOrdersApi;
  online: boolean;
  layout: Layout;
  notify: (message: string, done?: boolean) => void;
  nav: {
    onSites?: () => void;
    onPeople?: () => void;
    onAssetTypes: () => void;
    onAudit?: () => void;
    onAi?: () => void;
    onPriority?: () => void;
    onRequestLinks?: () => void;
    onCrews?: () => void;
  };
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
  const [phase, setPhase] = useState<Phase>("idle");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const nextTempId = useRef(1);
  const drawerId = useId();
  const addId = useId();
  const drawerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const live = useRef(true);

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
    onDirty(false);
  }, [api, site.id, onDirty, onRefused]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  const loaded = load.kind === "loaded" ? load : null;
  const dirty = loaded
    ? isHoldReasonsDirty(loaded.saved.reasons, loaded.draft)
    : false;

  const updateDraft = (next: HoldReasonDraftRow[]) => {
    if (!loaded) return;
    setLoad({ ...loaded, draft: next });
    onDirty(isHoldReasonsDirty(loaded.saved.reasons, next));
    if (errorText) setErrorText(null);
  };

  const addNew = (event: FormEvent) => {
    event.preventDefault();
    if (!loaded || !newName.trim()) return;
    const tempId = `new-${nextTempId.current++}`;
    updateDraft(addHoldReasonRow(loaded.draft, newName, tempId));
    setNewName("");
  };

  const save = async () => {
    if (!loaded || !online || phase === "saving") return;
    const problem = holdReasonsDraftError(loaded.draft);
    if (problem) {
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
    setPhase("idle");
    setErrorText(null);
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
      onSites={navigate(nav.onSites)}
      onAssetTypes={navigate(nav.onAssetTypes) ?? nav.onAssetTypes}
      onPeople={navigate(nav.onPeople)}
      onAudit={navigate(nav.onAudit)}
      onAi={navigate(nav.onAi)}
      onPriority={navigate(nav.onPriority)}
      onRequestLinks={navigate(nav.onRequestLinks)}
      onCrews={navigate(nav.onCrews)}
      onClose={compact ? closeDrawer : undefined}
    />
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
            aria-hidden={!drawerOpen}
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

      <main className="shell-sheet wo-settings-sheet" aria-label={words.title}>
        <div className="wo-settings-head">
          <div className="wo-settings-head-left">
            {compact ? (
              <button
                ref={triggerRef}
                type="button"
                className="hum-btn hum-btn--secondary"
                aria-expanded={drawerOpen}
                aria-controls={drawerId}
                onClick={() => setDrawerOpen(true)}
              >
                <Icon id="sidebar" size={16} />
                {sitesCopy.openSettingsTray}
              </button>
            ) : null}
            <div>
              <h1 className="hum-type-title-page">{words.title}</h1>
              <p className="wo-muted">{words.scope(site.name)}</p>
            </div>
          </div>
          {loaded ? (
            <div className="wo-settings-head-actions">
              {dirty ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={phase === "saving"}
                  onClick={discard}
                >
                  {words.discard}
                </button>
              ) : null}
              <button
                type="button"
                className="hum-btn hum-btn--primary"
                disabled={!dirty || !online || phase === "saving"}
                onClick={save}
              >
                {phase === "saving" ? words.saving : words.save}
              </button>
            </div>
          ) : null}
        </div>

        <div className="wo-settings-body">
          {!online ? (
            <SheetNote
              tone="neutral"
              icon="wifi-off"
              title="No connection"
              body={words.offlineNote}
            />
          ) : null}

          {errorText ? (
            <div className="wo-dialog-error" role="alert">
              <span>{errorText}</span>
              {phase === "stale" ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={fetchList}
                >
                  {words.reload}
                </button>
              ) : null}
            </div>
          ) : null}

          {load.kind === "loading" ? (
            <p className="wo-muted">Loading…</p>
          ) : load.kind === "failed" || !loaded ? (
            <div className="wo-empty">
              <h2 className="hum-type-title-section">
                {words.loadFailedTitle}
              </h2>
              <p className="wo-muted">{words.loadFailedBody}</p>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={fetchList}
              >
                {words.retry}
              </button>
            </div>
          ) : (
            <>
              <form className="wo-hold-add-form" onSubmit={addNew}>
                <label htmlFor={addId} className="wo-field-label">
                  {words.addLabel}
                </label>
                <div className="wo-hold-add-row">
                  <input
                    id={addId}
                    type="text"
                    className="hum-input wo-hold-add-input"
                    value={newName}
                    placeholder={words.addPlaceholder}
                    onChange={(e) => setNewName(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="hum-btn hum-btn--secondary"
                    disabled={!newName.trim() || phase === "saving"}
                  >
                    <Icon id="plus" size={15} />
                    {words.addButton}
                  </button>
                </div>
              </form>

              <section className="wo-hold-settings-group">
                <h2 className="hum-type-title-section">
                  {words.activeHeading}
                </h2>
                <ul className="wo-hold-settings-list">
                  {activeRows.map((row) => {
                    const index = loaded.draft.findIndex(
                      (r) => r.id === row.id,
                    );
                    return (
                      <li key={row.id} className="wo-hold-settings-row">
                        <span
                          className="wo-hold-option-icon"
                          aria-hidden="true"
                        >
                          <Icon id={holdReasonIcon(row.key ?? "")} size={18} />
                        </span>
                        <input
                          type="text"
                          className="hum-input wo-hold-settings-input"
                          aria-label={row.name || words.addLabel}
                          value={row.name}
                          onChange={(e) =>
                            updateDraft(
                              renameHoldReasonRow(
                                loaded.draft,
                                row.id,
                                e.target.value,
                              ),
                            )
                          }
                        />
                        <span className="wo-muted wo-hold-used">
                          {words.usedCount(row.used)}
                        </span>
                        <div className="wo-hold-row-controls">
                          <button
                            type="button"
                            className="hum-btn hum-btn--secondary"
                            aria-label={words.moveUp(row.name)}
                            disabled={index <= 0}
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
                            className="hum-btn hum-btn--secondary"
                            aria-label={words.moveDown(row.name)}
                            disabled={index >= loaded.draft.length - 1}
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
                            disabled={activeRows.length <= 1}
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
                <section className="wo-hold-settings-group">
                  <h2 className="hum-type-title-section">
                    {words.retiredHeading}
                  </h2>
                  <p className="wo-muted">{words.retiredNote}</p>
                  <ul className="wo-hold-settings-list">
                    {retiredRows.map((row) => (
                      <li
                        key={row.id}
                        className="wo-hold-settings-row is-retired"
                      >
                        <span
                          className="wo-hold-option-icon"
                          aria-hidden="true"
                        >
                          <Icon id={holdReasonIcon(row.key ?? "")} size={18} />
                        </span>
                        <span className="wo-hold-retired-name">{row.name}</span>
                        <span className="wo-muted wo-hold-used">
                          {words.usedCount(row.used)}
                        </span>
                        <button
                          type="button"
                          className="hum-btn hum-btn--secondary"
                          onClick={() =>
                            updateDraft(
                              toggleHoldReasonRetired(loaded.draft, row.id),
                            )
                          }
                        >
                          {words.restore}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </>
          )}
        </div>
      </main>
    </>
  );
}
