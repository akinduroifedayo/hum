import type { FieldReview } from "@hum/session";
import { createContext, useContext } from "react";
import { conflictsCopy as copy } from "../conflicts-copy.ts";
import type { LateOnRecord } from "../review-model.ts";
import { Icon } from "../shell/Icon.tsx";

export interface ReviewContextValue {
  review: (
    table: string,
    id: string,
  ) => { title: string; itemId: string | null } | null;
  onSettle: (itemId: string) => void;
  late: (table: string, id: string) => LateOnRecord | null;
  /** The record's open clashes, for field marks and pinned Activity rows (#235). */
  fields: (table: string, id: string) => FieldReview[];
  /** The clash a mark was pressed for: its Activity row takes focus once. */
  target: string | null;
  openReview: (conflictId: string) => void;
  landed: () => void;
  timeZone: string;
}

/** Each record's Needs review banner reads the shell's one copy of the site's conflicts. */
export const ReviewContext = createContext<ReviewContextValue | null>(null);

export function ReviewBadge({ table, id }: { table: string; id: string }) {
  const context = useContext(ReviewContext);
  const late = context?.late(table, id);
  return (
    <>
      {context?.review(table, id) ? (
        <span className="inbox-pill review-chip">{copy.needsReview}</span>
      ) : null}
      {late && late.open > 0 ? (
        <span className="late-chip review-chip">{copy.lateEntry}</span>
      ) : null}
    </>
  );
}

/**
 * A record's crimson `<Field> needs review` banner (DESIGN.md, On a record).
 * `Settle in Conflict Inbox` shows only to a person who may settle it.
 */
export function ReviewBanner({ table, id }: { table: string; id: string }) {
  const context = useContext(ReviewContext);
  const review = context?.review(table, id);
  if (!context) return null;
  return (
    <>
      {review ? (
        <ClashBanner review={review} onSettle={context.onSettle} />
      ) : null}
      <LateBanner late={context.late(table, id)} onOpen={context.onSettle} />
    </>
  );
}

function LateBanner({
  late,
  onOpen,
}: {
  late: LateOnRecord | null;
  onOpen: (itemId: string) => void;
}) {
  if (!late) return null;
  const { itemId, rejected } = late;
  return (
    <>
      {late.open > 0 ? (
        <div className="late-banner" role="status">
          <Icon id="alert" size={16} />
          <span className="late-banner-title">
            {late.open === 1
              ? copy.lateWaiting
              : copy.lateWaitingMany(late.open)}
          </span>
          {itemId !== null ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => onOpen(itemId)}
            >
              {copy.openInReviewQueue}
            </button>
          ) : null}
        </div>
      ) : null}
      {rejected ? (
        <div className="late-banner" role="status">
          <Icon id="alert" size={16} />
          <span className="late-banner-title">
            {copy.yourLateRejected(rejected.by, rejected.reason)}
          </span>
        </div>
      ) : null}
    </>
  );
}

function ClashBanner({
  review,
  onSettle,
}: {
  review: { title: string; itemId: string | null };
  onSettle: (itemId: string) => void;
}) {
  const { itemId } = review;
  return (
    <div className="review-banner" role="status">
      <Icon id="alert" size={16} />
      <span className="review-banner-title">{review.title}</span>
      {itemId !== null ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => onSettle(itemId)}
        >
          {copy.settleInInbox}
        </button>
      ) : null}
    </div>
  );
}
