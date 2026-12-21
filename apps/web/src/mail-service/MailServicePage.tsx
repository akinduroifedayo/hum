import { currentSite, type Session } from "@hum/session";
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
import { Badge } from "@/badge.tsx";
import type { Failure } from "../api-call.ts";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import { Field, PasswordInput, SheetNote } from "../auth/Field.tsx";
import { monoSegments } from "../delivery-log/model.ts";
import {
  type MailSecurity,
  type MailServiceApi,
  type MailServiceError,
  type MailServiceView,
  mailSecurities,
} from "../mail-service-api.ts";
import { mailServiceCopy as words } from "../mail-service-copy.ts";
import {
  checkDraft,
  confirmLines,
  failedLoad,
  fieldError,
  holdsUnsavedEdits,
  initialMailService,
  type MailFieldName,
  mailServiceReducer,
  maySave,
  mayTest,
  mayTurnOff,
  passwordLine,
  saveBody,
  serverFields,
  showsCancel,
  statusLine,
  testLine,
} from "../mail-service-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";

export interface MailServicePageProps {
  session: Session;
  organisation: string;
  api: MailServiceApi;
  timeZone: string;
  online: boolean;
  layout: Layout;
  notify: (message: string, done?: boolean) => void;
  nav: Omit<
    Parameters<typeof SettingsTray>[0],
    "current" | "organisation" | "siteName" | "count" | "notify" | "onClose"
  >;
  /**
   * Every answer that changes the status, so the tray meta follows; null when
   * the load failed and the setup isn't known, so the tray shows no meta.
   */
  onStatus: (view: MailServiceView | null) => void;
  onOpenDeliveryLog?: () => void;
  /** Typed edits, a typed password included; the Shell asks before leaving (#669). */
  onDirty: (dirty: boolean) => void;
  onSignedOut: () => void;
  /** The server refused: the person's roles changed; refresh the session. */
  onRefused: () => void;
}

const fieldOrder: MailFieldName[] = [
  "host",
  "port",
  "username",
  "password",
  "from_name",
  "from_address",
];

/** Text with each mono value (time, host:port, code) set in the mono face. */
function Mono({ text, mono }: { text: string; mono: readonly string[] }) {
  return (
    <>
      {monoSegments(text, mono).map((part, i) =>
        part.mono ? (
          <span key={i} className="mail-mono">
            {part.text}
          </span>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

/** Settings › Mail service for the open site (#413). Mount it per site. */
export function MailServicePage({
  session,
  organisation,
  api,
  timeZone,
  online,
  layout,
  notify,
  nav,
  onStatus,
  onOpenDeliveryLog,
  onDirty,
  onSignedOut,
  onRefused,
}: MailServicePageProps) {
  const compact = layout === "compact";
  const site = currentSite(session);
  const [state, dispatch] = useReducer(
    mailServiceReducer,
    undefined,
    initialMailService,
  );
  const dirty = holdsUnsavedEdits(state);
  useEffect(() => {
    onDirty(dirty);
    if (!dirty) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const [refused, setRefused] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [skeleton, setSkeleton] = useState(false);
  const [confirm, setConfirm] = useState<{
    waiting: number | null;
    busy: boolean;
    failed: boolean;
  } | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerId = useId();
  const formId = useId();
  const drawerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const focusPassword = useRef(false);
  const fields = useRef(new Map<MailFieldName, HTMLElement>());
  const live = useRef(true);
  const status = useRef(onStatus);
  status.current = onStatus;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (drawerOpen) drawerRef.current?.querySelector("button")?.focus();
  }, [drawerOpen]);

  const onFailure = useCallback(
    (failure: Failure<MailServiceError>) => {
      if (failure.error === "server_error" && failure.status === 401) {
        onSignedOut();
        return true;
      }
      if (failure.error === "not_allowed" || failure.error === "not_found") {
        setRefused(true);
        onRefused();
        return true;
      }
      return false;
    },
    [onSignedOut, onRefused],
  );

  const load = useCallback(() => {
    void api.read(site.id).then((result) => {
      if (!live.current) return;
      if (result.ok) {
        dispatch({ type: "loaded", view: result.value });
        status.current(result.value);
        return;
      }
      onFailure(result.error);
      status.current(null);
      dispatch({ type: "loadFailed" });
    });
  }, [api, site.id, onFailure]);
  useEffect(load, [load]);
  // Offline, a failed load waits for the connection and then reloads (#714).
  const failedOffline = state.load === "failed" && !online;
  const reconnectReload = useRef(false);
  useEffect(() => {
    if (failedOffline) reconnectReload.current = true;
    else if (online && reconnectReload.current) {
      reconnectReload.current = false;
      dispatch({ type: "reload" });
      load();
    }
  }, [failedOffline, online, load]);

  // Skeletons wait 300ms, so a quick answer never flashes them.
  const loading = state.load === "loading";
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSkeleton(true), 300);
    return () => clearTimeout(timer);
  }, [loading]);

  useLayoutEffect(() => {
    if (!focusPassword.current) return;
    focusPassword.current = false;
    passwordRef.current?.focus();
  });

  const draft = state.draft;
  const saved = state.saved;
  const busy = state.phase !== "idle";

  const markInvalid = (marked: MailFieldName[]) => {
    dispatch({ type: "invalid", fields: marked });
    const first = fieldOrder.find((f) => marked.includes(f));
    if (first) fields.current.get(first)?.focus();
  };

  const handleActionFailure = (
    failure: Failure<MailServiceError>,
    fallback: string,
  ) => {
    dispatch({ type: "failed" });
    if (onFailure(failure)) return;
    if (failure.error === "invalid_mail_settings") {
      markInvalid(serverFields(failure.fields));
      return;
    }
    setActionError(
      failure.error === "mail_secret_unavailable"
        ? words.secretUnavailable()
        : fallback,
    );
  };

  const save = async () => {
    setActionError(null);
    const marked = checkDraft(state);
    if (marked.length > 0) {
      markInvalid(marked);
      return;
    }
    dispatch({ type: "saving" });
    const result = await api.save(site.id, saveBody(draft));
    if (!live.current) return;
    if (!result.ok) {
      handleActionFailure(result.error, words.saveFailed());
      return;
    }
    dispatch({ type: "saved", view: result.value });
    status.current(result.value);
    if (result.value.status === "on")
      notify(words.saved(site.name, result.value.settings.from_address), true);
  };

  const sendTest = async () => {
    setActionError(null);
    const marked = checkDraft(state);
    if (marked.length > 0) {
      markInvalid(marked);
      return;
    }
    dispatch({ type: "testing" });
    const result = await api.test(site.id, saveBody(draft));
    if (!live.current) return;
    if (!result.ok) {
      handleActionFailure(result.error, words.testUnreached());
      return;
    }
    dispatch({ type: "tested", result: result.value });
  };

  const openConfirm = () => {
    setConfirm({ waiting: null, busy: false, failed: false });
    void api.waiting(site.id).then((result) => {
      if (!live.current) return;
      setConfirm((was) =>
        was ? { ...was, waiting: result.ok ? result.value : 0 } : was,
      );
    });
  };
  const closeConfirm = () => setConfirm(null);
  const turnOff = async () => {
    setConfirm((was) => (was ? { ...was, busy: true, failed: false } : was));
    const result = await api.turnOff(site.id);
    if (!live.current) return;
    if (!result.ok) {
      if (onFailure(result.error)) {
        closeConfirm();
        return;
      }
      setConfirm((was) => (was ? { ...was, busy: false, failed: true } : was));
      return;
    }
    closeConfirm();
    dispatch({ type: "turnedOff" });
    status.current({ status: "off", recipient: saved?.recipient ?? "" });
    notify(words.turnedOff(result.value), true);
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
  const tray = (
    <SettingsTray
      {...nav}
      current="mail-service"
      organisation={organisation}
      siteName={site.name}
      count={null}
      notify={notify}
      onClose={compact ? closeDrawer : undefined}
    />
  );

  const ref = (field: MailFieldName) => (el: HTMLElement | null) => {
    if (el) fields.current.set(field, el);
    else fields.current.delete(field);
  };
  const error = (field: MailFieldName) =>
    state.errors.includes(field) ? fieldError(field, site.name) : null;
  const line = passwordLine(state);
  const result = testLine(state, timeZone);
  const failure = failedLoad(online);
  const status_ = saved
    ? statusLine(saved, site.name, timeZone, new Date())
    : null;

  const body = refused ? (
    <div className="sites-banner" role="alert">
      <div>
        <p className="sites-banner-title">{words.refusedTitle()}</p>
        <p>{words.refusedBody(site.name)}</p>
      </div>
    </div>
  ) : state.load === "failed" && failure.kind === "offline" ? (
    <div className="sites-failed mail-failed" role="status">
      <SheetNote
        tone="neutral"
        icon="wifi-off"
        title={failure.title}
        body={failure.body}
      />
    </div>
  ) : state.load === "failed" ? (
    <div className="sites-failed mail-failed">
      <Badge color="amber" icon="alert" role="status">
        {words.loadFailedPill()}
      </Badge>
      <div>
        <p className="mail-failed-title">{failure.title}</p>
        <p>{failure.body}</p>
      </div>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={load}
      >
        <Icon id="refresh" size={16} />
        {words.tryAgain()}
      </button>
    </div>
  ) : state.load === "loading" ? (
    skeleton ? (
      <div
        className="mail-form mail-skeleton"
        role="status"
        aria-label={words.loading()}
      >
        <div className="mail-columns">
          <div className="mail-stack">
            <div className="mail-group">
              <span className="hum-skeleton mail-skel is-field" />
              <div className="mail-pair">
                <span className="hum-skeleton mail-skel is-field" />
                <span className="hum-skeleton mail-skel is-field" />
              </div>
              <span className="hum-skeleton mail-skel is-help" />
              <span className="hum-skeleton mail-skel is-help is-short" />
            </div>
            <div className="mail-group">
              <span className="hum-skeleton mail-skel is-field" />
              <span className="hum-skeleton mail-skel is-field" />
              <span className="hum-skeleton mail-skel is-help" />
            </div>
          </div>
          <div className="mail-stack">
            <div className="mail-group">
              <span className="hum-skeleton mail-skel is-field" />
              <span className="hum-skeleton mail-skel is-field" />
              <span className="hum-skeleton mail-skel is-help" />
            </div>
          </div>
        </div>
      </div>
    ) : null
  ) : (
    <form
      id={formId}
      className={`mail-form${state.phase === "saving" ? " is-saving" : ""}`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (maySave(state, online)) void save();
      }}
    >
      {status_ ? (
        status_.kind === "failed" ? (
          <div className="req-banner is-amber mail-banner" role="status">
            <Icon id="warning" size={16} />
            <div>
              <p className="req-banner-title">{status_.text}</p>
              <p>
                <Mono text={status_.reason} mono={status_.mono} />
              </p>
              <p>{words.failedRetry()}</p>
              {onOpenDeliveryLog ? (
                <p>
                  <button
                    type="button"
                    className="ai-text-button"
                    onClick={onOpenDeliveryLog}
                  >
                    {words.openDeliveryLog()}
                  </button>
                </p>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="mail-status" role="status">
            <span
              className={`mail-dot is-${status_.kind}`}
              aria-hidden="true"
            />
            <span>
              <Mono text={status_.text} mono={status_.mono} />
            </span>
          </p>
        )
      ) : null}
      {!online ? (
        <SheetNote tone="neutral" icon="wifi-off" body={words.offline()} />
      ) : null}

      <div className="mail-columns">
        <div className="mail-stack">
          <fieldset className="mail-group" disabled={state.phase === "saving"}>
            <legend className="mail-group-title">{words.server()}</legend>
            <Field label={words.host()} error={error("host")}>
              {(control) => (
                <input
                  {...control}
                  ref={ref("host")}
                  className="hum-input auth-input"
                  placeholder={words.hostPlaceholder()}
                  autoComplete="off"
                  spellCheck={false}
                  value={draft.host}
                  onChange={(e) =>
                    dispatch({
                      type: "edit",
                      field: "host",
                      value: e.target.value,
                    })
                  }
                />
              )}
            </Field>
            <div className="mail-pair">
              <div className="mail-port">
                <Field label={words.port()} error={error("port")}>
                  {(control) => (
                    <input
                      {...control}
                      ref={ref("port")}
                      className="hum-input auth-input mail-mono"
                      inputMode="numeric"
                      autoComplete="off"
                      value={draft.port}
                      onChange={(e) =>
                        dispatch({
                          type: "edit",
                          field: "port",
                          value: e.target.value,
                        })
                      }
                    />
                  )}
                </Field>
              </div>
              <Field label={words.security()}>
                {(control) => (
                  <div className="auth-input-wrap auth-chevron">
                    <select
                      {...control}
                      className="hum-input auth-input has-trailing"
                      value={draft.security}
                      onChange={(e) =>
                        dispatch({
                          type: "security",
                          value: e.target.value as MailSecurity,
                        })
                      }
                    >
                      {mailSecurities.map((s) => (
                        <option key={s} value={s}>
                          {words.securityOption[s]()}
                        </option>
                      ))}
                    </select>
                    <Icon id="chevron-down" size={14} />
                  </div>
                )}
              </Field>
            </div>
            <p className="auth-help-text">{words.securityHelp()}</p>
          </fieldset>

          <fieldset className="mail-group" disabled={state.phase === "saving"}>
            <legend className="mail-group-title">
              {words.signIn()}{" "}
              <span className="mail-caption">{words.signInCaption()}</span>
            </legend>
            <Field label={words.username()} error={error("username")}>
              {(control) => (
                <input
                  {...control}
                  ref={ref("username")}
                  className="hum-input auth-input"
                  autoComplete="off"
                  spellCheck={false}
                  value={draft.username}
                  onChange={(e) =>
                    dispatch({
                      type: "edit",
                      field: "username",
                      value: e.target.value,
                    })
                  }
                />
              )}
            </Field>
            <Field
              label={
                line.kind === "input" || line.kind === "saved"
                  ? words.password()
                  : words.newPassword()
              }
              error={error("password")}
            >
              {(control) => (
                <>
                  {line.kind === "saved" ? (
                    <div className="ai-saved-secret mail-saved" id={control.id}>
                      <span className="mail-saved-text">
                        <Icon id="lock" size={16} />
                        {words.passwordSaved()}
                      </span>
                      <button
                        type="button"
                        className="ai-text-button"
                        onClick={() => {
                          focusPassword.current = true;
                          dispatch({ type: "replace" });
                        }}
                      >
                        {words.replace()}
                      </button>
                    </div>
                  ) : (
                    <PasswordInput
                      {...control}
                      inputRef={(el) => {
                        passwordRef.current = el;
                        ref("password")(el);
                      }}
                      showLabel={words.show()}
                      autoComplete="off"
                      value={draft.password}
                      onChange={(e) =>
                        dispatch({
                          type: "edit",
                          field: "password",
                          value: e.target.value,
                        })
                      }
                    />
                  )}
                  <p
                    className={`auth-help-text${line.kind === "removes" ? " mail-warn" : ""}`}
                  >
                    {line.help}
                    {line.kind === "replacing" ? (
                      <>
                        {" "}
                        <button
                          type="button"
                          className="ai-text-button"
                          onClick={() => dispatch({ type: "keepSaved" })}
                        >
                          {words.keepSaved()}
                        </button>
                      </>
                    ) : null}
                  </p>
                </>
              )}
            </Field>
          </fieldset>
        </div>
        <div className="mail-stack">
          <fieldset className="mail-group" disabled={state.phase === "saving"}>
            <legend className="mail-group-title">{words.sender()}</legend>
            <Field label={words.fromName()} error={error("from_name")}>
              {(control) => (
                <input
                  {...control}
                  ref={ref("from_name")}
                  className="hum-input auth-input"
                  placeholder={words.fromNamePlaceholder(site.name)}
                  autoComplete="off"
                  value={draft.fromName}
                  onChange={(e) =>
                    dispatch({
                      type: "edit",
                      field: "fromName",
                      value: e.target.value,
                    })
                  }
                />
              )}
            </Field>
            <Field
              label={words.fromAddress()}
              help={words.senderHelp(site.name)}
              error={error("from_address")}
            >
              {(control) => (
                <input
                  {...control}
                  ref={ref("from_address")}
                  className="hum-input auth-input"
                  type="email"
                  placeholder={words.fromAddressPlaceholder()}
                  autoComplete="off"
                  spellCheck={false}
                  value={draft.fromAddress}
                  onChange={(e) =>
                    dispatch({
                      type: "edit",
                      field: "fromAddress",
                      value: e.target.value,
                    })
                  }
                />
              )}
            </Field>
          </fieldset>

          <div className="mail-group mail-actions">
            {state.errors.length > 0 ? (
              <SheetNote
                tone="redline"
                icon="alert"
                title={words.summary(state.errors.length)}
                body=""
              />
            ) : null}
            {actionError ? (
              <SheetNote
                tone="redline"
                icon="alert"
                title={actionError}
                body=""
              />
            ) : null}
            <div className="mail-buttons">
              <button
                type="submit"
                className="hum-btn hum-btn--primary"
                aria-busy={state.phase === "saving"}
                disabled={!maySave(state, online)}
              >
                {state.phase === "saving" ? (
                  <>
                    <span className="hum-spinner" aria-hidden="true" />
                    {words.saving()}
                  </>
                ) : (
                  words.save()
                )}
              </button>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                aria-busy={state.phase === "testing"}
                disabled={!mayTest(state, online)}
                onClick={() => void sendTest()}
              >
                {state.phase === "testing" ? (
                  <>
                    <span className="hum-spinner" aria-hidden="true" />
                    {words.sendingTest()}
                  </>
                ) : (
                  <>
                    <Icon id="send" size={16} />
                    {words.sendTest()}
                  </>
                )}
              </button>
              {showsCancel(state) ? (
                <button
                  type="button"
                  className="hum-btn mail-ghost"
                  disabled={busy}
                  onClick={() => {
                    setActionError(null);
                    dispatch({ type: "cancel" });
                  }}
                >
                  {words.cancel()}
                </button>
              ) : null}
            </div>
            <p className="auth-help-text">
              {words.testHelp(saved?.recipient ?? "")}
            </p>
            {result ? (
              result.kind === "sent" ? (
                <p className="mail-test is-sent" role="status">
                  <Icon id="check" size={16} />
                  <span>{result.text}</span>
                </p>
              ) : (
                <div className="auth-note tone-redline mail-test" role="status">
                  <Icon id="alert" size={16} />
                  <p>
                    <Mono text={result.text} mono={result.mono} />
                  </p>
                </div>
              )
            ) : null}
          </div>

          <div className="mail-group mail-row">
            <div>
              <p className="mail-row-title">{words.deliveryLog()}</p>
              <p className="auth-help-text">{words.deliveryLogHelp()}</p>
            </div>
            {onOpenDeliveryLog ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={onOpenDeliveryLog}
              >
                <Icon id="history" size={16} />
                {words.openDeliveryLog()}
              </button>
            ) : null}
          </div>

          {saved?.status === "on" && mayTurnOff(state, online) ? (
            <div className="mail-group mail-row">
              <div>
                <p className="mail-row-title">{words.turnOffTitle()}</p>
                <p className="auth-help-text">{words.turnOffHelp(site.name)}</p>
              </div>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={openConfirm}
              >
                {words.turnOff()}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </form>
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
      <main className="shell-sheet sites-sheet mail-sheet">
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
              <li aria-current="page">{words.title()}</li>
            </ol>
          </nav>
        </header>
        <div className="sites-body mail-body">
          <div className="sites-title">
            <h1 className="hum-type-title-page">{words.title()}</h1>
            <p className="hum-type-body mail-lede">{words.lede(site.name)}</p>
          </div>
          {body}
        </div>
      </main>
      {confirm ? (
        <TurnOffDialog
          site={site.name}
          waiting={confirm.waiting}
          busy={confirm.busy}
          failed={confirm.failed}
          online={online}
          onKeep={closeConfirm}
          onTurnOff={() => void turnOff()}
        />
      ) : null}
    </>
  );
}

/**
 * Turn off… confirm (DESIGN.md Mail service › Turning it off): the shared
 * 480px dialog frame, `Keep mail service` focused first, one destructive
 * button. Below 768px it is the #721 `at-confirm-sheet`: anchored at the
 * bottom, buttons stacked full width, the destructive one on top. The Modal gives focus back to `Turn off…`, or to the page heading
 * once mail service is off and that button is gone (Dialogs (web), #679).
 */
function TurnOffDialog({
  site,
  waiting,
  busy,
  failed,
  online,
  onKeep,
  onTurnOff,
}: {
  site: string;
  /** Emails waiting to send, from the server; null until it answers. */
  waiting: number | null;
  busy: boolean;
  failed: boolean;
  online: boolean;
  onKeep: () => void;
  onTurnOff: () => void;
}) {
  const keepRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keepRef.current?.focus();
  }, []);
  const [intro, after] = confirmLines(site, waiting ?? 0);
  return (
    <Modal
      width={480}
      className="mail-dialog at-confirm-sheet"
      title={words.confirmTitle()}
      intro={intro ?? ""}
      busy={busy}
      onClose={onKeep}
      onSubmit={(event) => {
        event.preventDefault();
      }}
      body={<p className="mail-dialog-after">{after}</p>}
      note={
        failed ? (
          <span className="hum-field-error" role="alert">
            {words.turnOffFailed()}
          </span>
        ) : null
      }
      actions={
        <>
          <button
            ref={keepRef}
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={onKeep}
          >
            {words.keep()}
          </button>
          <button
            type="button"
            className="hum-btn is-destructive"
            disabled={busy || !online || waiting === null}
            aria-busy={busy}
            onClick={onTurnOff}
          >
            {words.confirm()}
          </button>
        </>
      }
    />
  );
}
