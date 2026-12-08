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
import { Field, SheetNote } from "../auth/Field.tsx";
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
import { Icon } from "../shell/Icon.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { SettingsTray } from "../sites/SitesPage.tsx";
import type { SitesApi } from "../sites-api.ts";
import { sitesCopy } from "../sites-copy.ts";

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
  leaveGuard: RefObject<((leave: () => void) => void) | null>;
  nav: {
    onSites?: () => void;
    onPeople?: () => void;
    onAssetTypes: () => void;
    onAudit?: () => void;
    onAi?: () => void;
    onPriority?: () => void;
    onHoldReasons?: () => void;
    onCloseOut?: () => void;
    onCrews?: () => void;
  };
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
  const [errors, setErrors] = useState<LimitErrors>({});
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

  const askToLeave = useCallback((leave: () => void) => {
    setDrawerOpen(false);
    setLeaving(() => leave);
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
    if (!saved || !draft) return;
    const built = draftChanges(draft, saved);
    if (!built.ok) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    setFailed(null);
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
        setErrors({ [field]: words.outOfRange(min, max) });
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
      onSites={guarded(nav.onSites)}
      onAssetTypes={guarded(nav.onAssetTypes) ?? nav.onAssetTypes}
      onPeople={guarded(nav.onPeople)}
      onAudit={guarded(nav.onAudit)}
      onAi={guarded(nav.onAi)}
      onPriority={guarded(nav.onPriority)}
      onHoldReasons={guarded(nav.onHoldReasons)}
      onCloseOut={guarded(nav.onCloseOut)}
      onCrews={guarded(nav.onCrews)}
      onClose={compact ? closeDrawer : undefined}
    />
  );
  const counts = codes.kind === "loaded" ? codeCounts(codes.codes) : null;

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
          ) : !online && saved ? (
            <div className="sites-banner" role="status">
              <Icon id="wifi-off" size={16} />
              <div>
                <p className="sites-banner-title">{words.noConnection}</p>
                <p>{words.offlineBody}</p>
              </div>
            </div>
          ) : null}
          {refused ? null : load.kind === "failed" ? (
            <div className="sites-failed ai-failed">
              <SheetNote
                tone="neutral"
                icon="wifi-off"
                title={words.loadFailed}
                body={online ? words.serverError : words.offlineBody}
              />
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => {
                  setLoad({ kind: "loading" });
                  read();
                }}
              >
                {words.tryAgain}
              </button>
            </div>
          ) : showCodes ? (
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
          ) : (
            <>
              <div className="sites-title">
                <h1 className="hum-type-title-page">{words.requestLinks}</h1>
                <p className="hum-type-body">{words.scope(site.name)}</p>
              </div>
              <form
                className="ai-section req-settings"
                aria-busy={!draft}
                aria-label={draft ? undefined : words.loading}
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
              >
                <div className="ai-row ai-switch-row">
                  <label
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
                      <input
                        id={`${drawerId}-sign-in`}
                        type="checkbox"
                        role="switch"
                        className="ai-switch"
                        checked={draft.request_sign_in_required}
                        aria-checked={draft.request_sign_in_required}
                        disabled={saving}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            request_sign_in_required: event.target.checked,
                          })
                        }
                      />
                    ) : (
                      <span className="skeleton is-switch" />
                    )}
                  </div>
                </div>
                <h2 className="ai-group">{words.limits}</h2>
                {LIMIT_FIELDS.map((field) => {
                  const { min, max } = REQUEST_LIMIT_RANGE[field];
                  return (
                    <div key={field} className="req-limit">
                      <Field
                        label={LIMIT_LABEL[field]}
                        help={words.range(min, max)}
                        error={errors[field] ?? null}
                      >
                        {(control) =>
                          draft ? (
                            <input
                              {...control}
                              className="hum-input auth-input req-limit-input"
                              inputMode="numeric"
                              value={draft[field]}
                              disabled={saving}
                              onChange={(event) => {
                                setDraft({
                                  ...draft,
                                  [field]: event.target.value,
                                });
                                setErrors(({ [field]: _, ...rest }) => rest);
                              }}
                            />
                          ) : (
                            <span className="skeleton" style={{ width: 96 }} />
                          )
                        }
                      </Field>
                    </div>
                  );
                })}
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
                {failed ? (
                  <p className="hum-field-error ai-inline-error" role="alert">
                    {failed}
                  </p>
                ) : null}
                <div className="ai-buttons">
                  <button
                    type="submit"
                    className="hum-btn hum-btn--primary"
                    aria-busy={saving}
                    disabled={!dirty || !online || saving}
                  >
                    {saving ? words.saving : words.save}
                  </button>
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    disabled={!dirty || saving}
                    onClick={() => {
                      if (saved) setDraft(draftOf(saved));
                      setErrors({});
                      setFailed(null);
                    }}
                  >
                    {words.discard}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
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
          onConfirm={() => {
            setLeaving(null);
            leaving();
          }}
          onCancel={() => setLeaving(null)}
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
  const [failed, setFailed] = useState<string | null>(null);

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
    setFailed(
      result.error.error === "no_connection"
        ? words.offlineBody
        : words.serverError,
    );
  };

  return (
    <>
      <div className="sites-title">
        <h1 className="hum-type-title-page">{words.qrCodes}</h1>
      </div>
      <section className="ai-section">
        {failed ? (
          <p className="hum-field-error ai-inline-error" role="alert">
            {failed}
          </p>
        ) : null}
        {codes.kind === "failed" ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onRetry}
          >
            {words.tryAgain}
          </button>
        ) : codes.kind === "loading" ? (
          <p className="ai-muted" role="status">
            {words.loading}
          </p>
        ) : codes.codes.length === 0 ? (
          <p className="hum-type-body">{words.noCodes}</p>
        ) : (
          <ul className="ai-features">
            {sortedCodes(codes.codes).map((code) => (
              <li
                key={`${code.kind}:${code.id}`}
                className="ai-row req-code-row"
              >
                <span className="ai-row-text">
                  <span className="ai-row-label">{code.name}</span>
                  <span className="ai-row-detail req-code-line">
                    <span className="hum-tag-id">{code.code}</span>
                    <span
                      className={`req-pill${code.paused ? " is-paused" : ""}`}
                    >
                      {code.paused ? <Icon id="pause" size={14} /> : null}
                      {code.paused ? words.paused : words.active}
                    </span>
                  </span>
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
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    const returnTo =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (dialog && !dialog.open) dialog.showModal();
    return () => returnTo?.focus();
  }, []);
  useLayoutEffect(() => {
    if (!busy && error) confirmRef.current?.focus();
  }, [busy, error]);
  return (
    <dialog
      ref={ref}
      className={
        destructive
          ? "lbl-code req-confirm req-sign-in-off"
          : "lbl-code req-confirm"
      }
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <h2 id={titleId} className="hum-type-title-section">
        {title}
      </h2>
      <p className="hum-type-body">{body}</p>
      {error ? (
        <p className="hum-field-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="lbl-code-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={busy}
          onClick={onCancel}
        >
          {cancel}
        </button>
        <button
          ref={confirmRef}
          type="button"
          className={
            destructive ? "hum-btn is-destructive" : "hum-btn hum-btn--primary"
          }
          aria-busy={busy}
          disabled={busy}
          onClick={onConfirm}
        >
          {busy && destructive ? (
            <span className="hum-spinner" aria-hidden="true" />
          ) : null}
          {confirm}
        </button>
      </div>
    </dialog>
  );
}
