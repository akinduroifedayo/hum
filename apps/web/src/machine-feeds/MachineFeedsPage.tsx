import { t } from "@hum/i18n/web";
import type {
  MachineFeedView,
  MachineSender,
  MachineSignalView,
  Site,
} from "@hum/session";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { MenuItem } from "@/menu.tsx";
import { Select } from "@/select.tsx";
import { automaticFetch } from "../api-call.ts";
import { RowMore } from "../asset-types/RowMore.tsx";
import { Modal, Primary, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { createAssetsApi } from "../assets-api.ts";
import { SheetNote } from "../auth/Field.tsx";
import { pageHeading } from "../focus-return.ts";
import { useMinute } from "../home/useHome.ts";
import { createLocationsApi } from "../locations-api.ts";
import {
  createMachineFeedsApi,
  type MachineFailure,
} from "../machine-feeds-api.ts";
import {
  changeOpened,
  createMachineFeedsDesk,
  type MachineFeedsDesk,
} from "../machine-feeds-desk.ts";
import {
  type ChangeFailure,
  factsText,
  failureNote,
  failureText,
  feedAddress,
  feedSaved,
  keysText,
  mappingLine,
  meaningText,
  minuteTime,
  readingValue,
  renameSince,
  senderProblemText,
  stateLine,
  stateWord,
  type TurnLook,
  turnWords,
  waitingSignals,
  waitingText,
} from "../machine-feeds-model.ts";
import { CopyButton, copyText } from "../people/CopyLink.tsx";
import { ProgramName } from "../people/ProgramBadge.tsx";
import { Icon } from "../shell/Icon.tsx";
import { EmptyView, LoadFailed, SkeletonLines } from "../shell/States.tsx";
import type { VisitNotices } from "../shell/toast-line.ts";
import { copy } from "../shell-model.ts";
import { SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";
import { EventsPanel } from "./EventsPanel.tsx";
import { type Machine, SignalSheet } from "./SignalSheet.tsx";
import { TestDialog } from "./TestDialog.tsx";
import { useWhileOpen } from "./useWhileOpen.ts";

/** What is open over the page. A feed or a signal is held by id, so it always shows as last read. */
type Over =
  | { kind: "add" | "rename" | "test" | "turn-on" | "turn-off" | "remove" }
  | { kind: "signal"; signal: string | null }
  | { kind: "remove-signal"; signal: string };

/** Settings › Machine feeds (#1735). The Shell mounts one for each site, and only for its Admins. */
export function MachineFeedsPage({
  site,
  online,
  compact,
  tray,
  notices,
  settleStates,
  onDirty,
  onMachine,
  onRefused,
}: {
  site: Pick<Site, "id" | "name" | "time_zone">;
  online: boolean;
  compact: boolean;
  tray: Omit<
    ComponentProps<typeof SettingsTray>,
    "current" | "notify" | "onClose"
  >;
  /** Everything the page says goes through these, so it ends with this visit. */
  notices: VisitNotices;
  settleStates: (
    siteId: string,
    still: (feedId: string, state: string) => boolean,
  ) => void;
  onDirty: (dirty: boolean) => void;
  onMachine: (assetId: string) => void;
  /** The session or the role has ended. */
  onRefused: () => void;
}) {
  const id = useId();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const refused = useRef(onRefused);
  refused.current = onRefused;
  const { notify } = notices;
  const latest = useRef(notices);
  latest.current = notices;
  const gone = useRef<
    (feeds: readonly MachineFeedView[], notices: VisitNotices) => void
  >(() => {});
  const [openId, setOpenId] = useState<string | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const [land, setLand] = useState<string | null>(null);
  const [{ api, quiet, desk }] = useState(() => {
    const api = createMachineFeedsApi(site.id);
    return {
      api,
      quiet: createMachineFeedsApi(site.id, automaticFetch),
      desk: createMachineFeedsDesk({
        api,
        notices: () => latest.current,
        onRefused: () => refused.current(),
        onGone: (...lost) => gone.current(...lost),
        onTurned: ({ id, name, state }, { notifyState }) => {
          // With its question, or the toast would start in the dialog that closes.
          setOver(null);
          setLand("main");
          notifyState(
            state === "on"
              ? t("web.machineFeeds.said.on", { name })
              : t("web.machineFeeds.said.off", { name }),
            { site: site.id, id, state },
          );
        },
      }),
    };
  });
  const { load, feeds, busy } = useSyncExternalStore(desk.subscribe, desk.get);
  const now = useMinute();
  const feed = feeds.find((one) => one.id === openId) ?? null;
  const timeZone = site.time_zone;

  useEffect(() => {
    desk.start();
    return desk.stop;
  }, [desk]);
  useEffect(() => {
    if (online && desk.get().load === "failed") void desk.load();
  }, [online, desk]);
  // Before the page shows a new state, whoever changed it.
  useLayoutEffect(() => {
    if (load === "ready")
      settleStates(site.id, (feedId, state) =>
        feeds.some((one) => one.id === feedId && one.state === state),
      );
  }, [load, feeds, settleStates, site.id]);
  // Last good readings move while a feed is open. A sheet keeps what it opened on.
  const refresh = useCallback(() => desk.load(quiet), [desk, quiet]);
  useWhileOpen(refresh, online && openId !== null && over === null && !busy);
  // After a dialog has closed and given focus back, or a feed opened or closed.
  useEffect(() => {
    if (land === null) return;
    (document.getElementById(`${id}-${land}`) ?? pageHeading())?.focus();
    setLand(null);
  }, [land, id]);

  const closeDrawer = () => {
    setDrawerOpen(false);
    trigger.current?.focus();
  };
  const show = (feedId: string | null) => {
    const was = openId;
    setOpenId(feedId);
    setLand(feedId ? "title" : (was ?? "title"));
  };
  gone.current = (feeds, { notify }) => {
    const lost = feeds.find(({ id }) => id === openId);
    if (!lost) return;
    setOver(null);
    notify(t("web.machineFeeds.said.wasRemoved", { name: lost.name }));
    show(null);
  };
  const saved = (message: string, to?: string) => {
    setOver(null);
    notify(message);
    if (to) setLand(to);
  };
  const close = () => {
    setOver(null);
    // With no signal left, the button that opened the dialog is off.
    if (over?.kind === "turn-on" && feed?.signals.length === 0)
      setLand("signals");
  };

  const page = t("web.machineFeeds.title");
  const title = feed?.name ?? page;
  const locked = !online || busy;
  const add = (
    <button
      type="button"
      className="hum-btn hum-btn--primary"
      disabled={locked}
      onClick={() => setOver({ kind: "add" })}
    >
      <Icon id="plus" size={16} />
      {t("web.machineFeeds.add")}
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
            current="machine-feeds"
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
          <nav className="at-crumbs-nav" aria-label={copy.breadcrumb}>
            <ol
              className={`sheet-crumbs is-chevron${feed ? " at-crumbs mf-crumbs" : ""}`}
            >
              <li>
                <span className="at-crumb">{site.name}</span>
              </li>
              {feed ? (
                <>
                  <li className="mf-back">
                    <button
                      type="button"
                      className="at-link"
                      onClick={() => show(null)}
                    >
                      {page}
                    </button>
                  </li>
                  <li aria-current="page">
                    <span className="at-crumb" title={feed.name}>
                      {feed.name}
                    </span>
                  </li>
                </>
              ) : (
                <li aria-current="page">{page}</li>
              )}
            </ol>
          </nav>
        </header>

        <div className="sites-body">
          {feed ? null : (
            <div className="sites-title">
              <h1
                id={`${id}-title`}
                tabIndex={-1}
                className="hum-type-title-page"
              >
                {page}
              </h1>
              <p className="hum-type-body">
                {t("web.machineFeeds.lede", { site: site.name })}
              </p>
            </div>
          )}

          <div className="settings-page mf-page">
            {!online && load === "ready" ? (
              <SheetNote
                tone="neutral"
                icon="wifi-off"
                title={t("web.machineFeeds.offline")}
                body={t("web.machineFeeds.offlineHelp")}
              />
            ) : null}
            {load === "refused" ? (
              <SheetNote
                tone="neutral"
                icon="lock"
                body={t("web.machineFeeds.onlyAdmin", { site: site.name })}
              />
            ) : load === "failed" ? (
              <section className="form-panel">
                <LoadFailed
                  title={t("web.machineFeeds.loadFailed")}
                  body={
                    online
                      ? statesCopy.serverBody
                      : t("web.machineFeeds.loadOffline")
                  }
                  offline={!online}
                  onRetry={() => void desk.load()}
                />
              </section>
            ) : load === "loading" ? (
              <section className="form-panel">
                <SkeletonLines rows={6} label={t("web.machineFeeds.loading")} />
              </section>
            ) : feed ? (
              <>
                <FeedHead
                  id={id}
                  feed={feed}
                  siteId={site.id}
                  timeZone={timeZone}
                  locked={locked}
                  onOver={setOver}
                />
                <SignalsPanel
                  id={id}
                  feed={feed}
                  timeZone={timeZone}
                  locked={locked}
                  onOver={setOver}
                />
                <EventsPanel
                  key={feed.id}
                  feedId={feed.id}
                  timeZone={timeZone}
                  now={now}
                  api={api}
                  quiet={quiet}
                  online={online}
                  onFailure={desk.heard}
                  onMachine={onMachine}
                />
              </>
            ) : (
              <section className="form-panel" aria-label={page}>
                {feeds.length === 0 ? (
                  <EmptyView
                    className="webhooks-none"
                    art={{ icon: "source-sensor" }}
                    title={t("web.machineFeeds.none")}
                    body={t("web.machineFeeds.noneHelp")}
                    actions={add}
                  />
                ) : (
                  <>
                    <div className="form-panel-head webhooks-head">
                      <div className="webhook-actions">{add}</div>
                    </div>
                    <ul className="webhooks-list">
                      {feeds.map((one) => (
                        <li key={one.id} className="webhook-row">
                          <FeedRow
                            id={`${id}-${one.id}`}
                            feed={one}
                            onOpen={() => show(one.id)}
                          />
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            )}
          </div>
        </div>
      </main>

      {over?.kind === "add" ? (
        <FeedDialog
          desk={desk}
          loadSenders={api.senders}
          busy={busy}
          online={online}
          onDirty={onDirty}
          onClose={close}
          onSaved={(message, feedId) => {
            saved(message);
            show(feedId);
          }}
        />
      ) : null}
      {over && feed ? (
        <FeedOver
          over={over}
          feed={feed}
          site={site}
          desk={desk}
          api={api}
          quiet={quiet}
          busy={busy}
          online={online}
          onDirty={onDirty}
          onClose={close}
          onSaved={saved}
          onRemoved={(name) => {
            saved(t("web.machineFeeds.said.removed", { name }));
            show(null);
          }}
        />
      ) : null}
    </>
  );
}

/** The dialogs and the sheet that need an open feed. */
function FeedOver({
  over,
  feed,
  site,
  desk,
  api,
  quiet,
  busy,
  online,
  onDirty,
  onClose,
  onSaved,
  onRemoved,
}: {
  over: Over;
  feed: MachineFeedView;
  site: Pick<Site, "id" | "name" | "time_zone">;
  desk: MachineFeedsDesk;
  api: ReturnType<typeof createMachineFeedsApi>;
  quiet: ReturnType<typeof createMachineFeedsApi>;
  busy: boolean;
  online: boolean;
  onDirty: (dirty: boolean) => void;
  onClose: () => void;
  onSaved: (message: string, land?: string) => void;
  onRemoved: (name: string) => void;
}) {
  const machines = useMachines(site.id, over.kind === "signal");
  // Hum refuses to remove a later one than the Admin was asked about.
  const [opened] = useState(feed);
  const { name } = feed;
  const ask = { desk, busy, online, onClose };
  switch (over.kind) {
    case "add":
      return null;
    case "rename":
      return (
        <FeedDialog
          feed={feed}
          desk={desk}
          loadSenders={api.senders}
          busy={busy}
          online={online}
          onDirty={onDirty}
          onClose={onClose}
          onSaved={(message) => onSaved(message)}
        />
      );
    case "test":
      return (
        <TestDialog
          feed={feed}
          siteId={site.id}
          timeZone={site.time_zone}
          api={api}
          quiet={quiet}
          online={online}
          onFailure={desk.heard}
          onClose={onClose}
        />
      );
    case "signal": {
      const signal = feed.signals.find(({ id }) => id === over.signal) ?? null;
      return (
        <SignalSheet
          key={over.signal}
          feed={feed}
          signal={signal}
          machines={machines}
          desk={desk}
          busy={busy}
          online={online}
          onDirty={onDirty}
          onSaved={(message) => onSaved(message)}
          onClose={onClose}
        />
      );
    }
    case "turn-on":
      return <TurnAsk key="on" {...ask} to="on" {...{ feed, site }} />;
    case "turn-off":
      return <TurnAsk key="off" {...ask} to="off" {...{ feed, site }} />;
    case "remove":
      return (
        <Ask
          {...ask}
          destructive
          title={t("web.machineFeeds.remove.title", { name })}
          intro={t("web.machineFeeds.remove.body")}
          keep={t("web.machineFeeds.remove.keep")}
          go={t("web.machineFeeds.remove.go")}
          send={() => desk.remove(opened)}
          onDone={() => onRemoved(name)}
        />
      );
    case "remove-signal": {
      const signal = opened.signals.find(({ id }) => id === over.signal);
      if (!signal) return null;
      return (
        <Ask
          {...ask}
          destructive
          title={t("web.machineFeeds.remove.title", { name: signal.name })}
          intro={t("web.machineFeeds.remove.signalBody")}
          keep={t("web.machineFeeds.remove.keep")}
          go={t("web.machineFeeds.remove.go")}
          send={async () => {
            const failure = await desk.change((api) =>
              api.removeSignal(feed.id, signal.id, signal.mapping),
            );
            const left = desk.get().feeds.find(({ id }) => id === feed.id);
            if (
              !failure ||
              !left ||
              left.signals.some(({ id }) => id === signal.id)
            )
              return failure;
            onSaved(
              t("web.machineFeeds.said.wasRemoved", { name: signal.name }),
              "signals",
            );
            return "shown";
          }}
          onDone={() =>
            onSaved(
              t("web.machineFeeds.said.removed", { name: signal.name }),
              "signals",
            )
          }
        />
      );
    }
  }
}

/** The site's machines with where each is, read when a form needs them. */
function useMachines(siteId: string, wanted: boolean) {
  const [machines, setMachines] = useState<
    readonly Machine[] | "failed" | null
  >(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void Promise.all([
      createAssetsApi().list(siteId),
      createLocationsApi().list(siteId),
    ]).then(([assets, locations]) => {
      if (!live) return;
      if (!assets.ok) return setMachines("failed");
      const places = new Map(
        locations.ok
          ? locations.value.locations.map(({ id, name }) => [id, name])
          : [],
      );
      setMachines(
        assets.value.assets.map(({ id, code, name, location_id }) => {
          const detail = places.get(location_id);
          return { id, code, name, ...(detail ? { detail } : {}) };
        }),
      );
    });
    return () => {
      live = false;
    };
  }, [siteId, wanted]);
  return machines;
}

function Amber({ text }: { text: string }) {
  return (
    <p className="webhook-amber">
      <Icon id="warning" size={14} />
      <span>{text}</span>
    </p>
  );
}
function Warnings({ feed }: { feed: MachineFeedView }) {
  const problem = senderProblemText(feed);
  const waiting = waitingSignals(feed).length;
  return (
    <>
      {problem ? <Amber text={problem} /> : null}
      {waiting > 0 ? (
        <Amber text={t("web.machineFeeds.changed", { count: waiting })} />
      ) : null}
    </>
  );
}

function FeedRow({
  id,
  feed,
  onOpen,
}: {
  id: string;
  feed: MachineFeedView;
  onOpen: () => void;
}) {
  return (
    <div className="webhook-text">
      <p className="webhook-name">
        <button
          id={id}
          type="button"
          className="mf-open"
          aria-label={t("web.machineFeeds.open", { name: feed.name })}
          onClick={onOpen}
        >
          {feed.name}
        </button>
        <span>{stateWord(feed.state)}</span>
      </p>
      <p className="webhook-quiet">{factsText(feed)}</p>
      <Warnings feed={feed} />
    </div>
  );
}

function FeedHead({
  id,
  feed,
  siteId,
  timeZone,
  locked,
  onOver,
}: {
  id: string;
  feed: MachineFeedView;
  siteId: string;
  timeZone: string;
  locked: boolean;
  onOver: (over: Over) => void;
}) {
  const { name, state, sender, signals } = feed;
  const on = state === "on";
  const waiting = waitingSignals(feed).length > 0;
  const keys = keysText(sender.keys);
  const address = feedAddress(window.location.origin, siteId, feed.id, false);
  return (
    <section className="form-panel mf-feed" aria-labelledby={`${id}-title`}>
      <div className="mf-feed-top">
        <div className="mf-feed-text">
          <h1 id={`${id}-title`} tabIndex={-1} className="hum-type-title-page">
            {name}
          </h1>
          <p className="mf-quiet">{stateLine(feed, timeZone)}</p>
          <p className="mf-sender">
            <span className="mf-quiet">{t("web.machineFeeds.sendsAs")}</span>
            <ProgramName kind="integration" name={sender.name} />
            {keys ? <span className="webhook-mono mf-key">{keys}</span> : null}
          </p>
          <Warnings feed={feed} />
        </div>
        <div className="webhook-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => onOver({ kind: "test" })}
          >
            {t("web.machineFeeds.testEvent")}
          </button>
          {on && !waiting ? (
            <button
              id={`${id}-main`}
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={locked}
              onClick={() => onOver({ kind: "turn-off" })}
            >
              {t("web.machineFeeds.turnOff")}
            </button>
          ) : (
            <button
              id={`${id}-main`}
              type="button"
              className="hum-btn hum-btn--primary"
              disabled={locked || signals.length === 0}
              aria-describedby={
                signals.length === 0 ? `${id}-needs` : undefined
              }
              onClick={() => onOver({ kind: "turn-on" })}
            >
              {on
                ? t("web.machineFeeds.turnOnChanges")
                : t("web.machineFeeds.turnOn")}
            </button>
          )}
          <RowMore label={t("web.machineFeeds.more", { name })}>
            {on && waiting ? (
              <MenuItem
                isDisabled={locked}
                onAction={() => onOver({ kind: "turn-off" })}
              >
                {t("web.machineFeeds.turnOff")}
              </MenuItem>
            ) : null}
            <MenuItem
              isDisabled={locked}
              onAction={() => onOver({ kind: "rename" })}
            >
              {t("web.machineFeeds.rename")}
            </MenuItem>
            <MenuItem
              isDisabled={locked}
              onAction={() => onOver({ kind: "remove" })}
            >
              {t("web.machineFeeds.remove")}
            </MenuItem>
          </RowMore>
        </div>
      </div>
      {signals.length === 0 ? (
        <p id={`${id}-needs`} className="mf-quiet">
          {t("web.machineFeeds.needsSignal")}
        </p>
      ) : null}
      <div className="mf-address">
        <span className="mf-quiet">{t("web.machineFeeds.address")}</span>
        <code>{address}</code>
        <CopyButton
          text
          label={t("web.machineFeeds.copyAddress")}
          onCopy={() => copyText(Promise.resolve(address))}
        />
      </div>
    </section>
  );
}

function SignalsPanel({
  id,
  feed,
  timeZone,
  locked,
  onOver,
}: {
  id: string;
  feed: MachineFeedView;
  timeZone: string;
  locked: boolean;
  onOver: (over: Over) => void;
}) {
  const { signals } = feed;
  return (
    <section
      className="form-panel mf-signals"
      aria-labelledby={`${id}-signals`}
    >
      <div className="form-panel-head mf-head">
        <h2 id={`${id}-signals`} tabIndex={-1}>
          {t("web.machineFeeds.signals")}{" "}
          <span className="at-count">{signals.length}</span>
        </h2>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={locked}
          onClick={() => onOver({ kind: "signal", signal: null })}
        >
          <Icon id="plus" size={14} />
          {t("web.machineFeeds.signal.add")}
        </button>
      </div>
      {signals.length === 0 ? (
        <p className="mf-quiet">{t("web.machineFeeds.signals.none")}</p>
      ) : (
        <table className="loc-table mf-table mf-signal-table">
          <thead>
            <tr>
              <th scope="col">{t("web.machineFeeds.signal.name")}</th>
              <th scope="col">{t("web.machineFeeds.signal.machine")}</th>
              <th scope="col">{t("web.machineFeeds.signal.meaningColumn")}</th>
              <th scope="col">{t("web.machineFeeds.signal.unit")}</th>
              <th scope="col">{t("web.machineFeeds.signal.lastGood")}</th>
              <th scope="col">
                <span className="sr-only">{t("web.meters.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {signals.map((signal) => (
              <tr key={signal.id}>
                <td className="mf-lead">
                  <button
                    type="button"
                    className="mf-open webhook-mono"
                    onClick={() =>
                      onOver({ kind: "signal", signal: signal.id })
                    }
                  >
                    {signal.name}
                  </button>
                  <SignalState feed={feed} signal={signal} />
                </td>
                <td data-label={t("web.machineFeeds.signal.machine")}>
                  {signal.asset_name}
                  <small className="mf-quiet webhook-mono">
                    {signal.asset_code}
                  </small>
                </td>
                <td data-label={t("web.machineFeeds.signal.meaningColumn")}>
                  {meaningText(signal.meaning)}
                  <small className="mf-quiet">{mappingLine(signal)}</small>
                </td>
                <td data-label={t("web.machineFeeds.signal.unit")}>
                  {signal.unit ?? t("web.machineFeeds.signal.noUnit")}
                </td>
                <td data-label={t("web.machineFeeds.signal.lastGood")}>
                  {signal.last_good ? (
                    <>
                      {readingValue(signal.last_good.reading)}
                      <small className="mf-quiet">
                        {minuteTime(signal.last_good.observed_at, timeZone)}
                      </small>
                    </>
                  ) : (
                    t("web.machineFeeds.signal.noneYet")
                  )}
                </td>
                <td className="mf-more">
                  <RowMore
                    label={t("web.machineFeeds.more", { name: signal.name })}
                  >
                    <MenuItem
                      isDisabled={locked}
                      onAction={() =>
                        onOver({ kind: "remove-signal", signal: signal.id })
                      }
                    >
                      {t("web.machineFeeds.remove")}
                    </MenuItem>
                  </RowMore>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function SignalState({
  feed,
  signal,
}: {
  feed: MachineFeedView;
  signal: MachineSignalView;
}) {
  const text = waitingText(feed, signal);
  return text ? <small className="mf-amber">{text}</small> : null;
}

/** Turning a feed on or off, as it was read when this opened. */
export function TurnAsk({
  to,
  feed,
  site,
  ...ask
}: {
  to: "on" | "off";
  feed: MachineFeedView;
  site: Pick<Site, "name" | "time_zone">;
} & Pick<ComponentProps<typeof Ask>, "desk" | "busy" | "online" | "onClose">) {
  // A read that lands while this is open doesn't replace what the Admin is answering.
  // Once Hum has refused it, the dialog only closes. To go on they open it again.
  const [{ read, look }, setShown] = useState<{
    read: MachineFeedView;
    look: TurnLook;
  }>({ read: feed, look: "opened" });
  const words = turnWords(to, read, look, site.name, site.time_zone);
  return (
    <Ask
      {...ask}
      title={words.title}
      intro={words.intro}
      keep={words.keep}
      go={words.go}
      notice={words.notice}
      readFirst={words.readFirst}
      body={
        <>
          {words.lines.length > 0 ? (
            <ul className="webhook-callers">
              {words.lines.map(({ text, waiting }) => (
                <li key={text}>
                  {text}
                  {waiting ? (
                    <small className="mf-amber">{waiting}</small>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {words.go === null ? null : (
            <>
              {to === "on" ? <p>{t("web.machineFeeds.on.cannot")}</p> : null}
              <p className="mf-quiet">{t("web.machineFeeds.on.recorded")}</p>
            </>
          )}
        </>
      }
      send={async () => {
        const answer = await ask.desk.turn(to, read);
        if (answer.look === "opened") return answer.failure;
        // Drawn before the next key or tap, so a held Enter can't send it again.
        flushSync(() => setShown({ read: answer.read, look: answer.look }));
        return "shown";
      }}
    />
  );
}

/** One question, and what came of it when Hum said no. */
function Ask({
  title,
  intro,
  body = null,
  keep,
  go,
  destructive = false,
  notice = null,
  readFirst = false,
  desk,
  busy,
  online,
  send,
  onDone,
  onClose,
}: {
  title: string;
  intro: string;
  body?: ComponentProps<typeof Modal>["body"];
  keep: string;
  /** Null when there is nothing left to confirm. */
  go: string | null;
  destructive?: boolean;
  /** Why the question is not the one it opened with. */
  notice?: string | null;
  /** The notice takes focus, not Close. */
  readFirst?: boolean;
  desk: MachineFeedsDesk;
  busy: boolean;
  online: boolean;
  /** `shown`: the question itself now says what happened. */
  send: () => Promise<ChangeFailure | "shown" | null>;
  /** Not for a turn on or off: the desk tells the page (`onTurned`). */
  onDone?: () => void;
  onClose: () => void;
}) {
  const id = useId();
  const [failed, setFailed] = useState<ChangeFailure | null>(null);
  const noticed = useRef<HTMLDivElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  // The question gave way to a notice, and the button that had focus is gone.
  useLayoutEffect(() => {
    if (notice !== null) (readFirst ? noticed : closer).current?.focus();
  }, [notice, readFirst]);
  async function confirm() {
    setFailed(null);
    const failure = await send();
    // Leaving meanwhile drops the page's feeds, and the answer with them.
    if (desk.get().load === "loading" || failure === "shown") return;
    if (failure) setFailed(failure);
    else onDone?.();
  }
  return (
    <Modal
      width={480}
      className="at-confirm-sheet mf-ask"
      title={title}
      intro={intro}
      busy={busy}
      onClose={onClose}
      onSubmit={() => {
        if (go !== null) void confirm();
      }}
      body={
        notice === null ? (
          body
        ) : (
          <>
            <div
              ref={noticed}
              id={`${id}-notice`}
              tabIndex={-1}
              className="webhook-lost"
            >
              <SheetNote tone="neutral" icon="alert" body={notice} />
            </div>
            {body}
          </>
        )
      }
      bodyDescribes
      note={failureNote(
        failed,
        { online, offline: !navigator.onLine },
        destructive ? "removal" : "change",
      )}
      actions={
        go === null ? (
          <button
            ref={closer}
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-describedby={`${id}-notice`}
            onKeyDown={(event) => {
              if (event.repeat) event.preventDefault();
            }}
            onClick={(event) => {
              if (event.detail < 2) onClose();
            }}
          >
            {keep}
          </button>
        ) : (
          <>
            <Secondary busy={busy} label={keep} onClick={onClose} />
            <Primary
              busy={busy}
              online={online}
              destructive={destructive}
              label={go}
              busyLabel={go}
            />
          </>
        )
      }
    />
  );
}

/** Adding a feed, or giving one another name. Who sends is chosen once. */
export function FeedDialog({
  feed: opened,
  desk,
  loadSenders,
  busy,
  online,
  onDirty,
  onSaved,
  onClose,
}: {
  /** As the dialog opens on it. A read that lands later doesn't replace it. */
  feed?: MachineFeedView;
  desk: MachineFeedsDesk;
  loadSenders: ReturnType<typeof createMachineFeedsApi>["senders"];
  busy: boolean;
  online: boolean;
  onDirty: (dirty: boolean) => void;
  onSaved: (message: string, id: string) => void;
  onClose: () => void;
}) {
  const [newId] = useState(() => crypto.randomUUID());
  // A save asks for the name the dialog shows, so it never replaces a later one.
  const [feed, setFeed] = useState(opened);
  const [name, setName] = useState(feed?.name ?? "");
  const typed = useRef(false);
  const [sender, setSender] = useState("");
  const [senders, setSenders] = useState<readonly MachineSender[] | null>(null);
  const [problems, setProblems] = useState<{ name?: string; sender?: string }>(
    {},
  );
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState<MachineFailure | null>(null);
  const dirty = name !== (feed?.name ?? "") || sender !== "";
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  const adding = feed === undefined;
  const readSenders = useCallback(async () => {
    setNote(null);
    const answer = await loadSenders();
    if (answer.ok) setSenders(answer.value);
    else {
      setNote(t("web.machineFeeds.failure.senders"));
      desk.heard(answer.error);
    }
  }, [loadSenders, desk]);
  useEffect(() => {
    if (adding && online) void readSenders();
  }, [adding, online, readSenders]);

  async function save() {
    const wrong = {
      ...(name.trim() ? {} : { name: t("web.machineFeeds.problem.blank") }),
      ...(!adding || sender
        ? {}
        : { sender: t("web.machineFeeds.problem.choose") }),
    };
    setProblems(wrong);
    if (Object.keys(wrong).length > 0) return;
    setNote(null);
    setFailed(null);
    const find = (feeds: readonly MachineFeedView[]) =>
      feeds.find(({ id }) => id === (feed?.id ?? newId));
    const { failure, now } = await changeOpened(
      desk,
      (api) =>
        feed
          ? api.rename(feed.id, { version: feed.version, name: name.trim() })
          : api.create({ id: newId, name: name.trim(), sender_id: sender }),
      find,
    );
    if (!failure) {
      const saved = find(desk.get().feeds);
      // Leaving meanwhile drops the page's feeds, and the answer with them.
      if (saved)
        onSaved(
          feedSaved(
            { name: name.trim(), ...(adding && { sender_id: sender }) },
            saved,
          ),
          saved.id,
        );
      return;
    }
    if (feed && now) {
      // With nothing typed there is no name to lose.
      const shown = !typed.current && typeof now === "object";
      if (shown) {
        setFeed(now);
        setName(now.name);
      }
      setNote(renameSince(now, shown));
      return;
    }
    const text = failureText(failure);
    if (
      failure.error === "name_taken" ||
      (failure.error === "invalid" && failure.field === "name")
    )
      setProblems({ name: text });
    else if (failure.error === "sender_unavailable")
      setProblems({ sender: text });
    else setFailed(failure);
  }
  const none = adding && senders?.length === 0;
  return (
    <Modal
      width={480}
      title={
        feed
          ? t("web.machineFeeds.rename.title", { name: feed.name })
          : t("web.machineFeeds.add")
      }
      intro=""
      busy={busy}
      onClose={onClose}
      onSubmit={() => void save()}
      note={note ?? failureNote(failed, { online, offline: !navigator.onLine })}
      body={
        <div className="webhook-form">
          <Row label={t("web.machineFeeds.field.name")} error={problems.name}>
            {(control) => (
              <input
                {...control}
                className="hum-input"
                autoComplete="off"
                value={name}
                readOnly={busy}
                onChange={(e) => {
                  typed.current = true;
                  setName(e.target.value);
                  setProblems((was) => ({ ...was, name: undefined }));
                }}
              />
            )}
          </Row>
          {adding ? (
            <Row
              label={t("web.machineFeeds.field.sender")}
              error={problems.sender}
              help={
                none
                  ? t("web.machineFeeds.senderNone")
                  : t("web.machineFeeds.senderHelp")
              }
            >
              {(control) => (
                <Select
                  {...control}
                  className="hum-input"
                  value={sender}
                  disabled={busy || !senders?.length}
                  onChange={(e) => {
                    setSender(e.target.value);
                    setProblems((was) => ({ ...was, sender: undefined }));
                  }}
                >
                  {sender ? null : (
                    <option value="">{t("web.machineFeeds.choose")}</option>
                  )}
                  {(senders ?? []).map((one) => (
                    <option key={one.id} value={one.id}>
                      {one.name}
                    </option>
                  ))}
                </Select>
              )}
            </Row>
          ) : null}
        </div>
      }
      actions={
        <>
          <Secondary
            busy={busy}
            label={t("web.machineFeeds.cancel")}
            onClick={onClose}
          />
          <Primary
            busy={busy}
            online={online}
            disabled={none}
            label={t("web.machineFeeds.save")}
            busyLabel={t("web.machineFeeds.save")}
          />
        </>
      }
    />
  );
}
