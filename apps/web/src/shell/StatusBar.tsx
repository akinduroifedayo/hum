import type { ScheduleSetup } from "@hum/session";
import { type RefObject, useEffect, useState } from "react";
import { commandKeycap } from "../command-menu-model.ts";
import type { ScheduleApi } from "../schedule-api.ts";
import {
  copy,
  type Layout,
  peopleOnShift,
  type SyncState,
  syncStatusView,
} from "../shell-model.ts";
import { Icon } from "./Icon.tsx";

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
}: {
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
  const pillClass = view
    ? `sync-pill tone-${view.tone}${view.offline ? " is-offline" : ""}`
    : "";
  const statusText = view ? (
    <>
      <span className="sync-dot" aria-hidden="true" />
      <span className="status-pill-text">{view.text}</span>
      {narrow && view.review !== null ? (
        <span className="status-pill-count" aria-hidden="true">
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
      </div>
    );
  }

  // One link only, the review pill; the rest is read-only (DESIGN.md "Pass 2
  // look › Web rail and footer"). The key hint is a hint, not a control:
  // ⌘K or Ctrl+K opens the command menu from the shell.
  return (
    <footer className="shell-status">
      {status}
      {layout === "wide" ? (
        <span className="status-site">{siteName}</span>
      ) : null}
      {schedule ? <OnShift api={schedule} siteId={siteId} /> : null}
      <span className="status-person">{copy.signedInAs(personName)}</span>
      {onCommand ? (
        <span className="status-hint">
          <kbd className="status-key">{commandKeycap(navigator.platform)}</kbd>
          {copy.commandMenu}
        </span>
      ) : null}
    </footer>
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
  return (
    <span className="status-shift">
      {copy.onShift(peopleOnShift(setup, now))}
    </span>
  );
}
