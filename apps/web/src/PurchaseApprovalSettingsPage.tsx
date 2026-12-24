import { t } from "@hum/i18n/web";
import {
  type PurchaseApprovalDraft,
  type PurchaseApprovalSettings,
  parsePurchaseApprovalSettings,
  purchaseApprovalDraft,
  purchaseApprovalInput,
  purchaseApprovalSettingsPath,
  purchaseCopy as words,
} from "@hum/session";
import { type ComponentProps, useEffect, useId, useRef, useState } from "react";
import { Select } from "@/select.tsx";
import { AiSwitch } from "./ai/AiSettingsPage.tsx";
import { createCaller, humFetch } from "./api-call.ts";
import { SheetNote } from "./auth/Field.tsx";
import { limitKinds, wrongLimits } from "./purchase-limits.ts";
import { SettingsFoot } from "./settings/SettingsFoot.tsx";
import { Icon } from "./shell/Icon.tsx";
import { LoadFailed, SkeletonLines } from "./shell/States.tsx";
import { UnitInput } from "./shell/UnitInput.tsx";
import { useFieldCheck } from "./shell/useFieldCheck.ts";
import { copy } from "./shell-model.ts";
import { SettingsTray } from "./sites/SitesPage.tsx";
import { sitesCopy } from "./sites-copy.ts";
import { statesCopy } from "./states-copy.ts";

const call = createCaller<never>(humFetch, () => null);

export function PurchaseApprovalSettingsPage({
  siteId,
  online,
  compact,
  tray,
  onDirty,
  notify,
}: {
  siteId: string;
  online: boolean;
  compact: boolean;
  tray: Omit<
    ComponentProps<typeof SettingsTray>,
    "current" | "notify" | "onClose"
  >;
  onDirty: (dirty: boolean) => void;
  notify: (message: string, done?: boolean) => void;
}) {
  const drawer = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const loadedAttempt = useRef<number | null>(null);
  const pending = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<PurchaseApprovalSettings>();
  const [draft, setDraft] = useState<PurchaseApprovalDraft>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<"error" | "stale" | "denied">();
  const path = purchaseApprovalSettingsPath(siteId);
  const input = view && draft ? purchaseApprovalInput(view, draft) : null;
  const dirty = Boolean(
    view &&
      draft &&
      JSON.stringify(purchaseApprovalDraft(view)) !== JSON.stringify(draft),
  );
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [onDirty, dirty]);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!online || loadedAttempt.current === attempt) return;
    const request = new AbortController();
    void call(
      path,
      { method: "GET", signal: request.signal },
      parsePurchaseApprovalSettings,
    ).then((answer) => {
      if (request.signal.aborted) return;
      if (answer.ok) {
        loadedAttempt.current = attempt;
        setView(answer.value);
        setDraft(purchaseApprovalDraft(answer.value));
        setProblem(undefined);
      } else {
        const denied =
          answer.error.error === "server_error" &&
          [401, 403, 404].includes(answer.error.status);
        if (denied) {
          setView(undefined);
          setDraft(undefined);
        }
        setProblem(denied ? "denied" : "error");
      }
    });
    return () => request.abort();
  }, [path, attempt, online]);
  const closeDrawer = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  async function save() {
    if (!input || pending.current || !online || problem === "stale") return;
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setProblem(undefined);
    const answer = await call(
      path,
      { method: "PUT", body: input, signal: request.signal },
      parsePurchaseApprovalSettings,
    );
    if (request.signal.aborted) return;
    pending.current = null;
    setBusy(false);
    if (answer.ok) {
      setView(answer.value);
      setDraft(purchaseApprovalDraft(answer.value));
      notify(words.saved, true);
    } else {
      const status =
        answer.error.error === "server_error" ? answer.error.status : 0;
      if ([401, 403, 404].includes(status)) {
        setView(undefined);
        setDraft(undefined);
        setProblem("denied");
      } else setProblem(status === 409 ? "stale" : "error");
    }
  }

  const escalationGone = Boolean(
    view &&
      draft?.escalation &&
      !view.managers.some(({ id }) => id === draft.escalation),
  );
  const check = useFieldCheck(
    view && draft?.enabled
      ? Object.fromEntries(
          view.managers.flatMap(({ id }) =>
            wrongLimits(view, draft, id).map((kind) => [
              `${id}-${kind}`,
              t("web.purchase-approval.invalid"),
            ]),
          ),
        )
      : {},
  );
  const placeLine = [tray.siteName, view?.currency].filter(Boolean).join(" · ");
  return (
    <>
      {compact && (
        <div
          className={`tray-scrim${open ? " is-open" : ""}`}
          aria-hidden="true"
          onClick={closeDrawer}
        />
      )}
      {(!compact || open) && (
        <aside
          id={drawer}
          className={
            compact
              ? "shell-tray settings-tray is-drawer is-open"
              : "shell-tray settings-tray"
          }
          aria-label={sitesCopy.settings}
          onKeyDown={(event) => {
            if (compact && event.key === "Escape") closeDrawer();
          }}
        >
          <SettingsTray
            {...tray}
            notify={notify}
            current="purchase-approval-settings"
            onClose={compact ? closeDrawer : undefined}
          />
        </aside>
      )}
      <main
        className="shell-sheet sites-sheet"
        aria-label={t("web.purchase-approval.section")}
      >
        <header className="sheet-head">
          {compact && (
            <button
              ref={trigger}
              type="button"
              className="hum-btn hum-btn--secondary sites-tray-button"
              aria-label={sitesCopy.openSettingsTray}
              aria-expanded={open}
              aria-controls={open ? drawer : undefined}
              onClick={() => setOpen(!open)}
            >
              <Icon id="sidebar" size={16} />
            </button>
          )}
          <nav aria-label={copy.breadcrumb}>
            <ol className="sheet-crumbs is-chevron">
              <li>{tray.siteName}</li>
              <li aria-current="page">{t("web.purchase-approval.section")}</li>
            </ol>
          </nav>
        </header>
        <div className="sites-body">
          <div className="sites-title">
            <h1 className="hum-type-title-page">
              {t("web.purchase-approval.section")}
            </h1>
            <p className="hum-type-body">{placeLine}</p>
          </div>
          <div className="settings-page">
            {!online && view ? (
              <SheetNote
                tone="neutral"
                icon="wifi-off"
                title={statesCopy.noConnection}
                body={words.live}
              />
            ) : null}
            {problem === "denied" ? (
              <p className="hum-type-body" role="alert">
                {words.denied}
              </p>
            ) : view && draft ? (
              <section
                className="form-panel"
                aria-labelledby={`${drawer}-title`}
              >
                <h2 id={`${drawer}-title`}>
                  {t("web.purchase-approval.title")}
                </h2>
                <div className="ai-row ai-switch-row">
                  <label className="ai-row-text" htmlFor={`${drawer}-limits`}>
                    <span className="ai-row-label">
                      {t("web.purchase-approval.limits")}
                    </span>
                  </label>
                  <div className="ai-lane">
                    <AiSwitch
                      id={`${drawer}-limits`}
                      label={t("web.purchase-approval.limits")}
                      checked={draft.enabled}
                      disabled={busy}
                      onChange={(enabled) => setDraft({ ...draft, enabled })}
                    />
                  </div>
                </div>
                {draft.enabled &&
                  view.managers.map(({ id, name }) => {
                    const problem = limitKinds
                      .map((kind) => check.problems[`${id}-${kind}`])
                      .find(Boolean);
                    const problemId = `${drawer}-${id}-problem`;
                    return (
                      <fieldset key={id} className="ai-row is-dependent">
                        <legend className="sr-only">{name}</legend>
                        <div className="ai-row-text">
                          <span className="ai-row-label" aria-hidden="true">
                            {name}
                          </span>
                          {problem ? (
                            <p
                              id={problemId}
                              className="hum-field-error"
                              role="alert"
                            >
                              {problem}
                            </p>
                          ) : null}
                        </div>
                        <div className="pur-limits">
                          {limitKinds.map((kind) => {
                            const field = `${id}-${kind}`;
                            return (
                              <div key={kind} className="pur-limit">
                                <label
                                  className="hum-label"
                                  htmlFor={`${drawer}-${field}`}
                                >
                                  {kind === "request"
                                    ? t("web.purchase-approval.request")
                                    : t("web.purchase-approval.order")}
                                </label>
                                <UnitInput
                                  id={`${drawer}-${field}`}
                                  unit={view.currency}
                                  inputMode="decimal"
                                  type="text"
                                  disabled={busy}
                                  aria-invalid={
                                    check.problems[field] ? true : undefined
                                  }
                                  aria-describedby={
                                    check.problems[field]
                                      ? problemId
                                      : undefined
                                  }
                                  value={draft.limits[id]?.[kind] ?? ""}
                                  onBlur={(event) =>
                                    check.leave(
                                      field,
                                      event,
                                      event.target.value,
                                    )
                                  }
                                  onChange={(event) =>
                                    setDraft({
                                      ...draft,
                                      limits: {
                                        ...draft.limits,
                                        [id]: {
                                          request: "",
                                          order: "",
                                          ...draft.limits[id],
                                          [kind]: event.target.value,
                                        },
                                      },
                                    })
                                  }
                                />
                              </div>
                            );
                          })}
                        </div>
                      </fieldset>
                    );
                  })}
                <div className="ai-row">
                  <label
                    className="ai-row-text"
                    htmlFor={`${drawer}-escalation`}
                  >
                    <span className="ai-row-label">{words.escalation}</span>
                  </label>
                  <div className="ai-lane is-field">
                    <Select
                      id={`${drawer}-escalation`}
                      className="pur-escalation"
                      value={draft.escalation}
                      disabled={busy}
                      aria-invalid={escalationGone || undefined}
                      onChange={(event) =>
                        setDraft({ ...draft, escalation: event.target.value })
                      }
                    >
                      <option value="">
                        {t("web.purchase-approval.no-escalation")}
                      </option>
                      {escalationGone && (
                        <option value={draft.escalation} disabled>
                          {words.denied}
                        </option>
                      )}
                      {view.managers.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
              </section>
            ) : (
              <section className="form-panel">
                {problem === "error" || !online ? (
                  <LoadFailed
                    title={t("web.purchase-approval.loadFailed")}
                    body={online ? statesCopy.serverBody : words.live}
                    offline={!online}
                    onRetry={() => setAttempt(attempt + 1)}
                  />
                ) : (
                  <>
                    <h2>{t("web.purchase-approval.title")}</h2>
                    <SkeletonLines label={t("web.purchase-approval.loading")} />
                  </>
                )}
              </section>
            )}
          </div>
        </div>
        <SettingsFoot
          words={{
            save: sitesCopy.saveChanges,
            saving: sitesCopy.saving,
            discard: words.discard,
          }}
          dirty={dirty}
          saving={busy}
          blocked={
            !online
              ? statesCopy.noConnection
              : problem === "stale"
                ? t("web.purchase-approval.stale")
                : !input
                  ? t("web.purchase-approval.invalid")
                  : undefined
          }
          failed={problem === "error" ? statesCopy.serverBody : undefined}
          onSave={() => void save()}
          onDiscard={() => {
            if (view) setDraft(purchaseApprovalDraft(view));
            if (problem === "error") setProblem(undefined);
          }}
        >
          {problem === "stale" ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online}
              onClick={() => setAttempt(attempt + 1)}
            >
              {t("web.purchase-approval.reload")}
            </button>
          ) : null}
        </SettingsFoot>
      </main>
    </>
  );
}
