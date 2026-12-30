import { t } from "@hum/i18n/web";
import type { Site, WebhookInstall } from "@hum/session";
import {
  type ComponentProps,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { MenuItem } from "@/menu.tsx";
import { AiSwitch } from "../ai/AiSettingsPage.tsx";
import { RowMore } from "../asset-types/RowMore.tsx";
import { Modal, Primary, Secondary } from "../asset-types/TypeDialogs.tsx";
import { SheetNote } from "../auth/Field.tsx";
import { pageHeading } from "../focus-return.ts";
import { useMinute } from "../home/useHome.ts";
import { Icon } from "../shell/Icon.tsx";
import { EmptyView, LoadFailed, SkeletonLines } from "../shell/States.tsx";
import { copy } from "../shell-model.ts";
import { SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";
import { dayFromNow, needPrivateText } from "../webhook-failure.ts";
import { createWebhooksApi, type SiteWebhook } from "../webhooks-api.ts";
import {
  createWebhooksDesk,
  holdsWork,
  type WebhookAsk,
  type WebhooksDesk,
  type WebhooksState,
} from "../webhooks-desk.ts";
import {
  oldSecretText,
  oldSecretUntil,
  resendableLink,
  type SiteTime,
  shortAddress,
  testWaits,
  type WebhookLink,
  webhookRow,
} from "../webhooks-model.ts";
import type { WebhookLogFilters } from "./delivery/api.ts";
import { WebhookSheet } from "./WebhookSheet.tsx";

export type WebhooksArrival = { row: string } | "log";

/** Settings › Webhooks (#1490). The Shell mounts one for each site, and only for its Admins. */
export function WebhooksPage({
  site,
  online,
  compact,
  tray,
  notify,
  arrive,
  onArrived,
  onDeliveries,
  onDirty,
  onRefused,
}: {
  site: Pick<Site, "id" | "name" | "time_zone">;
  online: boolean;
  compact: boolean;
  tray: Omit<
    ComponentProps<typeof SettingsTray>,
    "current" | "notify" | "onClose"
  >;
  notify: (message: string) => void;
  /** Where focus goes once the list is in: a webhook's row, or the button that opens the log. */
  arrive: WebhooksArrival | null;
  onArrived: () => void;
  onDeliveries: (
    filters: Partial<WebhookLogFilters>,
    install: WebhookInstall,
  ) => void;
  onDirty: (dirty: boolean) => void;
  /** The session or the role has ended. */
  onRefused: () => void;
}) {
  const id = useId();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const privatePanel = useRef<HTMLHeadingElement>(null);
  const logButton = useRef<HTMLButtonElement>(null);
  const refused = useRef(onRefused);
  refused.current = onRefused;
  const [desk] = useState(() =>
    createWebhooksDesk({
      api: createWebhooksApi(site.id),
      site,
      onRefused: () => refused.current(),
      onSignedOut: () => refused.current(),
    }),
  );
  const state = useSyncExternalStore(desk.subscribe, desk.get);
  const now = useMinute();
  const at: SiteTime = { timeZone: site.time_zone, now };
  const { load, webhooks, sheet, parked, ask, land } = state;

  useEffect(() => {
    desk.start();
    return desk.stop;
  }, [desk]);

  const unsaved = holdsWork(state);
  useEffect(() => {
    onDirty(unsaved);
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  // After the dialog that asked for it has closed and given focus back.
  useEffect(() => {
    if (!land) return;
    const row = land.row && document.getElementById(`${id}-${land.row}`);
    (row || pageHeading())?.focus();
    desk.landed();
  }, [land, id, desk]);

  useEffect(() => {
    if (!arrive || load === "loading") return;
    const to =
      arrive === "log"
        ? logButton.current
        : document.getElementById(`${id}-${arrive.row}`);
    (to ?? pageHeading())?.focus();
    onArrived();
  }, [arrive, load, id, onArrived]);

  const closeDrawer = () => {
    setDrawerOpen(false);
    trigger.current?.focus();
  };
  const title = t("web.webhooks.title");
  const locked = !online || state.sending !== null;
  const openLog = (filters: Partial<WebhookLogFilters>) =>
    onDeliveries(filters, state.install);
  const add = (
    <button
      type="button"
      className="hum-btn hum-btn--primary"
      disabled={locked}
      onClick={desk.add}
    >
      <Icon id="plus" size={16} />
      {t("web.webhooks.add")}
    </button>
  );
  const log = (
    <button
      ref={logButton}
      type="button"
      className="hum-btn hum-btn--secondary"
      onClick={() => openLog({})}
    >
      {t("web.webhookLog.title")}
    </button>
  );

  return (
    <>
      {compact ? (
        <div
          className={`tray-scrim${drawerOpen ? " is-open" : ""}`}
          aria-hidden="true"
          onClick={closeDrawer}
        />
      ) : null}
      {!compact || drawerOpen ? (
        <aside
          id={`${id}-drawer`}
          className={`shell-tray settings-tray${compact ? " is-drawer is-open" : ""}`}
          aria-label={sitesCopy.settings}
          onKeyDown={(event) => {
            if (compact && event.key === "Escape") closeDrawer();
          }}
        >
          <SettingsTray
            {...tray}
            notify={notify}
            current="webhooks"
            onClose={compact ? closeDrawer : undefined}
          />
        </aside>
      ) : null}

      <main className="shell-sheet sites-sheet" aria-label={title}>
        <header className="sheet-head">
          {compact ? (
            <button
              ref={trigger}
              type="button"
              className="hum-btn hum-btn--secondary sites-tray-button"
              aria-label={sitesCopy.openSettingsTray}
              aria-expanded={drawerOpen}
              aria-controls={drawerOpen ? `${id}-drawer` : undefined}
              onClick={() => setDrawerOpen(true)}
            >
              <Icon id="sidebar" size={16} />
            </button>
          ) : null}
          <nav aria-label={copy.breadcrumb}>
            <ol className="sheet-crumbs is-chevron">
              <li>{site.name}</li>
              <li aria-current="page">{title}</li>
            </ol>
          </nav>
        </header>

        <div className="sites-body">
          <div className="sites-title">
            <h1 className="hum-type-title-page">{title}</h1>
            <p className="hum-type-body">
              {t("web.webhooks.lede", { site: site.name })}
            </p>
          </div>

          <div className="settings-page">
            {!online && load === "ready" ? (
              <SheetNote
                tone="neutral"
                icon="wifi-off"
                title={t("web.webhooks.offline")}
                body={t("web.webhooks.offlineHelp")}
              />
            ) : null}
            <p className="sr-only" role="status">
              {state.said}
            </p>

            {load === "refused" ? (
              <SheetNote
                tone="neutral"
                icon="lock"
                body={t("web.webhooks.onlyAdmin", { site: site.name })}
              />
            ) : load === "failed" ? (
              <section className="form-panel">
                <LoadFailed
                  title={t("web.webhooks.loadFailed")}
                  body={
                    online
                      ? statesCopy.serverBody
                      : t("web.webhooks.loadOffline")
                  }
                  offline={!online}
                  onRetry={() => void desk.load()}
                />
              </section>
            ) : load === "loading" ? (
              <section className="form-panel">
                <SkeletonLines rows={6} label={t("web.webhooks.loading")} />
              </section>
            ) : (
              <>
                <section className="form-panel" aria-label={title}>
                  {webhooks.length === 0 ? (
                    <EmptyView
                      className="webhooks-none"
                      art={{ icon: "link" }}
                      title={t("web.webhooks.none")}
                      body={t("web.webhooks.noneHelp")}
                      actions={
                        <>
                          {log}
                          {add}
                        </>
                      }
                    />
                  ) : (
                    <>
                      <div className="form-panel-head webhooks-head">
                        <div className="webhook-actions">
                          {log}
                          {add}
                        </div>
                      </div>
                      <ul className="webhooks-list">
                        {webhooks.map((webhook) => (
                          <li key={webhook.id}>
                            <Row
                              id={`${id}-${webhook.id}`}
                              webhook={webhook}
                              at={at}
                              state={state}
                              locked={locked}
                              desk={desk}
                              onDeliveries={openLog}
                            />
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </section>
                {state.setting ? (
                  <section
                    className="form-panel"
                    aria-labelledby={`${id}-private`}
                  >
                    <h2 id={`${id}-private`} ref={privatePanel} tabIndex={-1}>
                      {t("web.webhooks.private.title")}
                    </h2>
                    <PrivateSwitches
                      id={id}
                      state={state}
                      locked={!online}
                      desk={desk}
                    />
                    {parked ? (
                      <div className="webhooks-parked">
                        <p>{t("web.webhooks.parked")}</p>
                        <Secondary
                          busy={false}
                          label={t("web.webhooks.unpark")}
                          onClick={desk.unpark}
                        />
                      </div>
                    ) : null}
                  </section>
                ) : null}
              </>
            )}
          </div>
        </div>
      </main>

      {sheet ? (
        <WebhookSheet
          sheet={sheet}
          accounts={state.accounts}
          results={state.results}
          sending={state.sending}
          desk={desk}
          online={online}
          now={now}
          timeZone={site.time_zone}
          onPrivate={() => {
            desk.park();
            requestAnimationFrame(() => {
              privatePanel.current?.focus();
              privatePanel.current?.scrollIntoView({ block: "start" });
            });
          }}
        />
      ) : null}
      {ask ? <AskDialog ask={ask} at={at} online={online} desk={desk} /> : null}
    </>
  );
}

function Row({
  id,
  webhook,
  at,
  state,
  locked,
  desk,
  onDeliveries,
}: {
  id: string;
  webhook: SiteWebhook;
  at: SiteTime;
  state: WebhooksState;
  locked: boolean;
  desk: WebhooksDesk;
  onDeliveries: (filters: Partial<WebhookLogFilters>) => void;
}) {
  const row = webhookRow(webhook, at, state.install);
  const until = oldSecretUntil(webhook, at.now);
  const secretWaits = webhook.off
    ? t("web.webhooks.failure.off")
    : until && oldSecretText(until, at.timeZone);
  const testWait = testWaits(webhook);
  const last = state.results[webhook.id];
  const result = last?.nowOn && webhook.off ? undefined : last;
  const resendable = result?.nowOn ? resendableLink(webhook) : null;
  const linked = ({ text, opens }: WebhookLink) => (
    <button
      type="button"
      className="at-link"
      onClick={() => onDeliveries(opens)}
    >
      {text}
    </button>
  );
  const actions = {
    resume: [t("web.webhooks.resume"), desk.resume],
    "switch-on": [t("web.webhooks.switchOn"), desk.resume],
    issue: [t("web.webhooks.switchOnWithSecret"), desk.issueAfterRestore],
    edit: [t("web.webhooks.editShort"), desk.edit],
  } as const;
  const [label, act] = row.action ? actions[row.action] : [];
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for a form's fields; this names one row (DESIGN.md › Webhooks).
    <div
      id={id}
      role="group"
      tabIndex={-1}
      aria-label={row.spoken}
      className="webhook-row"
    >
      <div className="webhook-text">
        <p className="webhook-name">
          {webhook.name}
          <span className={row.amber ? "is-amber" : undefined}>
            {row.amber ? <Icon id="alert" size={14} /> : null}
            {row.state}
          </span>
        </p>
        {webhook.address === null ? null : (
          <p className="webhook-address">{shortAddress(webhook.address)}</p>
        )}
        <p className="webhook-quiet">{row.facts}</p>
        {row.notes.map(({ text, amber, opens }) => (
          <p key={text} className={amber ? "webhook-amber" : "webhook-quiet"}>
            {amber ? <Icon id="alert" size={14} /> : null}
            {opens ? linked({ text, opens }) : text}
          </p>
        ))}
        {result ? (
          <p className={result.wrong ? "webhook-wrong" : "webhook-quiet"}>
            {result.wrong ? <Icon id="alert" size={14} /> : null}
            {result.text}
          </p>
        ) : null}
        {resendable ? (
          <p className="webhook-quiet">{linked(resendable)}</p>
        ) : null}
      </div>
      <div className="webhook-actions">
        {label && act ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={locked}
            aria-busy={state.sending === webhook.id || undefined}
            onClick={() => void act(webhook.id)}
          >
            {label}
          </button>
        ) : null}
        <RowMore label={t("web.webhooks.more", { name: webhook.name })}>
          <MenuItem isDisabled={locked} onAction={() => desk.edit(webhook.id)}>
            {t("web.webhooks.editShort")}
          </MenuItem>
          <MenuItem
            isDisabled={locked || testWait !== null}
            description={testWait}
            onAction={() => void desk.test(webhook.id)}
          >
            {t("web.webhooks.test.send")}
          </MenuItem>
          {webhook.off === null ? (
            <MenuItem
              isDisabled={locked}
              onAction={() => void desk.pause(webhook.id)}
            >
              {t("web.webhooks.pause")}
            </MenuItem>
          ) : webhook.off.reason === "paused" ? (
            <MenuItem
              isDisabled={locked}
              onAction={() => void desk.resume(webhook.id)}
            >
              {t("web.webhooks.resume")}
            </MenuItem>
          ) : null}
          {webhook.off?.reason === "restore" ? null : (
            <MenuItem
              isDisabled={locked || secretWaits !== null}
              description={secretWaits}
              onAction={() => desk.askTo("rotate", webhook.id)}
            >
              {t("web.webhooks.newSecret")}
            </MenuItem>
          )}
          <MenuItem onAction={() => onDeliveries({ webhookId: webhook.id })}>
            {t("web.webhooks.showDeliveries")}
          </MenuItem>
          <MenuItem
            isDisabled={locked}
            isDestructive
            onAction={() => desk.askTo("remove", webhook.id)}
          >
            {t("web.webhooks.remove")}
          </MenuItem>
        </RowMore>
      </div>
    </div>
  );
}

function PrivateSwitches({
  id,
  state: { setting, settingBusy, settingNote },
  locked,
  desk,
}: {
  id: string;
  state: WebhooksState;
  locked: boolean;
  desk: WebhooksDesk;
}) {
  if (!setting) return null;
  const allowed = setting.private_addresses;
  const row = (
    key: "https" | "http",
    label: string,
    help: string,
    on: boolean,
    off: "refused" | "https",
  ) => (
    <div
      className={`ai-row ai-switch-row${key === "http" ? " is-dependent" : ""}`}
    >
      <div className="ai-row-text">
        <span className="ai-row-label">{label}</span>
        <span className="ai-row-detail" id={`${id}-${key}`}>
          {help}
        </span>
      </div>
      <div className="ai-lane">
        <AiSwitch
          label={label}
          describedBy={`${id}-${key}`}
          checked={on}
          disabled={locked || settingBusy}
          onChange={(next) => void desk.allow(next ? key : off)}
        />
      </div>
    </div>
  );
  return (
    <>
      {row(
        "https",
        t("web.webhooks.private.allow"),
        t("web.webhooks.private.allowHelp"),
        allowed !== "refused",
        "refused",
      )}
      {allowed === "refused"
        ? null
        : row(
            "http",
            t("web.webhooks.private.http"),
            t("web.webhooks.private.httpHelp"),
            allowed === "http",
            "https",
          )}
      {settingNote ? (
        <p className="hum-field-error" role="alert">
          {settingNote}
        </p>
      ) : null}
    </>
  );
}

function AskDialog({
  ask,
  at,
  online,
  desk,
}: {
  ask: WebhookAsk;
  at: SiteTime;
  online: boolean;
  desk: WebhooksDesk;
}) {
  const words = {
    rotate: () => ({
      keep: t("web.webhooks.cancel"),
      go: t("web.webhooks.secret.issue"),
    }),
    remove: () => ({
      keep: t("web.webhooks.removeKeep"),
      go: t("web.webhooks.removeConfirm"),
    }),
    private: () => ({
      keep: t("web.webhooks.private.keep"),
      go: t("web.webhooks.private.off"),
    }),
  }[ask.kind]();
  const { title, intro } =
    ask.kind === "private"
      ? {
          title:
            ask.to === "refused"
              ? t("web.webhooks.private.offTitle")
              : t("web.webhooks.private.httpOffTitle"),
          intro: needPrivateText(ask.webhooks),
        }
      : ask.kind === "rotate"
        ? {
            title: t("web.webhooks.rotateTitle", { name: ask.webhook.name }),
            intro: t("web.webhooks.rotateBody", { time: dayFromNow(at) }),
          }
        : {
            title: t("web.webhooks.removeTitle", { name: ask.webhook.name }),
            intro: t("web.webhooks.removeBody"),
          };
  const callers = ask.kind === "remove" ? ask.webhook.called_by : [];
  return (
    <Modal
      width={480}
      className="at-confirm-sheet"
      title={title}
      intro={intro}
      busy={ask.busy}
      onClose={desk.dismiss}
      onSubmit={() => void desk.confirm()}
      body={
        callers.length === 0 ? null : (
          <ul className="webhook-callers">
            {callers.map(({ id, name }) => (
              <li key={id}>
                {t("web.webhooks.removeCalledBy", { rule: name })}
              </li>
            ))}
          </ul>
        )
      }
      bodyDescribes
      note={ask.note ?? (online ? null : t("web.webhooks.offline"))}
      actions={
        <>
          <Secondary
            busy={ask.busy}
            label={words.keep}
            onClick={desk.dismiss}
          />
          <Primary
            busy={ask.busy}
            online={online}
            destructive={ask.kind === "remove"}
            label={words.go}
            busyLabel={words.go}
          />
        </>
      }
    />
  );
}
