import {
  conflictWord,
  type JobConflict,
  type WeekConflictsShown,
  weekConflictWords as words,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import { createContext, type ReactNode, useContext, useState } from "react";
import { Icon } from "../shell/Icon.tsx";

/** How the week's check stands, for every tile that lists conflicts. */
export const ConflictCheck = createContext<
  Pick<WeekConflictsShown, "pending" | "late" | "note">
>({ pending: false, late: false, note: null });

/**
 * A tile's conflicts, always all of them. One drawn before the week's first
 * answer says it is checking, then what came of that. `HoldsPlace` keeps the
 * page still when the list changes (#1704).
 */
export function ConflictList({
  conflicts,
  onOpenOrder,
}: {
  conflicts: readonly JobConflict[];
  onOpenOrder: (id: string) => void;
}) {
  const { pending, late, note } = useContext(ConflictCheck);
  const [waited, setWaited] = useState(pending);
  // Answered with the rest of the week: it has nothing more to say.
  if (waited && !(pending || late || note)) setWaited(false);
  if (conflicts.length || !waited)
    return <ConflictItems conflicts={conflicts} onOpenOrder={onOpenOrder} />;
  return (
    <p className={`pw-conflict-check${pending ? " pw-check-wait" : ""}`}>
      {pending
        ? words.checkingTile()
        : note
          ? words.unchecked(note)
          : words.none()}
    </p>
  );
}

/**
 * Every conflict of a job or PM group (#1704): its word, why, and a link to
 * each affected job. It stands beside a tile's button, never inside it, so
 * each link has its own Tab stop.
 */
function ConflictItems({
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

/**
 * A tile and its conflicts as one box; a tile with none stays as it is. The
 * box is always there, so an answer never redraws the button that has focus.
 */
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
  return (
    <div className={`pw-tile-set${group ? " is-pm-group" : ""}`}>
      {children}
      <ConflictList conflicts={conflicts} onOpenOrder={onOpenOrder} />
    </div>
  );
}
