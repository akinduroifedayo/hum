import type { RefObject } from "react";
import {
  copy,
  type Layout,
  laterVersionMessage,
  type SyncState,
  syncPill,
} from "../shell-model.ts";
import { Icon } from "./Icon.tsx";

export function StatusBar({
  sync,
  online,
  siteName,
  layout,
  narrow,
  commandRef,
  notify,
  onReview,
  command: showCommand = true,
}: {
  /** The command menu; a guest has none, as they have no search (#152). */
  command?: boolean;
  sync: SyncState;
  online: boolean;
  siteName: string;
  layout: Layout;
  narrow: boolean;
  commandRef: RefObject<HTMLButtonElement | null>;
  notify: (message: string) => void;
  /** Opens the Conflict Inbox; without it the count is not a control. */
  onReview?: () => void;
}) {
  const review = online && sync.kind === "needs_review" && sync.count > 0;
  const pill = syncPill(
    sync.kind === "needs_review" && !review ? { kind: "synced" } : sync,
  );
  const label = online ? pill.text : copy.noConnection;
  const tone = online ? pill.tone : "clear";
  const pillClass = `sync-pill tone-${tone}${online ? "" : " is-offline"}`;
  const statusText = (
    <>
      <span className="sync-dot" aria-hidden="true" />
      <span className="status-pill-text">{label}</span>
      {narrow && review && sync.kind === "needs_review" ? (
        <span className="status-pill-count" aria-hidden="true">
          {sync.count}
        </span>
      ) : null}
    </>
  );
  const status = (
    <span className="status-sync" role="status">
      <span className="sr-only">{copy.syncLabel}</span>
      {review && onReview ? (
        <button
          type="button"
          className={pillClass}
          aria-label={label}
          onClick={onReview}
        >
          {statusText}
        </button>
      ) : (
        <span className={pillClass}>{statusText}</span>
      )}
    </span>
  );
  const command = !showCommand ? null : (
    <button
      ref={commandRef}
      type="button"
      className="status-command"
      aria-label={narrow ? copy.searchAndCommands : undefined}
      title={narrow ? copy.searchAndCommands : copy.commandMenu}
      onClick={() => notify(laterVersionMessage("commandMenu"))}
    >
      {narrow ? (
        <Icon id="search" size={20} />
      ) : (
        <>
          <span className="status-key" aria-hidden="true">
            {copy.commandKey}
          </span>
          {copy.commandMenu}
        </>
      )}
    </button>
  );

  if (narrow) {
    return (
      <div className="narrow-status">
        {command}
        {status}
      </div>
    );
  }

  return (
    <footer className="shell-status" data-theme="dark">
      {command}
      {layout === "wide" ? (
        <span className="status-site">{siteName}</span>
      ) : null}
      {status}
    </footer>
  );
}
