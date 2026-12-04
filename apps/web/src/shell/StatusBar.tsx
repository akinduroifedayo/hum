import type { RefObject } from "react";
import {
  copy,
  type Layout,
  laterVersionMessage,
  type SyncState,
  syncPill,
} from "../shell-model.ts";

export function StatusBar({
  sync,
  online,
  siteName,
  layout,
  commandRef,
  notify,
  onReview,
}: {
  sync: SyncState;
  online: boolean;
  siteName: string;
  layout: Layout;
  commandRef: RefObject<HTMLButtonElement | null>;
  notify: (message: string) => void;
  /** Opens the Conflict Inbox; without it the count is not a control. */
  onReview?: () => void;
}) {
  const pill = syncPill(sync);
  const text = (
    <>
      <span className="sync-dot" aria-hidden="true" />
      {pill.text}
    </>
  );
  return (
    <footer className="shell-status" data-theme="dark">
      <button
        ref={commandRef}
        type="button"
        className="status-command"
        title={copy.commandMenu}
        onClick={() => notify(laterVersionMessage("commandMenu"))}
      >
        <span className="status-key" aria-hidden="true">
          {copy.commandKey}
        </span>
        {copy.commandMenu}
      </button>
      {layout === "wide" ? (
        <span className="status-site">{siteName}</span>
      ) : null}
      <span className="status-sync" role="status">
        <span className="sr-only">{copy.syncLabel}</span>
        {!online ? (
          <span className="sync-pill tone-clear is-offline">
            <span className="sync-dot" aria-hidden="true" />
            {copy.noConnection}
          </span>
        ) : sync.kind === "needs_review" && onReview ? (
          <button
            type="button"
            className={`sync-pill tone-${pill.tone}`}
            onClick={onReview}
          >
            {text}
          </button>
        ) : (
          <span className={`sync-pill tone-${pill.tone}`}>{text}</span>
        )}
      </span>
    </footer>
  );
}
