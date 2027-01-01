// The four DESIGN.md states every page draws the same way: Empty (with the
// Plate scene or a signal tile), Loading (a static skeleton), Error (the
// redline pill, a title, a body and Try again) and Offline (the neutral note
// with the no-connection glyph). #659 #661 #662 #664 #668 #677.
import { plateScenes } from "@hum/session";
import { type ReactNode, useEffect, useRef } from "react";
import { Badge } from "@/badge.tsx";
import type { IconId } from "../shell-model.ts";
import { statesCopy } from "../states-copy.ts";
import { Icon } from "./Icon.tsx";
import { reconnectWatch } from "./reconnect.ts";

const plateSrc = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(plateScenes.emptyLight)}`;

/**
 * A whole view with nothing in it yet. The Plate scene shows in light only.
 * With no `art` it is text only, as a search with no match is.
 */
export function EmptyView({
  art,
  title,
  body,
  detail,
  actions,
  className,
}: {
  art?: "plate" | { icon: IconId; tone?: "clear" };
  title: string;
  body?: string;
  /** A line under the body, such as what was decided today. */
  detail?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`sheet-empty state-empty${className ? ` ${className}` : ""}`}
    >
      {art === "plate" ? (
        <img
          className="state-plate"
          src={plateSrc}
          alt=""
          width={200}
          height={133}
        />
      ) : art ? (
        <span className={`state-tile${art.tone ? ` is-${art.tone}` : ""}`}>
          <Icon id={art.icon} size={24} />
        </span>
      ) : null}
      <h2 className="hum-type-title-section">{title}</h2>
      {body ? <p className="hum-type-body sheet-empty-body">{body}</p> : null}
      {detail}
      {actions ? <div className="sheet-actions">{actions}</div> : null}
    </div>
  );
}

/**
 * An all-done state (DESIGN.md Quiet and empty states, "The quiet line,
 * measured", #822): the green check and the state's title in Section title
 * type, flat where the screen's first row would start. No card, tile or
 * button; a way onwards is the screen's own list row under it. The check is
 * decoration and the sentence plain text: no heading, no live region.
 */
export function QuietLine({ text }: { text: string }) {
  return (
    <p className="hum-type-title-section state-quiet">
      <Icon id="check" size={20} />
      <span>{text}</span>
    </p>
  );
}

/** The redline `Load failed` pill: the alert mark and the word. */
export function LoadFailedPill() {
  return (
    <Badge color="redline" className="state-failed-pill">
      {statesCopy.loadFailed}
    </Badge>
  );
}

/** Try again, always the secondary button with the sync icon. */
export function TryAgain({
  onClick,
  disabled,
  busy,
  keepsFocus,
  label = statesCopy.tryAgain,
}: {
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  /** It keeps focus while it can't be pressed, as a disabled one doesn't. */
  keepsFocus?: boolean;
  label?: string;
}) {
  if (keepsFocus)
    return (
      <button
        type="button"
        className={`hum-btn hum-btn--secondary${disabled && !busy ? " is-locked" : ""}`}
        aria-disabled={disabled || busy || undefined}
        aria-busy={busy || undefined}
        onClick={({ currentTarget }) => {
          if (disabled || busy) return;
          // Not every browser gives a button focus when it's pressed.
          currentTarget.focus({ preventScroll: true });
          onClick();
        }}
      >
        <Icon id="refresh" size={14} />
        {label}
      </button>
    );
  return (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      <Icon id="refresh" size={14} />
      {label}
    </button>
  );
}

/**
 * A view that didn't load. Online it leads with the redline pill and Try
 * again; offline the no-connection glyph takes the pill's place, there is no
 * Try again, and the view reloads itself when the connection comes back.
 */
export function LoadFailed({
  title,
  body,
  offline = false,
  onRetry,
  busy,
  disabled,
  keepsFocus,
  detail,
  actions,
  className,
  level = 2,
  failures,
}: {
  title: string;
  body: string;
  offline?: boolean;
  /** `1` where the state's title is the page's one heading (#706). */
  level?: 1 | 2;
  /** A line under the body, such as when Hum last tried. */
  detail?: ReactNode;
  /** Ways out that stay offline too, before Try again. */
  actions?: ReactNode;
  onRetry?: () => void;
  busy?: boolean;
  disabled?: boolean;
  /** Try again keeps focus while it reads. */
  keepsFocus?: boolean;
  className?: string;
  /** How many times it failed, so each is said, though its words are the same. */
  failures?: number;
}) {
  const retry = useRef(onRetry);
  retry.current = onRetry;
  const reconnected = useRef(reconnectWatch(offline));
  useEffect(() => {
    if (reconnected.current(offline)) retry.current?.();
  }, [offline]);
  return (
    <div
      className={`state-failed${offline ? " state-offline" : ""}${className ? ` ${className}` : ""}`}
      role="alert"
    >
      {offline ? <Icon id="wifi-off" size={20} /> : <LoadFailedPill />}
      {level === 1 ? (
        <h1 className="hum-type-title-section" key={failures}>
          {title}
        </h1>
      ) : (
        <h2 className="hum-type-title-section" key={failures}>
          {title}
        </h2>
      )}
      <p className="hum-type-body">{body}</p>
      {detail}
      {actions || (onRetry && !offline) ? (
        <div className="state-failed-actions">
          {actions}
          {onRetry && !offline ? (
            <TryAgain
              onClick={onRetry}
              busy={busy}
              disabled={disabled}
              keepsFocus={keepsFocus}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The neutral offline note: the glyph, `No connection`, and what to do. */
export function OfflineNote({
  body,
  action,
  className,
}: {
  body: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`auth-note tone-neutral state-offline${className ? ` ${className}` : ""}`}
    >
      <Icon id="wifi-off" size={16} />
      <div role="status">
        <p className="auth-note-title">{statesCopy.noConnection}</p>
        <p>{body}</p>
      </div>
      {action ? <div className="auth-note-action">{action}</div> : null}
    </div>
  );
}

/**
 * A section inside an open record that didn't load. Online it is the Error
 * block with Try again; offline it is the inset offline note with the
 * section's own body and no Try again, and it reloads when the connection
 * comes back. A whole view with nothing loaded uses LoadFailed instead.
 */
export function SectionLoadFailed({
  title,
  body,
  offlineBody,
  offline,
  onRetry,
  className,
}: {
  title: string;
  body: string;
  offlineBody: string;
  offline: boolean;
  onRetry: () => void;
  className?: string;
}) {
  const retry = useRef(onRetry);
  retry.current = onRetry;
  const reconnected = useRef(reconnectWatch(offline));
  useEffect(() => {
    if (reconnected.current(offline)) retry.current();
  }, [offline]);
  if (offline)
    return <OfflineNote className="state-section-offline" body={offlineBody} />;
  return (
    <LoadFailed
      className={className}
      title={title}
      body={body}
      onRetry={onRetry}
    />
  );
}

const defaultWidths = ["72%", "56%", "64%", "40%"];

/** The first online load: static bars, no shimmer, read out as busy. */
export function SkeletonLines({
  rows = 3,
  widths = defaultWidths,
  label,
}: {
  rows?: number;
  widths?: readonly string[];
  label: string;
}) {
  return (
    <div className="state-skeleton" role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, row) => (
        <span
          key={row}
          className="hum-skeleton"
          style={{ width: widths[row % widths.length] }}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}
