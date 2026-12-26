import {
  currentSite,
  REQUEST_LIMIT_RANGE,
  type RequestCode,
  type Session,
  type SiteRequestSettings,
} from "@hum/session";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Badge } from "@/badge.tsx";
import { Switch } from "@/switch.tsx";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import type { RequestLinksApi } from "../request-links-api.ts";
import { requestLinksCopy as words } from "../request-links-copy.ts";
import {
  codeCounts,
  draftChanges,
  draftOf,
  isDirty,
  keepSignIn,
  LIMIT_FIELDS,
  type LimitErrors,
  type LimitField,
  type RequestLinksDraft,
  sortedCodes,
  withCode,
} from "../request-links-model.ts";
import { SettingsFoot } from "../settings/SettingsFoot.tsx";
import { focusFirstWrong } from "../shell/field-check.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, OfflineNote, SkeletonLines } from "../shell/States.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { copy, type Layout } from "../shell-model.ts";
import { type SettingsLinks, SettingsTray } from "../sites/SitesPage.tsx";
import type { SitesApi } from "../sites-api.ts";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";

type Load =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; saved: SiteRequestSettings; requesters: number };

type Codes =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; codes: RequestCode[] };

const LIMIT_LABEL: Record<LimitField, string> = {
  request_limit_per_code: words.perCode,
  request_limit_per_device: words.perDevice,
  request_photo_limit: words.photos,
};

export interface RequestLinksPageProps {
  session: Session;
  organisation: string;
  sitesApi: SitesApi;
  api: RequestLinksApi;
  online: boolean;
  layout: Layout;
  notify: (message: string, done?: boolean) => void;
  /** `stay` hears a cancel, so a held browser move (#768) ends with it. */
  leaveGuard: RefObject<
    ((leave: () => void, stay?: () => void) => () => void) | null
  >;
  nav: SettingsLinks;
  onSignedOut: () => void;
  /** The server refused: the person's roles changed; refresh the session. */
  onRefused: () => void;
}

/**
 * Settings › Request links for the open site (#151 row, #167): sign-in,
 * the hourly and photo limits, and pausing a label. Mount it per site.
 */
export function RequestLinksPage({
  session,
  organisation,
  sitesApi,
  api,
  online,
  layout,
  notify,
  leaveGuard,
  nav,
  onSignedOut,
  onRefused,
}: RequestLinksPageProps) {
  const compact = layout === "compact";
  const site = currentSite(session);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [draft, setDraft] = useState<RequestLinksDraft | null>(null);
  /** The limit the server refused, until it is changed. */
  const [refusedLimit, setRefusedLimit] = useState<LimitErrors>({});
  /** Saves that came back with a wrong limit. */
  const [tried, setTried] = useState(0);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const [codes, setCodes] = useState<Codes>({ kind: "loading" });
  const [showCodes, setShowCodes] = useState(false);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  // Turning sign-in off with Requesters here asks first (#287).
  const [askOff, setAskOff] = useState(false);
  const [offFailed, setOffFailed] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const codesRowRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const formId = `${drawerId}-form`;
  useLayoutEffect(() => {
    if (tried) focusFirstWrong(formRef.current);
  }, [tried]);

  const refuse = useCallback(
    (error: string) => {
      if (error === "signed_out" || error === "session_ended") onSignedOut();
      else if (error === "not_allowed" || error === "not_found") {
        setRefused(true);
        onRefused();
      }
    },
    [onSignedOut, onRefused],
  );

  const read = useCallback(() => {
    sitesApi.list().then((result) => {
      if (!result.ok) {
        refuse(result.error.error);
        setLoad((was) => (was.kind === "loaded" ? was : { kind: "failed" }));
        return;
      }
      const found = result.value.sites.find((s) => s.id === site.id);
      if (!found) return refuse("not_found");
      setLoad({
        kind: "loaded",
        saved: found.requests,
        requesters: found.requesters,
      });
      setDraft((was) => was ?? draftOf(found.requests));
    });
    api.codes(site.id).then((result) => {
      if (result.ok) setCodes({ kind: "loaded", codes: result.value });
      else {
        refuse(result.error.error);
        setCodes((was) => (was.kind === "loaded" ? was : { kind: "failed" }));
      }
    });
  }, [sitesApi, api, site.id, refuse]);
  useEffect(read, [read]);

  const saved = load.kind === "loaded" ? load.saved : null;
  const dirty = saved !== null && draft !== null && isDirty(draft, saved);
  const built = saved && draft ? draftChanges(draft, saved) : null;
  const check = useFieldCheck(built && !built.ok ? built.errors : {});
  const errors: LimitErrors = { ...check.problems, ...refusedLimit };
  const wrong = Object.keys(errors).length;

  const leaveStay = useRef<(() => void) | null>(null);
  const askToLeave = useCallback((leave: () => void, stay?: () => void) => {
    setDrawerOpen(false);
    leaveStay.current = stay ?? null;
    setLeaving(() => leave);
    return () => {
      setLeaving(null);
      leaveStay.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    if (!dirty) return;
    leaveGuard.current = askToLeave;
    const onLeave = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onLeave);
    return () => {
      leaveGuard.current = null;
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [askToLeave, dirty, leaveGuard]);
  const guarded = (open: (() => void) | undefined) =>
    open
      ? () => {
          if (dirty) {
            askToLeave(open);
            return;
          }
          setDrawerOpen(false);
          open();
        }
      : undefined;

  const requesters = load.kind === "loaded" ? load.requesters : 0;
  const save = async (confirmed = false) => {
    if (!saved || !draft || !built) return;
    setFailed(null);
    if (!built.ok) {
      check.askAll();
      setTried((times) => times + 1);
      return;
    }
    setRefusedLimit({});
    if (Object.keys(built.changes).length === 0) return;
    const turningOff =
      saved.request_sign_in_required && !draft.request_sign_in_required;
    if (turningOff && requesters > 0 && !confirmed) {
      setOffFailed(null);
      setAskOff(true);
      return;
    }
    setSaving(true);
    setOffFailed(null);
    const result = await sitesApi.edit(site.id, {
      ...built.changes,
      ...(confirmed && turningOff ? { confirm_requester_shutdown: true } : {}),
    });
    setSaving(false);
    if (result.ok) {
      setAskOff(false);
      setLoad({
        kind: "loaded",
        saved: result.value.requests,
        requesters: result.value.requesters,
      });
      setDraft(draftOf(result.value.requests));
      const ended = result.value.requester_roles_ended;
      notify(
        ended === undefined
          ? words.saved(site.name)
          : words.signInOffToast(site.name, ended),
        true,
      );
      return;
    }
    const { error } = result.error;
    if (error === "requester_confirmation_required") {
      const { requesters } = result.error;
      setLoad((was) => (was.kind === "loaded" ? { ...was, requesters } : was));
      setAskOff(true);
      return;
    }
    const keepsDialog =
      error !== "invalid_setting" &&
      error !== "signed_out" &&
      error !== "session_ended" &&
      error !== "not_allowed" &&
      error !== "not_found";
    if (confirmed && keepsDialog) {
      // The dialog stays open with the reason; nothing changed (#287).
      setOffFailed(words.signInOffFailed);
      return;
    }
    setAskOff(false);
    if (error === "invalid_setting" && "field" in result.error) {
      const field = result.error.field;
      if (field in REQUEST_LIMIT_RANGE) {
        const { min, max } = REQUEST_LIMIT_RANGE[field as LimitField];
        setRefusedLimit({ [field]: words.outOfRange(min, max) });
        setTried((times) => times + 1);
        return;
      }
    }
    refuse(error);
    setFailed(
      error === "no_connection" ? words.offlineBody : words.serverError,
    );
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
  const tray = (
    <SettingsTray
      current="request-links"
      organisation={organisation}
      siteName={site.name}
      count={null}
      notify={notify}
      onPurchasing={guarded(nav.onPurchasing)}
      onApprovalRules={guarded(nav.onApprovalRules)}
      onAutomationRules={guarded(nav.onAutomationRules)}
      onSites={guarded(nav.onSites)}
      onAssetTypes={guarded(nav.onAssetTypes) ?? nav.onAssetTypes}
      onPeople={guarded(nav.onPeople)}
      onAudit={guarded(nav.onAudit)}
      onFullExport={guarded(nav.onFullExport)}
      onAi={guarded(nav.onAi)}
      onPriority={guarded(nav.onPriority)}
      onHoldReasons={guarded(nav.onHoldReasons)}
      onCloseOut={guarded(nav.onCloseOut)}
      onCrews={guarded(nav.onCrews)}
      onLabour={guarded(nav.onLabour)}
      onNotificationDefaults={guarded(nav.onNotificationDefaults)}
      onClose={compact ? closeDrawer : undefined}
    />
  );
  const counts = codes.kind === "loaded" ? codeCounts(codes.codes) : null;
  const offlineNote =
    !online && saved ? <OfflineNote body={words.offlineBody} /> : null;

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
      <main className="shell-sheet sites-sheet ai-sheet req-links-sheet">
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
              {compact && showCodes ? (
                <li aria-label={site.name}>…</li>
              ) : (
                <li>{site.name}</li>
              )}
              {showCodes ? (
                <>
                  <li>
                    <button
                      type="button"
                      className="ai-crumb"
                      onClick={() => {
                        setShowCodes(false);
                        requestAnimationFrame(() =>
                          codesRowRef.current?.focus(),
                        );
                      }}
                    >
                      {words.requestLinks}
                    </button>
                  </li>
                  <li aria-current="page">{words.qrCodes}</li>
                </>
              ) : (
                <li aria-current="page">{words.requestLinks}</li>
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
          ) : null}
          <div className="sites-title">
            <h1 className="hum-type-title-page">
              {showCodes ? words.qrCodes : words.requestLinks}
            </h1>
            {showCodes ? null : (
              <p className="hum-type-body">{words.scope(site.name)}</p>
            )}
          </div>
          {refused ? null : load.kind === "failed" ? (
            <div className="settings-page">
              <div className="form-panel">
                <LoadFailed
                  title={words.loadFailed}
                  body={online ? statesCopy.serverBody : words.loadOfflineBody}
                  offline={!online}
                  onRetry={() => {
                    setLoad({ kind: "loading" });
                    read();
                  }}
                />
              </div>
            </div>
          ) : showCodes ? (
            <div className="settings-page">
              {offlineNote}
              <CodeList
                codes={codes}
                api={api}
                online={online}
                notify={notify}
                onChanged={(code) =>
                  setCodes((was) =>
                    was.kind === "loaded"
                      ? { kind: "loaded", codes: withCode(was.codes, code) }
                      : was,
                  )
                }
                onRefused={refuse}
                onRetry={read}
              />
            </div>
          ) : (
            <form
              ref={formRef}
              id={formId}
              className="settings-page"
              aria-busy={!draft}
              aria-label={draft ? undefined : words.loading}
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                if (dirty && online && !saving) void save();
              }}
            >
              {offlineNote}
              <section className="form-panel">
                <div className="ai-row ai-switch-row">
                  <label
                    id={`${drawerId}-sign-in-label`}
                    className="ai-row-text"
                    htmlFor={`${drawerId}-sign-in`}
                  >
                    <span className="ai-row-label">{words.requireSignIn}</span>
                    <span className="ai-row-detail">
                      {words.requireSignInDetail}
                    </span>
                  </label>
                  <div className="ai-lane">
                    {draft ? (
                      <Switch
                        id={`${drawerId}-sign-in`}
                        aria-labelledby={`${drawerId}-sign-in-label`}
                        isSelected={draft.request_sign_in_required}
                        isDisabled={saving}
                        onChange={(on) =>
                          setDraft({ ...draft, request_sign_in_required: on })
                        }
                      />
                    ) : (
                      <span className="hum-skeleton is-switch" />
                    )}
                  </div>
                </div>
              </section>
              <section
                className="form-panel"
                aria-labelledby={`${drawerId}-limits`}
              >
                <h2 id={`${drawerId}-limits`}>{words.limits}</h2>
                {LIMIT_FIELDS.map((field) => {
                  const { min, max } = REQUEST_LIMIT_RANGE[field];
                  const id = `${drawerId}-${field}`;
                  const error = errors[field];
                  const help = !error || error === words.whole;
                  return (
                    <div key={field} className="ai-row">
                      <div className="ai-row-text">
                        <label className="ai-row-label" htmlFor={id}>
                          {LIMIT_LABEL[field]}
                        </label>
                        {error ? (
                          <span
                            id={`${id}-error`}
                            className="hum-field-error"
                            role="alert"
                          >
                            {error}
                          </span>
                        ) : null}
                        {help ? (
                          <span id={`${id}-help`} className="ai-row-detail">
                            {words.range(min, max)}
                          </span>
                        ) : null}
                      </div>
                      <div className="ai-lane is-field">
                        {draft ? (
                          <input
                            id={id}
                            className="hum-input req-limit-input"
                            inputMode="numeric"
                            aria-invalid={error ? true : undefined}
                            aria-describedby={[
                              error && `${id}-error`,
                              help && `${id}-help`,
                            ]
                              .filter(Boolean)
                              .join(" ")}
                            value={draft[field]}
                            disabled={saving}
                            onBlur={(event) =>
                              check.leave(field, event, event.target.value)
                            }
                            onChange={(event) => {
                              setDraft({
                                ...draft,
                                [field]: event.target.value,
                              });
                              setRefusedLimit({});
                            }}
                          />
                        ) : (
                          <span className="hum-skeleton req-limit-input" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </section>
              <section className="form-panel">
                <button
                  ref={codesRowRef}
                  type="button"
                  className="ai-row ai-section-link"
                  onClick={() => setShowCodes(true)}
                >
                  <span className="ai-row-text">
                    <span className="ai-row-label">{words.qrCodes}</span>
                  </span>
                  <span className="ai-lane req-code-counts">
                    {counts
                      ? words.codeCounts(counts.active, counts.paused)
                      : null}
                    <Icon id="chevron-right" size={14} />
                  </span>
                </button>
              </section>
            </form>
          )}
        </div>
        {refused || showCodes ? null : (
          <SettingsFoot
            words={words}
            form={formId}
            dirty={dirty}
            saving={saving}
            blocked={online ? undefined : statesCopy.noConnection}
            wrong={wrong ? words.wrong(wrong) : undefined}
            failed={failed ?? undefined}
            onSave={() => void save()}
            onDiscard={() => {
              if (saved) setDraft(draftOf(saved));
              setRefusedLimit({});
              setFailed(null);
            }}
          />
        )}
      </main>
      {askOff ? (
        <Confirm
          title={words.signInOffTitle(site.name)}
          body={words.signInOffBody(requesters)}
          confirm={words.turnOffSignIn}
          cancel={words.keepSignIn}
          destructive
          busy={saving}
          error={offFailed}
          onConfirm={() => void save(true)}
          onCancel={() => {
            setDraft((was) => (was ? keepSignIn(was) : was));
            setAskOff(false);
            setOffFailed(null);
          }}
        />
      ) : null}
      {leaving ? (
        <Confirm
          title={words.leaveTitle}
          body={words.leaveBody}
          confirm={words.discard}
          cancel={words.keepEditing}
          stayFirst
          onConfirm={() => {
            setLeaving(null);
            leaveStay.current = null;
            leaving();
          }}
          onCancel={() => {
            setLeaving(null);
            leaveStay.current?.();
            leaveStay.current = null;
          }}
        />
      ) : null}
    </>
  );
}

function CodeList({
  codes,
  api,
  online,
  notify,
  onChanged,
  onRefused,
  onRetry,
}: {
  codes: Codes;
  api: RequestLinksApi;
  online: boolean;
  notify: (message: string, done?: boolean) => void;
  onChanged: (code: RequestCode) => void;
  onRefused: (error: string) => void;
  onRetry: () => void;
}) {
  const [asking, setAsking] = useState<RequestCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ id: string; text: string } | null>(
    null,
  );

  const change = async (code: RequestCode) => {
    setBusy(true);
    setFailed(null);
    const result = await api.setPaused(code.kind, code.id, !code.paused);
    setBusy(false);
    setAsking(null);
    if (result.ok) {
      onChanged(result.value);
      notify(
        result.value.paused
          ? words.pausedToast(result.value)
          : words.resumedToast(result.value),
        true,
      );
      return;
    }
    onRefused(result.error.error);
    setFailed({
      id: code.id,
      text:
        result.error.error === "no_connection"
          ? words.offlineBody
          : words.serverError,
    });
  };

  return (
    <>
      <section className="form-panel">
        {codes.kind === "failed" ? (
          <LoadFailed
            title={words.codesFailedTitle}
            body={online ? statesCopy.serverBody : words.codesOfflineBody}
            offline={!online}
            onRetry={onRetry}
          />
        ) : codes.kind === "loading" ? (
          <SkeletonLines label={words.loading} />
        ) : codes.codes.length === 0 ? (
          <p className="ai-row-detail">{words.noCodes}</p>
        ) : (
          <ul className="ai-features">
            {sortedCodes(codes.codes).map((code) => (
              <li key={`${code.kind}:${code.id}`} className="ai-row">
                <span className="ai-row-text">
                  <span className="ai-row-label">{code.name}</span>
                  <span className="ai-row-detail req-code-line">
                    <span className="hum-tag-id">{code.code}</span>
                    <Badge
                      color={code.paused ? "neutral" : "outline"}
                      icon={code.paused ? "pause" : "check-circle"}
                    >
                      {code.paused ? words.paused : words.active}
                    </Badge>
                  </span>
                  {failed?.id === code.id ? (
                    <span className="hum-field-error" role="alert">
                      {failed.text}
                    </span>
                  ) : null}
                </span>
                <span className="ai-lane">
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary req-code-action"
                    aria-label={
                      code.paused ? words.resumeRow(code) : words.pauseRow(code)
                    }
                    disabled={!online || busy}
                    onClick={() => setAsking(code)}
                  >
                    {code.paused ? words.resume : words.pause}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {asking ? (
        <Confirm
          title={
            asking.paused ? words.resumeTitle(asking) : words.pauseTitle(asking)
          }
          body={asking.paused ? words.resumeBody : words.pauseBody}
          confirm={asking.paused ? words.confirmResume : words.confirmPause}
          cancel={words.cancel}
          busy={busy}
          onConfirm={() => void change(asking)}
          onCancel={() => setAsking(null)}
        />
      ) : null}
    </>
  );
}

/** A modal question with the consequence stated; focus returns where it was. */
function Confirm({
  title,
  body,
  confirm,
  cancel,
  busy = false,
  destructive = false,
  error = null,
  stayFirst = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  confirm: string;
  cancel: string;
  busy?: boolean;
  /** Fills the confirm button red, as *End access* does. */
  destructive?: boolean;
  /** Why the last try failed; the dialog stays open. */
  error?: string | null;
  /** Opens on the cancel button, as the leave dialog does (#768). */
  stayFirst?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!busy && error) confirmRef.current?.focus();
  }, [busy, error]);
  return (
    <Modal
      width={480}
      className={destructive ? "req-confirm req-sign-in-off" : "req-confirm"}
      title={title}
      intro={body}
      busy={busy}
      onClose={onCancel}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) onConfirm();
      }}
      body={
        error ? (
          <p className="hum-field-error" role="alert">
            {error}
          </p>
        ) : null
      }
      note={null}
      actions={
        <>
          <button
            type="button"
            // biome-ignore lint/a11y/noAutofocus: the safe answer comes first (#768).
            autoFocus={stayFirst}
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={onCancel}
          >
            {cancel}
          </button>
          <button
            ref={confirmRef}
            type="submit"
            className={
              destructive
                ? "hum-btn is-destructive"
                : "hum-btn hum-btn--primary"
            }
            aria-busy={busy}
            disabled={busy}
          >
            {busy && destructive ? (
              <span className="hum-spinner" aria-hidden="true" />
            ) : null}
            {confirm}
          </button>
        </>
      }
    />
  );
}
