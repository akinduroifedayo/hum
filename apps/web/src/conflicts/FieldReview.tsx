import { conflictFieldLabel, fieldReviewFor } from "@hum/session";
import { useContext, useEffect, useRef } from "react";
import { whenText } from "../asset-lifecycle-model.ts";
import { conflictsCopy as copy } from "../conflicts-copy.ts";
import { ReviewContext } from "./ReviewBanner.tsx";

const rowId = (conflictId: string) => `clash-${conflictId}`;

export function FieldMark({
  table,
  id,
  field,
  onOpen,
}: {
  table: string;
  id: string;
  field: string;
  onOpen: () => void;
}) {
  const context = useContext(ReviewContext);
  if (!context) return null;
  const review = fieldReviewFor(context.fields(table, id), field);
  if (!review) return null;
  return (
    <button
      type="button"
      className="field-review-mark"
      aria-label={copy.showFieldActivity(conflictFieldLabel(table, field))}
      aria-controls={rowId(review.conflictId)}
      onClick={() => {
        onOpen();
        context.openReview(review.conflictId);
      }}
    >
      <span className="field-review-dot" aria-hidden="true" />
      {copy.twoValues}
    </button>
  );
}

export function OpenClashes({ table, id }: { table: string; id: string }) {
  const context = useContext(ReviewContext);
  const list = useRef<HTMLOListElement>(null);
  const reviews = context?.fields(table, id) ?? [];
  const target = context?.target ?? null;
  const landed = context?.landed;
  const has = target !== null && reviews.some((r) => r.conflictId === target);
  useEffect(() => {
    if (!has || target === null) return;
    const row = list.current?.querySelector<HTMLElement>(
      `#${CSS.escape(rowId(target))}`,
    );
    if (!row) return;
    row.scrollIntoView({ block: "nearest" });
    row.focus({ preventScroll: true });
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
      row.animate(
        [
          { backgroundColor: "var(--bg-tray)" },
          { backgroundColor: "transparent" },
        ],
        { duration: 1200, easing: "ease-out" },
      );
    landed?.();
  }, [has, target, landed]);
  if (!context || reviews.length === 0) return null;
  const now = new Date();
  return (
    <ol
      ref={list}
      className="audit-activity open-clashes"
      aria-label={copy.openClashes}
    >
      {reviews.map((review) => (
        <li
          key={review.conflictId}
          id={rowId(review.conflictId)}
          tabIndex={-1}
          className="audit-activity-entry open-clash"
        >
          <span className="audit-activity-icon is-clash" aria-hidden="true">
            <span className="field-review-dot" />
          </span>
          <div className="audit-activity-body">
            <p className="audit-activity-title">{copy.clashed}</p>
            <p className="audit-activity-meta">
              {conflictFieldLabel(table, review.field)}
              {review.createdAt
                ? ` · ${whenText(review.createdAt, now, context.timeZone)}`
                : null}
            </p>
            {review.inboxItemId !== null ? (
              <button
                type="button"
                className="audit-link open-clash-review"
                onClick={() =>
                  review.inboxItemId !== null &&
                  context.onSettle(review.inboxItemId)
                }
              >
                {copy.reviewInInbox}
              </button>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
