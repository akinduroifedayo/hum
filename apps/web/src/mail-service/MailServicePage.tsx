import { currentSite, type Session } from "@hum/session";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { Select } from "@/select.tsx";
import type { Failure } from "../api-call.ts";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import { dateText } from "../audit-model.ts";
import { PasswordInput, SheetNote } from "../auth/Field.tsx";
import { monoSegments } from "../delivery-log/model.ts";
import type { OffSinceRestore } from "../full-export/useOffSinceRestore.ts";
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
  needsPassword,
  passwordLine,
  saveBody,
  serverFields,
  statusLine,
  testLine,
} from "../mail-service-model.ts";
import { SettingsFoot } from "../settings/SettingsFoot.tsx";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed } from "../shell/States.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";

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
  /** What a restore left off at this site (#1487); null where nobody asked. */
  restore?: OffSinceRestore | null;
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

/** One setting: its name, help and error on the left, the control on the right. */
function MailRow({
  label,
  help,
  error,
  children,
}: {
  label: string;
  help?: ReactNode;
  error?: string | null;
  children: (control: {
    id: string;
    "aria-invalid": true | undefined;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}) {
  const id = useId();
  const described = [error && `${id}-error`, help && `${id}-help`]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="ai-row">
      <div className="ai-row-text">
        <label className="ai-row-label" htmlFor={id}>
          {label}
        </label>
        {help ? (
          <span id={`${id}-help`} className="ai-row-detail">
            {help}
          </span>
        ) : null}
        {error ? (
          <span id={`${id}-error`} className="hum-field-error">
            {error}
          </span>
        ) : null}
      </div>
      <div className="ai-lane is-field">
        {children({
          id,
          "aria-invalid": error ? true : undefined,
          "aria-describedby": described || undefined,
        })}
      </div>
    </div>
  );
}

/** Labels in place and still bars where the values go. */
function MailLoading() {
  return (
    <div className="settings-page" role="status" aria-label={words.loading()}>
      {[
        [words.server(), [words.host(), words.port(), words.security()]],
        [words.signIn(), [words.username(), words.password()]],
        [words.sender(), [words.fromName(), words.fromAddress()]],
      ].map(([name, rows]) => (
        <section key={String(name)} className="form-panel" aria-hidden="true">
          <h2>{name}</h2>
          {(rows as string[]).map((row) => (
            <div key={row} className="ai-row">
              <span className="ai-row-text ai-row-label">{row}</span>
              <div className="ai-lane is-field">
                <span className="hum-skeleton mail-field" />
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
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
  restore = null,
}: MailServicePageProps) {
  const compact = layout === "compact";
  const site = currentSite(session);
  const [state, dispatch] = useReducer(
    mailServiceReducer,
    undefined,
    initialMailService,
  );
  const kept = restore?.off?.mail ?? null;
  useLayoutEffect(() => dispatch({ type: "kept", kept }), [kept]);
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
  /** Why the last save or test never got an answer about the mail server. */
  const [actionError, setActionError] = useState<{
    of: "save" | "test";
    text: string;
  } | null>(null);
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
  const focusField = useRef<MailFieldName | undefined>(undefined);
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
  // Skeletons wait 300ms, so a quick answer never flashes them.
  const loading = state.load === "loading";
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSkeleton(true), 300);
    return () => clearTimeout(timer);
  }, [loading]);

  useLayoutEffect(() => {
    if (focusPassword.current) passwordRef.current?.focus();
    // After a refused save the field can only take focus once it is unlocked.
    if (focusField.current) fields.current.get(focusField.current)?.focus();
    focusPassword.current = false;
    focusField.current = undefined;
  });

  const draft = state.draft;
  const saved = state.saved;
  const saving = state.phase === "saving";

  const markInvalid = (marked: MailFieldName[]) => {
    dispatch({ type: "invalid", fields: marked });
    focusField.current = fieldOrder.find((f) => marked.includes(f));
  };

  const handleActionFailure = (
    failure: Failure<MailServiceError>,
    of: "save" | "test",
  ) => {
    dispatch({ type: "failed" });
    if (onFailure(failure)) return;
    if (failure.error === "invalid_mail_settings") {
      markInvalid(serverFields(failure.fields));
      return;
    }
    setActionError({
      of,
      text:
        failure.error === "mail_secret_unavailable"
          ? words.secretUnavailable()
          : of === "save"
            ? words.saveFailed()
            : words.testUnreached(),
    });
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
      handleActionFailure(result.error, "save");
      return;
    }
    dispatch({ type: "saved", view: result.value });
    restore?.settled("mail");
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
      handleActionFailure(result.error, "test");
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
  const typed =
    (
      field: Extract<Parameters<typeof dispatch>[0], { type: "edit" }>["field"],
    ) =>
    (event: { target: { value: string } }) =>
      dispatch({ type: "edit", field, value: event.target.value });
  const line = passwordLine(state);
  const result = testLine(state, timeZone);
  const failure = failedLoad(online);
  const status_ = saved
    ? statusLine(
        saved,
        site.name,
        timeZone,
        new Date(),
        restore?.off && state.kept
          ? dateText(restore.off.since, timeZone)
          : null,
      )
    : null;

  const body = refused ? (
    <div className="sites-banner" role="alert">
      <div>
        <p className="sites-banner-title">{words.refusedTitle()}</p>
        <p>{words.refusedBody(site.name)}</p>
      </div>
    </div>
  ) : state.load === "failed" ? (
    <div className="settings-page">
      <div className="form-panel">
        <LoadFailed
          title={failure.title}
          body={failure.body}
          offline={failure.kind === "offline"}
          onRetry={load}
        />
      </div>
    </div>
  ) : state.load === "loading" ? (
    skeleton ? (
      <MailLoading />
    ) : null
  ) : (
    <form
      id={formId}
      className="settings-page mail-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (maySave(state, online)) void save();
      }}
    >
      {status_ ? (
        status_.kind === "failed" ? (
          <div className="req-banner is-amber" role="status">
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
          <p className={`mail-status is-${status_.kind}`} role="status">
            <Icon
              id={status_.kind === "on" ? "check-circle" : "info"}
              size={16}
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

      <section className="form-panel" aria-labelledby={`${formId}-server`}>
        <h2 id={`${formId}-server`}>{words.server()}</h2>
        <MailRow label={words.host()} error={error("host")}>
          {(control) => (
            <input
              {...control}
              ref={ref("host")}
              className="hum-input mail-field"
              placeholder={words.hostPlaceholder()}
              autoComplete="off"
              spellCheck={false}
              disabled={saving}
              value={draft.host}
              onChange={typed("host")}
            />
          )}
        </MailRow>
        <MailRow label={words.port()} error={error("port")}>
          {(control) => (
            <input
              {...control}
              ref={ref("port")}
              className="hum-input mail-port"
              inputMode="numeric"
              autoComplete="off"
              disabled={saving}
              value={draft.port}
              onChange={typed("port")}
            />
          )}
        </MailRow>
        <MailRow label={words.security()} help={words.securityHelp()}>
          {(control) => (
            <Select
              {...control}
              className="mail-security"
              disabled={saving}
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
            </Select>
          )}
        </MailRow>
      </section>

      <section className="form-panel" aria-labelledby={`${formId}-sign-in`}>
        <div className="form-panel-head">
          <h2 id={`${formId}-sign-in`}>{words.signIn()}</h2>
          <p>{words.signInCaption()}</p>
        </div>
        <MailRow label={words.username()} error={error("username")}>
          {(control) => (
            <input
              {...control}
              ref={ref("username")}
              className="hum-input mail-field"
              autoComplete="off"
              spellCheck={false}
              disabled={saving}
              value={draft.username}
              onChange={typed("username")}
            />
          )}
        </MailRow>
        <MailRow
          label={
            line.kind === "input" || line.kind === "saved"
              ? words.password()
              : words.newPassword()
          }
          help={
            line.kind === "removes" ? (
              <span className="mail-warn">{line.help}</span>
            ) : line.kind === "replacing" ? (
              <>
                {line.help}{" "}
                <button
                  type="button"
                  className="ai-text-button"
                  disabled={saving}
                  onClick={() => dispatch({ type: "keepSaved" })}
                >
                  {words.keepSaved()}
                </button>
              </>
            ) : (
              line.help
            )
          }
          error={error("password")}
        >
          {(control) =>
            line.kind === "saved" ? (
              <div id={control.id} className="ai-saved-secret mail-field">
                <span className="mail-saved-text">
                  <Icon id="lock" size={16} />
                  {words.passwordSaved()}
                </span>
                <button
                  type="button"
                  className="ai-text-button"
                  aria-describedby={control["aria-describedby"]}
                  disabled={saving}
                  onClick={() => {
                    focusPassword.current = true;
                    dispatch({ type: "replace" });
                  }}
                >
                  {words.replace()}
                </button>
              </div>
            ) : (
              <div className="mail-field">
                <PasswordInput
                  {...control}
                  inputRef={(el) => {
                    passwordRef.current = el;
                    ref("password")(el);
                  }}
                  showLabel={words.show()}
                  autoComplete="off"
                  disabled={saving}
                  value={draft.password}
                  onChange={typed("password")}
                />
              </div>
            )
          }
        </MailRow>
      </section>

      <section className="form-panel" aria-labelledby={`${formId}-sender`}>
        <h2 id={`${formId}-sender`}>{words.sender()}</h2>
        <MailRow label={words.fromName()} error={error("from_name")}>
          {(control) => (
            <input
              {...control}
              ref={ref("from_name")}
              className="hum-input mail-field"
              placeholder={words.fromNamePlaceholder(site.name)}
              autoComplete="off"
              disabled={saving}
              value={draft.fromName}
              onChange={typed("fromName")}
            />
          )}
        </MailRow>
        <MailRow
          label={words.fromAddress()}
          help={words.senderHelp(site.name)}
          error={error("from_address")}
        >
          {(control) => (
            <input
              {...control}
              ref={ref("from_address")}
              className="hum-input mail-field"
              type="email"
              placeholder={words.fromAddressPlaceholder()}
              autoComplete="off"
              spellCheck={false}
              disabled={saving}
              value={draft.fromAddress}
              onChange={typed("fromAddress")}
            />
          )}
        </MailRow>
      </section>

      <div className="form-panel mail-actions">
        <div className="ai-row">
          <div className="ai-row-text">
            <p className="ai-row-detail">
              {words.testHelp(saved?.recipient ?? "")}
            </p>
            {result?.kind === "sent" ? (
              <p className="mail-test" role="status">
                <Icon id="check" size={16} />
                <span>{result.text}</span>
              </p>
            ) : result ? (
              <p className="hum-field-error" role="status">
                <span>
                  <Mono text={result.text} mono={result.mono} />
                </span>
              </p>
            ) : actionError?.of === "test" ? (
              <p className="hum-field-error" role="alert">
                {actionError.text}
              </p>
            ) : null}
          </div>
          <div className="ai-lane">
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
          </div>
        </div>
        <div className="ai-row">
          <div className="ai-row-text">
            <p className="ai-row-label">{words.deliveryLog()}</p>
            <p className="ai-row-detail">{words.deliveryLogHelp()}</p>
          </div>
          {onOpenDeliveryLog ? (
            <div className="ai-lane">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={onOpenDeliveryLog}
              >
                <Icon id="history" size={16} />
                {words.openDeliveryLog()}
              </button>
            </div>
          ) : null}
        </div>
        {saved?.status === "on" && online ? (
          <div className="ai-row">
            <div className="ai-row-text">
              <p className="ai-row-label">{words.turnOffTitle()}</p>
              <p className="ai-row-detail">{words.turnOffHelp(site.name)}</p>
            </div>
            <div className="ai-lane">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!mayTurnOff(state, online)}
                onClick={openConfirm}
              >
                {words.turnOff()}
              </button>
            </div>
          </div>
        ) : null}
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
            <p className="hum-type-body">{words.lede(site.name)}</p>
          </div>
          {body}
        </div>
        {refused ? null : (
          <SettingsFoot
            words={{
              save: words.save(),
              saving: words.saving(),
              discard: words.cancel(),
            }}
            form={formId}
            dirty={dirty}
            saving={saving}
            open={state.errors.length > 0}
            waiting={
              state.phase === "testing" ? words.sendingTest() : undefined
            }
            blocked={
              !online
                ? statesCopy.noConnection
                : needsPassword(state)
                  ? words.errors.password()
                  : undefined
            }
            wrong={
              state.errors.length > 0
                ? words.summary(state.errors.length)
                : undefined
            }
            failed={actionError?.of === "save" ? actionError.text : undefined}
            onSave={() => void save()}
            onDiscard={() => {
              setActionError(null);
              dispatch({ type: "cancel" });
            }}
          />
        )}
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
