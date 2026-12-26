import { localClock, type ScheduleSetup } from "@hum/session";
import { type ReactNode, type RefObject, useEffect, useState } from "react";
import { commandKeycap } from "../command-menu-model.ts";
import type { ScheduleApi } from "../schedule-api.ts";
import {
  copy,
  type Layout,
  type SyncState,
  shiftRoster,
  syncStatusView,
} from "../shell-model.ts";
import { Icon } from "./Icon.tsx";
import { QuickView } from "./QuickView.tsx";

export function StatusBar({
  sync,
  online,
  siteName,
  siteId,
  personName,
  schedule,
  layout,
  narrow,
  commandRef,
  onCommand,
  onReview,
  ask,
}: {
  /** The Ask Hum button, for a person who may ask here (M5). */
  ask?: ReactNode;
  /**
   * Opens the command menu (#871). A guest has none, as they have no search
   * (#152): without it there is no button and no key hint.
   */
  onCommand?: () => void;
  sync: SyncState;
  online: boolean;
  siteName: string;
  siteId: string;
  /** Who is signed in, named in the footer. */
  personName: string;
  /** The site's crews and shifts, for the footer's people on shift. */
  schedule?: ScheduleApi;
  layout: Layout;
  narrow: boolean;
  commandRef?: RefObject<HTMLButtonElement | null>;
  /** Opens the Conflict Inbox; without it the count is not a control. */
  onReview?: () => void;
}) {
  // In sync, neither the footer nor the narrow head shows a status (#821).
  const view = syncStatusView(sync, online);
  const pillClass = view ? `sync-pill tone-${view.tone}` : "";
  const statusText = view ? (
    <>
      <Icon
        id={
          view.offline ? "wifi-off" : view.review !== null ? "alert" : "clock"
        }
        size={14}
      />
      <span className="status-pill-text">{view.text}</span>
      {narrow && view.review !== null ? (
        <span className="status-pill-count" aria-hidden="true">
          <Icon id="inbox" size={16} />
          {view.review}
        </span>
      ) : null}
    </>
  ) : null;
  // The live region stays mounted, empty in sync, so the next attention
  // state is announced; empty, it draws no box (shell.css).
  const status = (
    <span className="status-sync" role="status">
      {view ? (
        <>
          <span className="sr-only">{copy.syncLabel}</span>
          {view.review !== null && onReview ? (
            <button
              type="button"
              className={pillClass}
              aria-label={view.text}
              title={view.text}
              onClick={onReview}
            >
              {statusText}
            </button>
          ) : (
            <span className={pillClass}>{statusText}</span>
          )}
        </>
      ) : null}
    </span>
  );
  if (narrow) {
    // The narrow head keeps its search button; the footer is wide and compact only.
    return (
      <div className="narrow-status">
        {onCommand ? (
          <button
            ref={commandRef}
            type="button"
            className="status-command"
            aria-label={copy.searchAndCommands}
            aria-haspopup="dialog"
            title={copy.searchAndCommands}
            onClick={onCommand}
          >
            <Icon id="search" size={20} />
          </button>
        ) : null}
        {status}
        {ask}
      </div>
    );
  }

  return (
    <div
      className="shell-status"
      data-workspace={onCommand ? "true" : undefined}
    >
      {layout === "wide" ? (
        <span className="status-site">
          <Icon id="site" size={16} />
          {siteName}
        </span>
      ) : null}
      {schedule ? (
        <OnShift key={siteId} api={schedule} siteId={siteId} />
      ) : null}
      {status}
      <span className="status-person">{copy.signedInAs(personName)}</span>
      {onCommand ? (
        <button
          type="button"
          ref={commandRef}
          aria-haspopup="dialog"
          onClick={onCommand}
          className="status-hint"
        >
          <Icon id="search" size={16} />
          {copy.commandMenu}
          <kbd className="status-key">{commandKeycap(navigator.platform)}</kbd>
        </button>
      ) : null}
      {ask}
    </div>
  );
}

const MINUTE = 60_000;

/** People on shift now; re-read with the site, re-counted each minute. */
function OnShift({ api, siteId }: { api: ScheduleApi; siteId: string }) {
  const [setup, setSetup] = useState<ScheduleSetup | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let live = true;
    setSetup(null);
    void api.setup(siteId).then((result) => {
      if (live && result.ok) setSetup(result.value);
    });
    return () => {
      live = false;
    };
  }, [api, siteId]);
  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), MINUTE);
    return () => clearInterval(tick);
  }, []);
  if (!setup) return null;
  const roster = shiftRoster(setup, now);
  const label = copy.onShift(roster.length);
  const clock = localClock(now, setup.time_zone).clock;
  return (
    <div className="status-shift">
      <span className="site-clock" title={setup.time_zone}>
        <Icon id="clock" size={14} />
        {clock}
      </span>
      {roster.length === 0 ? (
        <span>{label}</span>
      ) : (
        <QuickView
          label={label}
          trigger={
            <>
              <Icon id="person" size={15} />
              {label}
              <Icon id="chevron-down" size={14} />
            </>
          }
        >
          {() => (
            <ul className="shift-roster">
              {roster.map((p) => (
                <li key={p.id}>
                  <Icon id="person" size={16} />
                  {p.name}
                </li>
              ))}
            </ul>
          )}
        </QuickView>
      )}
    </div>
  );
}
