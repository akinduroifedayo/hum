// The four DESIGN.md states every page draws the same way: Empty (with the
// Plate scene or a signal tile), Loading (a static skeleton), Error (the
// redline pill, a title, a body and Try again) and Offline (the neutral note
// with the no-connection glyph). #659 #661 #662 #664 #668 #677.
import { plateScenes } from "@hum/session";
import { type ReactNode, useEffect, useRef } from "react";
import type { IconId } from "../shell-model.ts";
import { statesCopy } from "../states-copy.ts";
import { HumMark } from "./HumMark.tsx";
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
 * An all-done state (DESIGN.md Quiet and empty states, #822): the green
 * check and the state's title as one flat line, no card, tile or button. A
 * way onwards goes under it as a NextPlaceRow.
 */
export function QuietLine({
  text,
  next,
  className,
}: {
  text: string;
  next?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`state-quiet${className ? ` ${className}` : ""}`}>
      <p className="hum-type-body state-quiet-line" role="status">
        <Icon id="check-circle" size={20} />
        {text}
      </p>
      {next}
    </div>
  );
}

/**
 * The next place from an empty state, as a plain list row
 * (`Decided today · 11 ›`), never a link or a button look.
 */
export function NextPlaceRow({
  label,
  count,
  onOpen,
}: {
  label: string;
  /** Shown after the label only where the screen already holds it. */
  count?: number;
  onOpen: () => void;
}) {
  return (
    <button type="button" className="state-next-row" onClick={onOpen}>
      <span>
        {label}
        {count === undefined ? null : ` · ${count}`}
      </span>
      <Icon id="chevron-right" size={14} />
    </button>
  );
}

/** The redline `Load failed` pill: the alert mark and the word. */
export function LoadFailedPill() {
  return (
    <span className="hum-pill is-redline">
      <Icon id="alert" size={14} />
      {statesCopy.loadFailed}
    </span>
  );
}

/** Try again, always the secondary button with the sync icon. */
export function TryAgain({
  onClick,
  disabled,
  busy,
  label = statesCopy.tryAgain,
}: {
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  label?: string;
}) {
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
  detail,
  actions,
  className,
  level = 2,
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
  className?: string;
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
        <h1 className="hum-type-title-section">{title}</h1>
      ) : (
        <h2 className="hum-type-title-section">{title}</h2>
      )}
      <p className="hum-type-body">{body}</p>
      {detail}
      {actions || (onRetry && !offline) ? (
        <div className="state-failed-actions">
          {actions}
          {onRetry && !offline ? (
            <TryAgain onClick={onRetry} busy={busy} disabled={disabled} />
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

const svg = (markup: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
const machines = (
  [
    [plateScenes.machinePumpLight, plateScenes.machinePumpDark],
    [plateScenes.machineMotorLight, plateScenes.machineMotorDark],
    [plateScenes.machineConveyorLight, plateScenes.machineConveyorDark],
    [plateScenes.machinePanelLight, plateScenes.machinePanelDark],
  ] as const
).map(([light, dark]) => [svg(light), svg(dark)] as const);

/**
 * A wait over 2s: over the still skeleton, one Plate machine at a time,
 * crossfading every 1.2s under the still Hum tag (BRAND.md › Long-wait
 * loader). The skeleton under it carries the spoken status, so this is
 * decoration only.
 */
export function LongWaitLoader() {
  return (
    <div className="state-long-wait" aria-hidden="true">
      <HumMark height={24} />
      {machines.map(([light, dark]) => (
        <span key={light} className="state-machine">
          <img className="is-light" src={light} alt="" width={80} height={52} />
          <img className="is-dark" src={dark} alt="" width={80} height={52} />
        </span>
      ))}
    </div>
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
