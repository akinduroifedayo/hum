import {
  AI_FEATURES,
  AI_MODE_LABELS,
  type AiFeature,
  type AiMode,
  type AiSettingsView,
  type AiSetupMode,
  afterFeatureSave,
  aiChoices,
  aiFeatureRows,
  aiOverviewCopy,
  aiSummary,
  currentSite,
  isAiSetupMode,
  pmDraftReviewCopy,
  type Session,
  siteToggleRequest,
} from "@hum/session";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { keepArrowKeys, Radio, RadioGroup } from "@/radio.tsx";
import { Switch } from "@/switch.tsx";
import type { AiApi } from "../ai-api.ts";
import { aiCopy } from "../ai-copy.ts";
import {
  type AiFailure,
  type AiLoad,
  aiFailureEffect,
  aiFeatureDirty,
  aiModeRows,
  aiSetupDirty,
  aiSetupReducer,
  initialAiSetup,
  maySaveSetup,
  savedSecretLine,
  setupRequest,
} from "../ai-model.ts";
import { Field, PasswordInput, SheetNote } from "../auth/Field.tsx";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, TryAgain } from "../shell/States.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { type SettingsLinks, SettingsTray } from "../sites/SitesPage.tsx";
import type { SitesApi } from "../sites-api.ts";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";
import { loadFailureBody } from "../states-model.ts";
import {
  type AiAcceptanceLoad,
  AiFeaturesReadOnly,
  KeptLines,
  keptRow,
  useAiAcceptance,
} from "./AiAcceptance.tsx";
import { RecordingSettings } from "./RecordingSettings.tsx";

const skeletonRows = [0, 1, 2, 3, 4, 5];

export interface AiSettingsPageProps {
  session: Session;
  organisation: string;
  api: AiApi;
  /** Recording retention and site language save through the sites API (#165). */
  sitesApi: SitesApi;
  online: boolean;
  layout: Layout;
  notify: (message: string, done?: boolean) => void;
  clearNotice: () => void;
  nav: SettingsLinks;
  /** An unsaved setup, feature sheet or recording rows; the Shell asks before leaving (#669). */
  onDirty: (dirty: boolean) => void;
  onSignedOut: () => void;
  /** The server refused: the person's roles changed; refresh the session. */
  onRefused: () => void;
  /** False for a Manager: the Features list as text, with no switch (#525). */
  mayEdit?: boolean;
  acceptanceApi?: Parameters<typeof useAiAcceptance>[0]["api"];
}

/** Settings › AI for the open site (#164). Mount it per site so no answer crosses sites. */
export function AiSettingsPage({
  session,
  organisation,
  api,
  sitesApi,
  online,
  layout,
  notify,
  clearNotice,
  nav,
  onDirty,
  onSignedOut,
  onRefused,
  mayEdit = true,
  acceptanceApi,
}: AiSettingsPageProps) {
  const compact = layout === "compact";
  const site = currentSite(session);
  const [load, setLoad] = useState<AiLoad>({ kind: "loading" });
  const [refused, setRefused] = useState(false);
  const [setup, setSetup] = useState(false);
  const [feature, setFeature] = useState<AiFeature | null>(null);
  const [pending, setPending] = useState<AiFeature | "site" | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [setupDirty, setSetupDirty] = useState(false);
  const [featureDirty, setFeatureDirty] = useState(false);
  const [recordingsDirty, setRecordingsDirty] = useState(false);
  const dirty = setupDirty || featureDirty || recordingsDirty;
  useEffect(() => {
    onDirty(dirty);
    if (!dirty) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const drawerId = useId();
  const overviewId = useId();
  const drawerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<string>(null);
  const requestNumber = useRef(0);
  const live = useRef(true);
  useLayoutEffect(() => {
    if (drawerOpen) drawerRef.current?.querySelector("button")?.focus();
  }, [drawerOpen]);
  useLayoutEffect(() => {
    if (setup || feature || !returnTo.current) return;
    document.getElementById(returnTo.current)?.focus();
    returnTo.current = null;
  }, [setup, feature]);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const onFailure = useCallback(
    (failure: AiFailure) => {
      const effect = aiFailureEffect(failure);
      if (effect === "signed_out") onSignedOut();
      else if (effect === "refused") {
        setRefused(true);
        onRefused();
      }
      return effect;
    },
    [onSignedOut, onRefused],
  );

  const fetchView = useCallback(() => {
    const request = ++requestNumber.current;
    api.settings(site.id).then((result) => {
      if (!live.current || request !== requestNumber.current) return;
      if (result.ok) {
        if (result.value.site_id === site.id)
          setLoad({ kind: "loaded", view: result.value });
        return;
      }
      onFailure(result.error);
      setLoad((was) => (was.kind === "loaded" ? was : { kind: "failed" }));
    });
  }, [api, site.id, onFailure]);
  useEffect(() => {
    if (mayEdit) fetchView();
  }, [fetchView, mayEdit]);
  const acceptanceRefused = useCallback(() => {
    setRefused(true);
    onRefused();
  }, [onRefused]);
  const acceptance = useAiAcceptance({
    siteId: site.id,
    onSignedOut,
    onRefused: acceptanceRefused,
    api: acceptanceApi,
  });

  const view = load.kind === "loaded" && !refused ? load.view : null;
  const accept = useCallback(
    (next: AiSettingsView) => {
      if (live.current && next.site_id === site.id) {
        requestNumber.current++;
        setLoad({ kind: "loaded", view: next });
      }
    },
    [site.id],
  );

  const closeDetail = () => {
    setSetup(false);
    setFeature(null);
    setFailed(null);
  };
  const handleFailure = (failure: AiFailure) => {
    const effect = onFailure(failure);
    if (effect === "no_connection") setFailed(aiCopy.offlineBody);
    else if (effect === "stale") {
      setFailed(aiCopy.staleBody);
      fetchView();
    } else if (effect === "error") setFailed(aiCopy.serverError);
  };
  const toggle = async (feature: AiFeature, on: boolean, label: string) => {
    setPending(feature);
    setFailed(null);
    const result = await api.setFeature(site.id, feature, on);
    if (!live.current) return false;
    setPending(null);
    if (!result.ok) {
      handleFailure(result.error);
      return false;
    }
    accept(afterFeatureSave(view, result.value));
    notify(aiCopy.featureSaved(label, on), true);
    return true;
  };
  const toggleSite = async (on: boolean, trigger: HTMLElement) => {
    if (!view) return;
    const request = siteToggleRequest(view, on);
    if (!request) {
      returnTo.current = trigger.id;
      setSetup(true);
      return;
    }
    setPending("site");
    setFailed(null);
    const result = await api.setProvider(site.id, request);
    if (!live.current) return;
    setPending(null);
    if (!result.ok) {
      handleFailure(result.error);
      return;
    }
    accept(result.value);
    notify(aiCopy.siteChanged(on), true);
    if (on) fetchView();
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
      current="ai"
      organisation={organisation}
      siteName={site.name}
      count={null}
      notify={notify}
      onPurchasing={navigate(nav.onPurchasing)}
      onSites={navigate(nav.onSites)}
      onAssetTypes={navigate(nav.onAssetTypes) ?? nav.onAssetTypes}
      onPeople={navigate(nav.onPeople)}
      onAudit={navigate(nav.onAudit)}
      onPriority={navigate(nav.onPriority)}
      onHoldReasons={navigate(nav.onHoldReasons)}
      onCloseOut={navigate(nav.onCloseOut)}
      onRequestLinks={navigate(nav.onRequestLinks)}
      onCrews={navigate(nav.onCrews)}
      onLabour={navigate(nav.onLabour)}
      onNotificationDefaults={navigate(nav.onNotificationDefaults)}
      onClose={compact ? closeDrawer : undefined}
    />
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
              {(setup || feature) && view ? (
                <>
                  <li>
                    <button
                      type="button"
                      className="ai-crumb"
                      onClick={closeDetail}
                    >
                      {aiCopy.ai}
                    </button>
                  </li>
                  <li aria-current="page">
                    {feature
                      ? AI_FEATURES[feature].label
                      : aiCopy.providerSetup}
                  </li>
                </>
              ) : (
                <li aria-current="page">{aiCopy.ai}</li>
              )}
            </ol>
          </nav>
        </header>
        <div className="sites-body ai-body">
          {refused ? (
            <div className="sites-banner" role="alert">
              <div>
                <p className="sites-banner-title">{aiCopy.refusedTitle}</p>
                <p>{aiCopy.refusedBody(site.name)}</p>
              </div>
            </div>
          ) : view && !online && !setup ? (
            <div className="sites-banner" role="status">
              <Icon id="wifi-off" size={16} />
              <div>
                <p className="sites-banner-title">{aiCopy.noConnection}</p>
                <p>{aiCopy.offlineBody}</p>
              </div>
            </div>
          ) : null}
          {refused ? null : !mayEdit ? (
            <AiFeaturesReadOnly
              siteName={site.name}
              online={online}
              load={acceptance.load}
              onRetry={acceptance.retry}
            />
          ) : load.kind === "failed" && !view ? (
            <div className="sites-failed ai-failed">
              <LoadFailed
                title={aiCopy.loadFailed}
                body={
                  loadFailureBody(online) === "server"
                    ? statesCopy.serverBody
                    : aiCopy.loadOfflineBody
                }
                offline={!online}
                onRetry={() => {
                  setLoad({ kind: "loading" });
                  fetchView();
                }}
              />
            </div>
          ) : setup && view ? (
            <ProviderSetup
              key={view.site_id}
              view={view}
              siteId={site.id}
              siteName={site.name}
              api={api}
              online={online}
              notify={notify}
              clearNotice={clearNotice}
              onSaved={accept}
              onReload={fetchView}
              onFailure={onFailure}
              onBack={closeDetail}
              onDirty={setSetupDirty}
            />
          ) : feature && view ? (
            <FeatureSetting
              key={feature}
              feature={feature}
              view={view}
              failed={failed}
              disabled={!online || pending !== null}
              onBack={closeDetail}
              onDirty={setFeatureDirty}
              onSave={async (on) => {
                if (await toggle(feature, on, AI_FEATURES[feature].label))
                  closeDetail();
              }}
            />
          ) : (
            <>
              <Overview
                id={overviewId}
                view={view}
                siteName={site.name}
                acceptance={acceptance.load}
                online={online}
                pending={pending}
                failed={failed}
                onChange={(trigger) => {
                  returnTo.current = trigger.id;
                  clearNotice();
                  setSetup(true);
                }}
                onFeature={(feature, trigger) => {
                  returnTo.current = trigger.id;
                  setFailed(null);
                  setFeature(feature);
                }}
                onSiteToggle={toggleSite}
                onRetry={fetchView}
                onToggle={toggle}
              />
              <RecordingSettings
                sitesApi={sitesApi}
                siteId={site.id}
                siteName={site.name}
                online={online}
                notify={notify}
                onRefused={() => {
                  setRefused(true);
                  onRefused();
                }}
                onSignedOut={onSignedOut}
                onDirty={setRecordingsDirty}
              />
            </>
          )}
        </div>
      </main>
    </>
  );
}

export function AiSwitch({
  id,
  label,
  describedBy,
  checked,
  disabled,
  busy,
  onChange,
}: {
  id?: string;
  label: string;
  describedBy?: string;
  checked: boolean;
  disabled: boolean;
  busy?: boolean;
  onChange: (on: boolean, trigger: HTMLInputElement) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Switch
      id={id}
      inputRef={input}
      aria-label={label}
      aria-describedby={describedBy}
      isBusy={busy}
      isSelected={checked}
      isDisabled={disabled}
      onChange={(on) => {
        if (input.current) onChange(on, input.current);
      }}
    />
  );
}

function Overview({
  id,
  view,
  siteName,
  acceptance,
  online,
  pending,
  failed,
  onChange,
  onFeature,
  onSiteToggle,
  onRetry,
  onToggle,
}: {
  id: string;
  view: AiSettingsView | null;
  siteName: string;
  acceptance: AiAcceptanceLoad;
  online: boolean;
  pending: AiFeature | "site" | null;
  failed: string | null;
  onChange: (trigger: HTMLElement) => void;
  onFeature: (feature: AiFeature, trigger: HTMLElement) => void;
  onSiteToggle: (on: boolean, trigger: HTMLElement) => void;
  onRetry: () => void;
  onToggle: (feature: AiFeature, on: boolean, label: string) => void;
}) {
  const summary = view ? aiSummary(view) : null;
  const current = view?.status.kind;
  const disabled = !online || pending !== null;
  const title =
    current === "unavailable"
      ? aiCopy.unavailableTitle
      : current === "off"
        ? aiCopy.offTitle
        : aiCopy.onTitle;
  return (
    <>
      <div className="sites-title">
        <h1 className="hum-type-title-page">{aiCopy.ai}</h1>
      </div>
      <section
        className="ai-section ai-overview"
        aria-busy={!view}
        aria-label={view ? undefined : aiCopy.loading}
      >
        {summary ? (
          <div className={`ai-banner is-${current}`} role="status">
            {current === "off" ? <Icon id="info" size={16} /> : null}
            <strong>{title}</strong>
            <span>{summary.note ?? aiOverviewCopy.manualWork}</span>
          </div>
        ) : null}
        <div className="ai-settings-grid">
          <div>
            <h2 className="ai-group">{aiCopy.providerGroup}</h2>
            <div className="ai-row">
              <span className="ai-row-label">{aiCopy.atSite}</span>
              <div className="ai-lane">
                {view ? (
                  <AiSwitch
                    id={`${id}-site`}
                    label={aiCopy.atSite}
                    checked={view.mode !== "off"}
                    disabled={disabled}
                    busy={pending === "site"}
                    onChange={onSiteToggle}
                  />
                ) : (
                  <span className="hum-skeleton is-switch" />
                )}
              </div>
            </div>
            <div className="ai-row">
              <div className="ai-row-text">
                <span className="ai-row-label">{aiCopy.provider}</span>
                <span className="ai-row-detail">{aiCopy.noTraining}</span>
              </div>
              <div className="ai-lane ai-provider-value">
                {summary ? (
                  <span>
                    {summary.provider}
                    {summary.hasProvider
                      ? ` · ${view?.mode === "on" ? aiOverviewCopy.humManaged : summary.mode}`
                      : ""}
                  </span>
                ) : (
                  <span className="hum-skeleton" style={{ width: 120 }} />
                )}
              </div>
            </div>
            {view ? (
              <button
                id={`${id}-provider`}
                type="button"
                className="ai-row ai-section-link"
                disabled={pending !== null}
                onClick={(event) => onChange(event.currentTarget)}
              >
                <span className="ai-row-text">
                  <span className="ai-row-label">
                    {aiCopy.providerSetupRow}
                  </span>
                  <span className="ai-row-detail">
                    {aiCopy.providerOptions}
                  </span>
                </span>
                <Icon id="chevron-right" size={14} />
              </button>
            ) : null}
            {current === "unavailable" ? (
              <div className="ai-retry">
                <TryAgain disabled={disabled} onClick={onRetry} />
              </div>
            ) : null}
            {failed ? (
              <p className="hum-field-error ai-inline-error" role="alert">
                {failed}
              </p>
            ) : null}
          </div>
          <div>
            <h2 className="ai-group">{aiCopy.features}</h2>
            {view?.mode === "off" && (
              <p className="ai-row-detail">{aiOverviewCopy.sendsNothingSite}</p>
            )}
            {Array.isArray(acceptance) ? (
              <p className="ai-row-detail ai-acceptance-note">
                {pmDraftReviewCopy.acceptanceNote(siteName)}
              </p>
            ) : null}
            <ul className="ai-features">
              {view
                ? aiFeatureRows(view).map((row) => (
                    <li key={row.feature} className="ai-row ai-switch-row">
                      <button
                        id={`${id}-${row.feature}`}
                        className="ai-row-text ai-row-link"
                        type="button"
                        onClick={(event) =>
                          onFeature(row.feature, event.currentTarget)
                        }
                      >
                        <span className="ai-row-label">
                          {row.label} <Icon id="chevron-right" size={14} />
                        </span>
                        <span
                          className={
                            view.mode === "off" ? "sr-only" : "ai-row-detail"
                          }
                          id={`ai-${row.feature}-detail`}
                        >
                          {row.detail}
                        </span>
                        <KeptLines row={keptRow(acceptance, row.feature)} />
                      </button>
                      <div className="ai-lane">
                        <AiSwitch
                          label={row.label}
                          describedBy={`ai-${row.feature}-detail`}
                          checked={row.on}
                          busy={pending === row.feature}
                          disabled={disabled || !row.editable}
                          onChange={(on) =>
                            onToggle(row.feature, on, row.label)
                          }
                        />
                      </div>
                    </li>
                  ))
                : skeletonRows.map((i) => (
                    <li
                      key={i}
                      className="ai-row is-skeleton"
                      aria-hidden="true"
                    >
                      <span className="ai-row-text">
                        <span className="hum-skeleton" style={{ width: 140 }} />
                        <span className="hum-skeleton" style={{ width: 210 }} />
                      </span>
                      <span className="hum-skeleton is-switch" />
                    </li>
                  ))}
            </ul>
          </div>
        </div>
      </section>
    </>
  );
}

function FeatureSetting({
  feature,
  view,
  failed,
  disabled,
  onBack,
  onSave,
  onDirty,
}: {
  feature: AiFeature;
  view: AiSettingsView;
  failed: string | null;
  disabled: boolean;
  onBack: () => void;
  onSave: (on: boolean) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const { label, sends } = AI_FEATURES[feature];
  const [on, setOn] = useState(view.features[feature]);
  const dirty = aiFeatureDirty(view, feature, on);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const provider =
    view.status.kind === "ready" ? view.status.provider.label : null;
  const siteDisabled = view.mode === "off";
  const toggleLabel = aiCopy.useFeature[feature];
  return (
    <>
      <div className="sites-title">
        <h1 className="hum-type-title-page">{label}</h1>
      </div>
      <section className="ai-section ai-feature">
        <div className="ai-row ai-switch-row">
          <span className="ai-row-label">{toggleLabel}</span>
          <div className="ai-lane">
            <AiSwitch
              label={toggleLabel}
              checked={!siteDisabled && on}
              disabled={disabled || siteDisabled}
              onChange={setOn}
            />
          </div>
        </div>
        <div className="ai-banner">
          {provider ? (
            <>
              <strong>{aiCopy.dataSent(provider)}</strong>
              <span>
                {aiOverviewCopy.sends(sends.map(({ label }) => label))}
              </span>
            </>
          ) : (
            <span>
              {siteDisabled
                ? aiOverviewCopy.sendsNothingSite
                : aiOverviewCopy.sendsNothingUnavailable}
            </span>
          )}
          <span>{aiCopy.noTraining}</span>
        </div>
        {feature !== "ask_hum" ? (
          <p className="ai-muted">{aiCopy.proposalNote}</p>
        ) : null}
        {failed ? (
          <p className="hum-field-error ai-inline-error" role="alert">
            {failed}
          </p>
        ) : null}
        <div className="ai-buttons">
          <button
            type="button"
            className="hum-btn hum-btn--primary"
            disabled={disabled || siteDisabled || on === view.features[feature]}
            onClick={() => onSave(on)}
          >
            {aiCopy.saveFeature}
          </button>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onBack}
          >
            {aiCopy.cancel}
          </button>
        </div>
      </section>
    </>
  );
}

function ProviderSetup({
  view,
  siteId,
  siteName,
  api,
  online,
  notify,
  clearNotice,
  onSaved,
  onReload,
  onFailure,
  onBack,
  onDirty,
}: {
  view: AiSettingsView;
  siteId: string;
  siteName: string;
  api: AiApi;
  online: boolean;
  notify: (message: string, done?: boolean) => void;
  clearNotice: () => void;
  onSaved: (view: AiSettingsView) => void;
  onReload: () => void;
  onFailure: (failure: AiFailure) => string;
  onBack: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [state, dispatch] = useReducer(aiSetupReducer, view, initialAiSetup);
  const dirty = aiSetupDirty(view, state);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const setUpRefs = useRef(new Map<string, HTMLElement>());
  const restoreFocus = useRef<AiSetupMode | null>(null);
  const firstField = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const checking = state.phase.kind === "checking";
  const rows = aiModeRows(view, state.chosen);
  const groupId = useId();
  const choose = (mode: AiMode) => {
    clearNotice();
    dispatch({ type: "choose", mode });
  };

  useLayoutEffect(() => {
    if (state.open) {
      firstField.current?.focus();
    } else if (restoreFocus.current) {
      setUpRefs.current.get(restoreFocus.current)?.focus();
      restoreFocus.current = null;
    }
  }, [state.open]);

  const cancel = useCallback(() => {
    restoreFocus.current = state.open;
    dispatch({ type: "cancel", view });
  }, [state.open, view]);

  useEffect(() => {
    if (!state.open || checking) return;
    const onEscape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        !(event.target instanceof Node) ||
        !panel.current?.contains(event.target)
      )
        return;
      event.preventDefault();
      cancel();
    };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [cancel, checking, state.open]);

  const save = async () => {
    clearNotice();
    const built = setupRequest(view, state);
    if (!built.ok) {
      dispatch({ type: "invalid", errors: built.errors });
      return;
    }
    dispatch({ type: "checking" });
    const result = await api.setProvider(siteId, built.request);
    if (result.ok) {
      onSaved(result.value);
      dispatch({ type: "saved", view: result.value });
      notify(aiCopy.saved(AI_MODE_LABELS[result.value.mode], siteName), true);
      return;
    }
    dispatch({ type: "failed", failure: result.error });
    if (onFailure(result.error) === "stale") onReload();
  };

  return (
    <div className="ai-setup">
      <div className="sites-title">
        <h1 className="hum-type-title-page">{aiCopy.providerSetup}</h1>
        <p className="hum-type-body ai-no-training">{aiCopy.noTraining}</p>
      </div>
      {state.phase.kind === "stale" ? (
        <div className="sites-banner" role="alert">
          <p>{aiCopy.staleBody}</p>
        </div>
      ) : null}
      {!online && !state.open ? (
        <div className="ai-section">
          <SheetNote
            tone="neutral"
            icon="wifi-off"
            title={aiCopy.noConnection}
            body={aiCopy.offlineBody}
          />
        </div>
      ) : null}
      <fieldset
        className="ai-section ai-modes"
        aria-describedby={`${groupId}-note`}
      >
        <legend
          id={`${groupId}-modes`}
          className="hum-type-title-section ai-section-title"
        >
          {aiCopy.modes}
        </legend>
        <RadioGroup
          aria-labelledby={`${groupId}-modes`}
          name={`${groupId}-mode`}
          value={state.chosen}
          onChange={(mode) => choose(mode as AiMode)}
          optionsClassName=""
        >
          {rows.map((row) => {
            const blocked =
              row.trailing === "self_host_only" ||
              row.trailing === "cloud_only";
            const setupMode = isAiSetupMode(row.mode) ? row.mode : null;
            const open = setupMode !== null && state.open === setupMode;
            return (
              <div
                key={row.mode}
                className={`ai-mode${open ? " is-open" : ""}`}
              >
                <div className="ai-row">
                  <Radio
                    id={`${groupId}-${row.mode}`}
                    aria-labelledby={`${groupId}-${row.mode}-label`}
                    value={row.mode}
                    isDisabled={blocked || checking}
                  />
                  <label
                    id={`${groupId}-${row.mode}-label`}
                    className="ai-row-text"
                    htmlFor={`${groupId}-${row.mode}`}
                  >
                    <span className="ai-row-label">{row.label}</span>
                    <span className="ai-row-detail">{row.detail}</span>
                  </label>
                  <div className="ai-lane">
                    {row.trailing === "selected" ? (
                      <span className="ai-selected">{aiCopy.selected}</span>
                    ) : null}
                    {blocked ? (
                      <span className="ai-muted">
                        {row.trailing === "self_host_only"
                          ? aiCopy.selfHostOnly
                          : aiCopy.cloudOnly}
                      </span>
                    ) : setupMode && !open ? (
                      <button
                        ref={(el) => {
                          if (el) setUpRefs.current.set(setupMode, el);
                          else setUpRefs.current.delete(setupMode);
                        }}
                        type="button"
                        className="ai-text-button ai-setup-action"
                        disabled={checking}
                        onClick={() => choose(setupMode)}
                        onKeyDown={keepArrowKeys}
                      >
                        {aiCopy.setUp}
                      </button>
                    ) : null}
                  </div>
                </div>
                {open && setupMode ? (
                  <SetupFields
                    view={view}
                    mode={setupMode}
                    state={state}
                    online={online}
                    firstField={firstField}
                    panel={panel}
                    dispatch={dispatch}
                  />
                ) : null}
              </div>
            );
          })}
        </RadioGroup>
      </fieldset>
      <div className="ai-section ai-actions">
        <div className="ai-banner ai-data-note" id={`${groupId}-note`}>
          <strong>{aiCopy.dataFollows}</strong>
          <span>{aiCopy.dataFollowsBody}</span>
        </div>
        {state.phase.kind === "check_failed" ? (
          <SheetNote tone="redline" title={state.phase.text} body="" />
        ) : state.phase.kind === "error" ? (
          <SheetNote tone="redline" title={aiCopy.serverError} body="" />
        ) : null}
        <div className="ai-buttons">
          <button
            type="button"
            className="hum-btn hum-btn--primary"
            aria-busy={checking}
            disabled={!maySaveSetup(view, state, online)}
            onClick={save}
          >
            {checking ? (
              <>
                <span className="hum-spinner" aria-hidden="true" />
                {isAiSetupMode(state.chosen) ? aiCopy.checking : aiCopy.save}
              </>
            ) : (
              aiCopy.save
            )}
          </button>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={checking}
            onClick={state.open ? cancel : onBack}
          >
            {aiCopy.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}

function SetupFields({
  view,
  mode,
  state,
  online,
  firstField,
  panel,
  dispatch,
}: {
  view: AiSettingsView;
  mode: AiSetupMode;
  state: ReturnType<typeof initialAiSetup>;
  online: boolean;
  firstField: React.RefObject<HTMLElement | null>;
  panel: React.RefObject<HTMLDivElement | null>;
  dispatch: (action: Parameters<typeof aiSetupReducer>[1]) => void;
}) {
  const draft = state.drafts[mode];
  const choices = aiChoices(view, mode);
  const saved = savedSecretLine(view, mode, draft);
  const words = aiCopy.fields[mode];
  const checking = state.phase.kind === "checking";
  const edit = (field: "profileId" | "secret") => (value: string) =>
    dispatch({ type: "edit", mode, field, value });
  return (
    <div className="ai-panel" ref={panel}>
      {!online ? (
        <SheetNote
          tone="neutral"
          icon="wifi-off"
          title={aiCopy.noConnection}
          body={aiCopy.offlineBody}
        />
      ) : null}
      {choices.length === 0 ? (
        <p
          className="hum-type-body ai-empty"
          tabIndex={-1}
          ref={(el) => {
            firstField.current = el;
          }}
        >
          {aiCopy.empty[mode]}
        </p>
      ) : (
        <>
          <Field
            label={words.profile}
            help={aiCopy.onlyNoTraining}
            error={state.errors.profile_id ?? null}
          >
            {(control) => (
              <div className="auth-input-wrap auth-chevron">
                <select
                  {...control}
                  ref={(el) => {
                    firstField.current = el;
                  }}
                  className="hum-input auth-input has-trailing"
                  disabled={checking}
                  value={draft.profileId}
                  onChange={(e) => edit("profileId")(e.target.value)}
                  onKeyDown={keepArrowKeys}
                >
                  {draft.profileId === "" ? (
                    <option value="">{aiCopy.choose}</option>
                  ) : null}
                  {choices.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <Icon id="chevron-down" size={14} />
              </div>
            )}
          </Field>
          <Field
            label={words.secret}
            help={aiCopy.secretHelp[mode]}
            error={state.errors.secret ?? null}
          >
            {(control) =>
              saved ? (
                <div className="ai-saved-secret" id={control.id}>
                  <span>
                    {saved.prefix}
                    {saved.last4 ? (
                      <>
                        {" "}
                        <span className="ai-mono">{saved.last4}</span>
                      </>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    className="ai-text-button"
                    disabled={checking}
                    onClick={() => dispatch({ type: "replace", mode })}
                    onKeyDown={keepArrowKeys}
                  >
                    {aiCopy.replace}
                  </button>
                </div>
              ) : (
                <PasswordInput
                  {...control}
                  showLabel={aiCopy.show}
                  autoComplete="off"
                  disabled={checking}
                  value={draft.secret}
                  onChange={(e) => edit("secret")(e.target.value)}
                  onKeyDown={keepArrowKeys}
                  onShowKeyDown={keepArrowKeys}
                />
              )
            }
          </Field>
        </>
      )}
    </div>
  );
}
