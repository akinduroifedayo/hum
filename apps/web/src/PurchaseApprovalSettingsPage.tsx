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
  const [problem, setProblem] = useState<
    "unreached" | "refused" | "stale" | "reloadFailed" | "denied"
  >();
  const stale = problem === "stale" || problem === "reloadFailed";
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
        setProblem((was) =>
          denied
            ? "denied"
            : was === "stale" || was === "reloadFailed"
              ? "reloadFailed"
              : "unreached",
        );
      }
    });
    return () => request.abort();
  }, [path, attempt, online]);
  const closeDrawer = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  async function save() {
    if (!dirty || !input || pending.current || !online || stale) return;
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
      } else if (status === 409) setProblem("stale");
      else setProblem(status ? "refused" : "unreached");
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
              draft.limits[id]?.[kind].trim()
                ? t("web.purchase-approval.invalid")
                : kind === "request"
                  ? t("web.purchase-approval.missing-request")
                  : t("web.purchase-approval.missing-order"),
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
              <form
                id={`${drawer}-form`}
                className="form-panel"
                aria-labelledby={`${drawer}-title`}
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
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
                  view.managers.map(({ id, name }) => (
                    <fieldset
                      key={id}
                      className="ai-row is-dependent"
                      onBlur={(event) =>
                        check.leaveGroup(
                          limitKinds.map((kind) => `${id}-${kind}`),
                          event,
                        )
                      }
                    >
                      <legend className="sr-only">{name}</legend>
                      <div className="ai-row-text">
                        <span className="ai-row-label" aria-hidden="true">
                          {name}
                        </span>
                      </div>
                      <div className="pur-limits">
                        {limitKinds.map((kind) => {
                          const field = `${id}-${kind}`;
                          const problem = check.problems[field];
                          const problemId = `${drawer}-${field}-problem`;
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
                                aria-invalid={problem ? true : undefined}
                                aria-describedby={
                                  problem ? problemId : undefined
                                }
                                value={draft.limits[id]?.[kind] ?? ""}
                                onBlur={(event) =>
                                  check.leave(field, event, event.target.value)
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
                          );
                        })}
                      </div>
                    </fieldset>
                  ))}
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
              </form>
            ) : (
              <section className="form-panel">
                {problem === "unreached" || !online ? (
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
          form={`${drawer}-form`}
          dirty={dirty}
          saving={busy}
          stale={stale ? t("web.purchase-approval.stale") : undefined}
          reloadFailed={problem === "reloadFailed"}
          blocked={
            !online
              ? statesCopy.noConnection
              : !input && !stale
                ? t("web.purchase-approval.invalid")
                : undefined
          }
          failed={
            problem === "unreached"
              ? statesCopy.serverBody
              : problem === "refused"
                ? t("web.purchase-approval.saveFailed")
                : undefined
          }
          onSave={() => void save()}
          onDiscard={() => {
            if (view) setDraft(purchaseApprovalDraft(view));
            if (!stale) setProblem(undefined);
          }}
        >
          {stale ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online}
              onClick={() => {
                setProblem("stale");
                setAttempt(attempt + 1);
              }}
            >
              {t("web.purchase-approval.reload")}
            </button>
          ) : null}
        </SettingsFoot>
      </main>
    </>
  );
}
