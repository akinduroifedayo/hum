import { t } from "@hum/i18n/web";
import {
  type CriticalityLevel,
  criticalityLevels,
  currentSite,
  type Priority,
  type PrioritySetting,
  priorities,
  type Session,
  type TargetUnit,
  type Urgency,
  urgencies,
  urgencyLabels,
  urgencyLines,
} from "@hum/session";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import { priorityCopy as words } from "../priority-copy.ts";
import {
  draftOfSetting,
  isDirty,
  type PriorityDraft,
  priorityFailureEffect,
  rebase,
  settingOfDraft,
  targetErrors,
  targetsSummary,
  withCell,
  withTarget,
} from "../priority-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed } from "../shell/States.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { type SettingsLinks, SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";
import { loadFailureBody } from "../states-model.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";

export interface PrioritySettingsPageProps {
  session: Session;
  organisation: string;
  api: WorkOrdersApi;
  online: boolean;
  layout: Layout;
  notify: (message: string, done?: boolean) => void;
  nav: SettingsLinks;
  /** Unsaved changes: the shell asks before anything leaves the page. */
  onDirty: (dirty: boolean) => void;
  /** The server refused: the person's roles changed; refresh the session. */
  onRefused: () => void;
}

type Load =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; saved: PrioritySetting; draft: PriorityDraft };

type Phase = "idle" | "saving" | "stale" | "offline" | "error";

/** Below 768px the matrix is one group per urgency; one widget per cell either way. */
const groupsQuery = "(width < 768px)";

function subscribeGroups(onChange: () => void) {
  const media = window.matchMedia(groupsQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function useUrgencyGroups(): boolean {
  return useSyncExternalStore(
    subscribeGroups,
    () => window.matchMedia(groupsQuery).matches,
  );
}

/**
 * Settings › Priority (#156, the #151 interim entry): the matrix page and a
 * separate Target finish times page, one draft across both. Mount per site.
 */
export function PrioritySettingsPage({
  session,
  organisation,
  api,
  online,
  layout,
  notify,
  nav,
  onDirty,
  onRefused,
}: PrioritySettingsPageProps) {
  const compact = layout === "compact";
  const site = currentSite(session);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [page, setPage] = useState<"table" | "targets">("table");
  const [tried, setTried] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [refused, setRefused] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerId = useId();
  const drawerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (drawerOpen) drawerRef.current?.querySelector("button")?.focus();
  }, [drawerOpen]);

  const loaded = load.kind === "loaded" ? load : null;
  const dirty = loaded ? isDirty(loaded.draft, loaded.saved) : false;
  useEffect(() => {
    onDirty(dirty);
    if (!dirty) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const refuse = useCallback(() => {
    setRefused(true);
    onRefused();
  }, [onRefused]);

  const fetchSetting = useCallback(() => {
    void api.prioritySetting(site.id).then((result) => {
      if (!live.current) return;
      if (result.ok)
        setLoad({
          kind: "loaded",
          saved: result.value,
          draft: draftOfSetting(result.value),
        });
      else if (priorityFailureEffect(result.error) === "refused") refuse();
      else setLoad({ kind: "failed" });
    });
  }, [api, site.id, refuse]);
  useEffect(fetchSetting, [fetchSetting]);

  const edit = (draft: PriorityDraft) =>
    setLoad((was) => (was.kind === "loaded" ? { ...was, draft } : was));

  const save = async () => {
    if (!loaded || phase === "saving") return;
    const setting = settingOfDraft(loaded.draft, loaded.saved.version);
    if (!setting) {
      setTried(true);
      setPage("targets");
      return;
    }
    setPhase("saving");
    const result = await api.savePrioritySetting(site.id, setting);
    if (!live.current) return;
    if (result.ok) {
      setLoad({
        kind: "loaded",
        saved: result.value,
        draft: draftOfSetting(result.value),
      });
      setTried(false);
      setPhase("idle");
      notify(words.saved(site.name), true);
      return;
    }
    const effect = priorityFailureEffect(result.error);
    if (effect === "refused") {
      setPhase("idle");
      refuse();
      return;
    }
    if (effect !== "stale") {
      setPhase(effect === "no_connection" ? "offline" : "error");
      return;
    }
    const latest = await api.prioritySetting(site.id);
    if (!live.current) return;
    if (!latest.ok) {
      setPhase("error");
      return;
    }
    setLoad({
      kind: "loaded",
      saved: latest.value,
      draft: rebase(loaded.draft, loaded.saved, latest.value),
    });
    setPhase("stale");
  };

  const discard = () => {
    if (!loaded) return;
    edit(draftOfSetting(loaded.saved));
    setTried(false);
    setPhase("idle");
  };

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
    const boundary = event.shiftKey ? first : last;
    if (document.activeElement !== boundary) return;
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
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
      current="priority"
      organisation={organisation}
      siteName={site.name}
      count={null}
      notify={notify}
      onPurchasing={navigate(nav.onPurchasing)}
      onSites={navigate(nav.onSites)}
      onAssetTypes={navigate(nav.onAssetTypes) ?? nav.onAssetTypes}
      onPeople={navigate(nav.onPeople)}
      onAudit={navigate(nav.onAudit)}
      onAi={navigate(nav.onAi)}
      onHoldReasons={navigate(nav.onHoldReasons)}
      onCloseOut={navigate(nav.onCloseOut)}
      onRequestLinks={navigate(nav.onRequestLinks)}
      onCrews={navigate(nav.onCrews)}
      onLabour={navigate(nav.onLabour)}
      onNotificationDefaults={navigate(nav.onNotificationDefaults)}
      onClose={compact ? closeDrawer : undefined}
    />
  );

  const errors = loaded && tried ? targetErrors(loaded.draft) : {};
  const busy = phase === "saving";
  const title = page === "table" ? words.priority : words.targetsTitle;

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
      <main className="shell-sheet sites-sheet ai-sheet">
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
              {page === "targets" ? (
                <>
                  <li>
                    <button
                      type="button"
                      className="ai-crumb"
                      onClick={() => setPage("table")}
                    >
                      {words.priority}
                    </button>
                  </li>
                  <li aria-current="page">{words.targetsTitle}</li>
                </>
              ) : (
                <li aria-current="page">{words.priority}</li>
              )}
            </ol>
          </nav>
        </header>
        <div className="sites-body ai-body">
          {refused ? (
            <div className="sites-banner" role="alert">
              <div>
                <p className="sites-banner-title">{words.refusedTitle}</p>
                <p>{words.refusedBody(site.name)}</p>
              </div>
            </div>
          ) : loaded && !online ? (
            <div className="sites-banner" role="status">
              <Icon id="wifi-off" size={16} />
              <div>
                <p className="sites-banner-title">{words.noConnection}</p>
                <p>{words.offlineBody}</p>
              </div>
            </div>
          ) : phase === "stale" ? (
            <div className="sites-banner" role="alert">
              <p>{words.staleBody}</p>
            </div>
          ) : null}
          <div className="sites-title">
            <h1 className="hum-type-title-page">{title}</h1>
            <p className="hum-type-body">{words.scope(site.name)}</p>
          </div>
          {refused ? null : load.kind === "failed" ? (
            <div className="ai-section">
              <LoadFailed
                title={words.loadFailed}
                body={
                  loadFailureBody(online) === "server"
                    ? statesCopy.serverBody
                    : words.loadOfflineBody
                }
                offline={!online}
                onRetry={() => {
                  setLoad({ kind: "loading" });
                  fetchSetting();
                }}
              />
            </div>
          ) : !loaded ? (
            <div
              className="ai-section pri-skeleton"
              role="status"
              aria-busy="true"
            >
              <span className="sr-only">{words.loading}</span>
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className="hum-skeleton" />
              ))}
            </div>
          ) : (
            <section className="ai-section">
              {page === "table" ? (
                <TablePage
                  draft={loaded.draft}
                  disabled={busy}
                  onEdit={edit}
                  onTargets={() => setPage("targets")}
                />
              ) : (
                <TargetsPage
                  draft={loaded.draft}
                  errors={errors}
                  disabled={busy}
                  onEdit={edit}
                />
              )}
              {phase === "offline" || phase === "error" ? (
                <p className="hum-field-error ai-inline-error" role="alert">
                  {phase === "offline" ? words.offlineBody : words.serverError}
                </p>
              ) : tried && Object.keys(errors).length > 0 ? (
                <p className="hum-field-error ai-inline-error" role="alert">
                  {words.fixTargets}
                </p>
              ) : null}
              <div className="ai-buttons pri-buttons">
                <button
                  type="button"
                  className="hum-btn hum-btn--primary"
                  aria-busy={busy}
                  disabled={!online || busy || !dirty}
                  onClick={() => void save()}
                >
                  {busy ? words.saving : words.saveChanges}
                </button>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={busy || !dirty}
                  onClick={discard}
                >
                  {words.discard}
                </button>
              </div>
            </section>
          )}
        </div>
      </main>
    </>
  );
}

function TablePage({
  draft,
  disabled,
  onEdit,
  onTargets,
}: {
  draft: PriorityDraft;
  disabled: boolean;
  onEdit: (draft: PriorityDraft) => void;
  onTargets: () => void;
}) {
  const groups = useUrgencyGroups();
  const cell = (urgency: Urgency, level: CriticalityLevel) => (
    <select
      className="hum-input pri-select"
      data-priority={draft.table[urgency][level]}
      aria-label={words.cellLabel(urgencyLabels[urgency], level)}
      value={draft.table[urgency][level]}
      disabled={disabled}
      onChange={(e) =>
        onEdit(
          withCell(draft, urgency, level, Number(e.target.value) as Priority),
        )
      }
    >
      {priorities.map((p) => (
        <option key={p} value={p}>
          {t("web.priority.PrioritySettingsPage.TablePage.cell", { p })}
        </option>
      ))}
    </select>
  );
  return (
    <>
      <p className="ai-row-detail pri-intro">{words.tableIntro}</p>
      {groups ? (
        <div className="pri-groups">
          {urgencies.map((urgency) => (
            <section key={urgency} className="pri-group">
              <h2 className="pri-group-name">{urgencyLabels[urgency]}</h2>
              <p className="ai-row-detail">{urgencyLines[urgency]}</p>
              <ul className="pri-group-rows">
                {criticalityLevels.map((level) => (
                  <li key={level} className="pri-group-row">
                    <span className="ai-row-label" aria-hidden="true">
                      {words.crit(level)}
                    </span>
                    {cell(urgency, level)}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <table className="pri-table">
          <thead>
            <tr>
              <th scope="col" className="pri-cell pri-col">
                {words.urgency}
              </th>
              {criticalityLevels.map((level) => (
                <th key={level} scope="col" className="pri-cell pri-col">
                  {words.crit(level)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {urgencies.map((urgency) => (
              <tr key={urgency}>
                <th scope="row" className="pri-cell">
                  <span className="pri-urgency">
                    <span className="ai-row-label">
                      {urgencyLabels[urgency]}
                    </span>
                    <span className="ai-row-detail">
                      {urgencyLines[urgency]}
                    </span>
                  </span>
                </th>
                {criticalityLevels.map((level) => (
                  <td key={level} className="pri-cell">
                    {cell(urgency, level)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button
        type="button"
        className="ai-row ai-section-link"
        onClick={onTargets}
      >
        <span className="ai-row-text">
          <span className="ai-row-label">{words.targetsRow}</span>
          <span className="ai-row-detail">{targetsSummary(draft)}</span>
        </span>
        <Icon id="chevron-right" size={14} />
      </button>
    </>
  );
}

function TargetsPage({
  draft,
  errors,
  disabled,
  onEdit,
}: {
  draft: PriorityDraft;
  errors: Partial<Record<Priority, string>>;
  disabled: boolean;
  onEdit: (draft: PriorityDraft) => void;
}) {
  return (
    <>
      <p className="ai-row-detail pri-intro">{words.targetsIntro}</p>
      <div className="pri-targets">
        {priorities.map((p) => (
          <Row key={p} label={words.finishWithin(p)} error={errors[p]}>
            {(control) => (
              <div className="pri-target">
                <input
                  {...control}
                  className="hum-input"
                  inputMode="numeric"
                  value={draft.targets[p].typed}
                  disabled={disabled}
                  onChange={(e) =>
                    onEdit(withTarget(draft, p, { typed: e.target.value }))
                  }
                />
                <select
                  className="hum-input"
                  aria-label={words.unit(p)}
                  value={draft.targets[p].unit}
                  disabled={disabled}
                  onChange={(e) =>
                    onEdit(
                      withTarget(draft, p, {
                        unit: e.target.value as TargetUnit,
                      }),
                    )
                  }
                >
                  <option value="hours">{words.hours}</option>
                  <option value="days">{words.days}</option>
                </select>
              </div>
            )}
          </Row>
        ))}
      </div>
    </>
  );
}

/** Asked before leaving Priority with unsaved changes. */
export function LeaveDialog({
  intro,
  checking,
  onStay,
  onLeave,
}: {
  /** Names the page being left and its site (leave-guard.ts `leaveIntro`). */
  intro: string;
  /** What Hum is checking before it leaves. Keep editing still cancels. */
  checking?: string;
  onStay: () => void;
  onLeave: () => void;
}) {
  return (
    <Modal
      width={480}
      className="at-confirm-sheet"
      title={words.leaveTitle}
      intro={intro}
      busy={false}
      onClose={onStay}
      onSubmit={(e) => {
        e.preventDefault();
        onLeave();
      }}
      body={null}
      note={checking ?? ""}
      actions={
        <>
          <button
            type="button"
            // biome-ignore lint/a11y/noAutofocus: the safe answer comes first (#768).
            autoFocus
            className="hum-btn hum-btn--secondary"
            onClick={onStay}
          >
            {words.keepEditing}
          </button>
          <button
            type="submit"
            className="hum-btn is-destructive"
            aria-busy={checking !== undefined || undefined}
            aria-disabled={checking !== undefined || undefined}
          >
            {words.leave}
          </button>
        </>
      }
    />
  );
}
