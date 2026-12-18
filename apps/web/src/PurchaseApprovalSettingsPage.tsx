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
import { AiSwitch } from "./ai/AiSettingsPage.tsx";
import { createCaller, humFetch } from "./api-call.ts";
import { SettingsTray } from "./sites/SitesPage.tsx";
import { sitesCopy } from "./sites-copy.ts";

const call = createCaller<never>(humFetch, () => null);

export function PurchaseApprovalSettingsPage({
  siteId,
  online,
  compact,
  tray,
  onDirty,
}: {
  siteId: string;
  online: boolean;
  compact: boolean;
  tray: Omit<ComponentProps<typeof SettingsTray>, "current" | "onClose">;
  onDirty: (dirty: boolean) => void;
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
  const [saved, setSaved] = useState(false);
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
    setSaved(false);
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
      setSaved(true);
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
            current="purchase-approval-settings"
            onClose={compact ? closeDrawer : undefined}
          />
        </aside>
      )}
      <main className="shell-sheet sites-sheet">
        <header className="sheet-head">
          {compact && (
            <button
              ref={trigger}
              type="button"
              className="hum-btn hum-btn--secondary"
              aria-expanded={open}
              aria-controls={open ? drawer : undefined}
              onClick={() => setOpen(!open)}
            >
              {sitesCopy.settings}
            </button>
          )}
          <h1>{t("web.purchase-approval.section")}</h1>
        </header>
        <section
          className="purchase-approval-settings"
          aria-label={t("web.purchase-approval.title")}
        >
          <h2>{t("web.purchase-approval.title")}</h2>
          <p>{[tray.siteName, view?.currency].filter(Boolean).join(" · ")}</p>
          {!online && <p role="status">{words.live}</p>}
          {problem && (
            <p role="alert">
              {problem === "stale"
                ? t("web.purchase-approval.stale")
                : problem === "denied"
                  ? words.denied
                  : words.conflict}
            </p>
          )}
          {(problem === "stale" || (problem === "error" && !view)) && (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online}
              onClick={() => setAttempt(attempt + 1)}
            >
              {problem === "stale"
                ? t("web.purchase-approval.reload")
                : words.retry}
            </button>
          )}
          {view && draft && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <fieldset disabled={busy || !online}>
                <div>
                  <label htmlFor={`${drawer}-limits`}>
                    {t("web.purchase-approval.limits")}
                  </label>
                  <AiSwitch
                    id={`${drawer}-limits`}
                    label={t("web.purchase-approval.limits")}
                    checked={draft.enabled}
                    disabled={busy || !online}
                    onChange={(enabled) => setDraft({ ...draft, enabled })}
                  />
                </div>
                {draft.enabled &&
                  view.managers.map(({ id, name }) => (
                    <fieldset key={id}>
                      <legend>{name}</legend>
                      {(["request", "order"] as const).map((kind) => (
                        <label key={kind}>
                          {kind === "request"
                            ? t("web.purchase-approval.request")
                            : t("web.purchase-approval.order")}
                          <input
                            className="hum-input"
                            inputMode="decimal"
                            type="text"
                            value={draft.limits[id]?.[kind] ?? ""}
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
                        </label>
                      ))}
                    </fieldset>
                  ))}
                <label>
                  {words.escalation}
                  <select
                    value={draft.escalation}
                    onChange={(event) =>
                      setDraft({ ...draft, escalation: event.target.value })
                    }
                  >
                    <option value="">
                      {t("web.purchase-approval.no-escalation")}
                    </option>
                    {draft.escalation &&
                      !view.managers.some(
                        ({ id }) => id === draft.escalation,
                      ) && (
                        <option value={draft.escalation} disabled>
                          {words.denied}
                        </option>
                      )}
                    {view.managers.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              </fieldset>
              {dirty && !input && (
                <p role="status">{t("web.purchase-approval.invalid")}</p>
              )}
              {saved && <p role="status">{words.saved}</p>}
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!dirty || busy}
                onClick={() => setDraft(purchaseApprovalDraft(view))}
              >
                {words.discard}
              </button>
              <button
                type="submit"
                className="hum-btn hum-btn--primary"
                disabled={
                  !dirty || !online || !input || busy || problem === "stale"
                }
              >
                {sitesCopy.saveChanges}
              </button>
            </form>
          )}
        </section>
      </main>
    </>
  );
}
