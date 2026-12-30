import {
  conflictWord,
  type JobConflict,
  weekConflictWords as words,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import type { ReactNode } from "react";
import { Icon } from "../shell/Icon.tsx";

/**
 * Every conflict of a job or PM group (#1704): its word, why, and a link to
 * each affected job. It stands beside a tile's button, never inside it, so
 * each link has its own Tab stop.
 */
export function ConflictList({
  conflicts,
  onOpenOrder,
}: {
  conflicts: readonly JobConflict[];
  onOpenOrder: (id: string) => void;
}) {
  if (!conflicts.length) return null;
  return (
    <ul className="pw-conflicts" aria-label={words.list()}>
      {conflicts.map((conflict) => (
        <li key={conflict.key}>
          <span className="pw-conflict-word">
            <Icon id="warning" size={iconSize.compact} />
            <span>{conflictWord(conflict.kind)}</span>
          </span>
          <span className="pw-pm-reason">{conflict.reason}</span>
          {conflict.own ? (
            <span className="pw-pm-reason">{conflict.own}</span>
          ) : null}
          {conflict.jobs.map((job) => (
            <span key={job.id} className="pw-conflict-job">
              <button
                type="button"
                className="pw-card-action"
                aria-label={words.open(job.label)}
                onClick={() => onOpenOrder(job.id)}
              >
                {job.label}
                <Icon id="chevron-right" size={14} />
              </button>
              {job.detail ? (
                <span className="pw-pm-reason">{job.detail}</span>
              ) : null}
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}

/** A tile and its conflicts as one box; a tile with none stays as it is. */
export function WithConflicts({
  group,
  conflicts,
  onOpenOrder,
  children,
}: {
  group?: boolean;
  conflicts: readonly JobConflict[];
  onOpenOrder: (id: string) => void;
  children: ReactNode;
}) {
  if (!conflicts.length) return children;
  return (
    <div className={`pw-tile-set${group ? " is-pm-group" : ""}`}>
      {children}
      <ConflictList conflicts={conflicts} onOpenOrder={onOpenOrder} />
    </div>
  );
}
